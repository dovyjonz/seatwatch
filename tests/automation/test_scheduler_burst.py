"""The polling loop around a milestone, on a virtual clock."""

import asyncio
import datetime as dt
import itertools
from unittest.mock import AsyncMock, patch

import pytest
from virtual_time import VirtualTimeLoop

from seatwatch.automation.scheduler import TwoPhaseScheduler
from seatwatch.cli.commands import PollResult
from seatwatch.core.exceptions import FileProcessingError

pytestmark = pytest.mark.unit

GATE = dt.datetime(2026, 12, 22, 9, 0)
MINUTE = 60


def simulate(make_settings, attempts, *, start=-6 * MINUTE, stop=30 * MINUTE):
    """Run the real loop; return poll start times in seconds from the gate.

    ``attempts`` maps a start time to ``(seconds, outcome)``: a change score, an
    exception from the download, or False for a file that cannot be processed.
    """
    settings = make_settings(
        semesters={
            "Spring 2027": {
                "registrar_url": "https://registrar.test/x",
                "priorities": {"1": [(GATE.isoformat(), "Y4+")]},
            }
        }
    )
    polls: list[tuple[float, float]] = []
    in_flight = peak = 0

    async def run():
        nonlocal in_flight, peak
        clock = asyncio.get_running_loop().time

        async def download():
            nonlocal in_flight, peak
            began = start + clock()
            seconds, outcome = attempts(began)
            in_flight += 1
            peak = max(peak, in_flight)
            try:
                await asyncio.sleep(seconds)
            finally:
                in_flight -= 1
                polls.append((round(began, 1), round(start + clock(), 1)))
            if isinstance(outcome, Exception):
                raise outcome
            return outcome

        async def process(outcome):
            if outcome is False:
                return PollResult(success=False)
            return PollResult(
                success=True, unchanged=outcome == 0, change_score=outcome
            )

        scheduler = TwoPhaseScheduler(no_telegram=True)
        with (
            patch.object(scheduler.downloader, "download", download),
            patch.object(scheduler, "_process_file", process),
            patch.object(scheduler, "_check_and_trigger_updates", AsyncMock()),
            patch.object(scheduler, "_scheduled_report_loop", AsyncMock()),
            patch(
                "seatwatch.automation.scheduler._registrar_now",
                lambda *_: GATE + dt.timedelta(seconds=start + clock()),
            ),
        ):
            try:
                async with asyncio.timeout(stop - start):
                    await scheduler.start()
            except TimeoutError:
                pass

    with (
        patch("seatwatch.automation.scheduler.get_settings", return_value=settings),
        patch("seatwatch.automation.downloader.get_settings", return_value=settings),
        patch("seatwatch.automation.scheduler.TwoPhaseScheduler._log_decision"),
        asyncio.Runner(loop_factory=VirtualTimeLoop) as runner,
    ):
        runner.run(run())
    return [began for began, _ in polls], peak


def after_gate(starts):
    return [began for began in starts if began >= 0]


def test_gate_poll_enters_burst_as_soon_as_it_finishes(make_settings):
    def attempts(began):
        return (15 if began == 0 else 4, 30.0) if began >= 0 else (2, 0.0)

    starts, _ = simulate(make_settings, attempts, stop=60)

    # Window start, every minute to the gate, then every 10s once its poll finished.
    assert starts[:7] == [-360, -300, -240, -180, -120, -60, 0]
    assert after_gate(starts)[:5] == [0, 15, 25, 35, 45]


def test_a_quiet_gate_poll_does_not_leave_the_rush_unwatched(make_settings):
    # 22 Dec 2026: the 09:00 file took 21s, still showed no enrollment and scored 7.6.
    def attempts(began):
        return (21, 7.6) if began == 0 else (5, 0.0)

    starts, _ = simulate(make_settings, attempts, stop=130 * MINUTE)

    rush = after_gate(starts)
    assert rush[:3] == [0, 30, 60]

    def longest_gap(begin, end):
        polls = [at for at in rush if begin * MINUTE <= at <= end * MINUTE]
        return max(b - a for a, b in itertools.pairwise(polls))

    assert longest_gap(0, 10) == 30
    assert longest_gap(10, 30) == 60
    assert longest_gap(30, 120) == 300


def test_a_slow_download_is_never_overlapped(make_settings):
    starts, peak = simulate(make_settings, lambda _: (34, 30.0), stop=5 * MINUTE)

    assert after_gate(starts)[:3] == [0, 34, 68]  # nor does one delay the gate
    assert peak == 1


def test_interval_runs_from_the_poll_start(make_settings):
    def attempts(began):
        return (4, 15.0) if began >= 0 else (2, 0.0)

    starts, _ = simulate(make_settings, attempts, stop=100)

    assert after_gate(starts) == [0, 30, 60, 90]


@pytest.mark.parametrize(
    ("seconds", "outcome"),
    [(35, FileProcessingError("Download timeout")), (5, False)],
    ids=["download times out", "file cannot be processed"],
)
def test_failures_in_the_window_retry_politely_one_at_a_time(
    make_settings, seconds, outcome
):
    def attempts(began):
        return (seconds, outcome) if began >= 0 else (2, 0.0)

    starts, peak = simulate(make_settings, attempts, stop=10 * MINUTE)

    rush = after_gate(starts)
    waits = [b - a - seconds for a, b in itertools.pairwise(rush)]
    assert rush[0] == 0
    assert waits[:5] == [20, 30, 60, 60, 60]
    assert peak == 1


def test_retries_stay_single_when_the_window_ends_during_burst(make_settings):
    failing_from = 25 * MINUTE

    def attempts(began):
        if began < 0:
            return 2, 0.0
        if began < failing_from:
            return 4, 30.0
        return 35, FileProcessingError("hung")

    starts, _ = simulate(make_settings, attempts, stop=40 * MINUTE)

    late = [began for began in starts if began >= 30 * MINUTE]
    assert late
    assert all(b - a >= 35 for a, b in itertools.pairwise(late))


def test_recovery_after_a_failed_gate_poll_enters_burst(make_settings):
    def attempts(began):
        if began < 0:
            return 2, 0.0
        return (35, FileProcessingError("hung")) if began == 0 else (4, 30.0)

    starts, _ = simulate(make_settings, attempts, stop=80)

    assert after_gate(starts) == [0, 55, 65, 75]


def test_a_backoff_is_cut_short_at_the_gate(make_settings):
    def attempts(began):
        return (1, 0.0) if began < -300 else (1, FileProcessingError("down"))

    starts, _ = simulate(make_settings, attempts, stop=5)

    assert starts[-1] == 0


def test_a_failed_first_sync_inside_the_window_is_retried_soon(make_settings):
    def attempts(began):
        return (35, FileProcessingError("hung")) if began == 60 else (4, 30.0)

    starts, _ = simulate(make_settings, attempts, start=60, stop=130)

    assert starts == [60, 115, 125]


def test_failures_outside_the_window_keep_the_quiet_backoff(make_settings):
    def attempts(began):
        return 5, FileProcessingError("down")

    hour = 60 * MINUTE
    begin = 3 * hour  # past the limits that follow a milestone
    starts, _ = simulate(make_settings, attempts, start=begin, stop=6 * hour)

    assert starts[:4] == [begin, begin + 1800, begin + 4500, begin + 8550]
