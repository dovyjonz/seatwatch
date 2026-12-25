"""Control state shared by the scheduler and the bot (``control.db``)."""

import asyncio
import datetime as dt
import logging
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

import pytest
from virtual_time import VirtualTimeLoop

from seatwatch.automation.scheduler import Schedule, TwoPhaseScheduler
from seatwatch.cli.commands import PollResult
from seatwatch.control.logs import ControlLogHandler, clean
from seatwatch.control.store import LOG_LIMIT, ControlStore

pytestmark = pytest.mark.unit

ALMATY = ZoneInfo("Asia/Almaty")
MODULE = "seatwatch.automation.scheduler"


@pytest.fixture
def control(tmp_path):
    return ControlStore(tmp_path / "control.db")


@pytest.fixture
def quiet_settings(make_settings):
    """A term with no milestone near 2027."""
    return make_settings(
        semesters={
            "Spring 2027": {
                "registrar_url": "https://registrar.test/x",
                "priorities": {"1": [("2026-12-22T09:00:00", "Y4+")]},
            }
        }
    )


def test_kept_open_keeps_the_wal_without_blocking_other_writers(control):
    wal = control.path.with_name("control.db-wal")
    other = ControlStore(control.path)
    with control.kept_open():
        control.write_status({"mode": "slow"})
        assert wal.exists()
        other.write_status({"mode": "hot"})
        with other._connect() as db:
            busy, *_ = db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
        assert busy == 0  # the idle connection holds no read lock
    assert not wal.exists()


def test_a_runtime_milestone_heats_the_window_until_cancelled(control, quiet_settings):
    at = dt.datetime(2027, 1, 20, 16, 0, tzinfo=ALMATY)
    milestone = control.add_milestone(at, "Capacity change", "manual")

    def hot(minute_offset: int) -> bool:
        schedule = Schedule.from_settings(
            quiet_settings, runtime=control.active_milestone_times()
        )
        wall = dt.datetime(2027, 1, 20, 16, 0) + dt.timedelta(minutes=minute_offset)
        return schedule.in_hot_zone(wall)

    # The hot window runs from 5 minutes before to 30 minutes after.
    assert [hot(-6), hot(-4), hot(29), hot(31)] == [False, True, True, False]
    control.set_cancelled(milestone, True)
    assert not hot(0)
    control.set_cancelled(milestone, False)
    assert hot(0)


def test_runtime_times_in_another_zone_become_registrar_wall_time(quiet_settings):
    utc = dt.datetime(2027, 1, 20, 11, 0, tzinfo=dt.UTC)  # 16:00 in Almaty
    schedule = Schedule.from_settings(quiet_settings, runtime=(utc,))
    assert dt.datetime(2027, 1, 20, 16, 0) in schedule.milestones


def test_a_new_milestone_wakes_the_loop_and_cuts_the_wait(quiet_settings, control):
    noon = dt.datetime(2027, 1, 20, 12, 0)
    polls: list[float] = []
    waits: list[float] = []  # when the loop computed its wait

    async def run():
        clock = asyncio.get_running_loop().time

        async def download():
            polls.append(round(clock(), 1))
            await asyncio.sleep(1)
            return "file"

        async def process(_file):
            return PollResult(success=True, unchanged=True, change_score=0.0)

        async def add_milestone():
            await asyncio.sleep(60)  # the loop now waits 30 minutes
            at = (noon + dt.timedelta(minutes=20)).replace(tzinfo=ALMATY)
            control.add_milestone(at, "Capacity change", "manual")

        scheduler = TwoPhaseScheduler(no_telegram=True, control=control)
        next_wait = scheduler._next_wait

        def recorded_wait():
            waits.append(round(clock(), 1))
            return next_wait()

        with (
            patch.object(scheduler, "_next_wait", recorded_wait),
            patch.object(scheduler.downloader, "download", download),
            patch.object(scheduler, "_process_file", process),
            patch.object(scheduler, "_check_and_trigger_updates", AsyncMock()),
            patch.object(scheduler, "_scheduled_report_loop", AsyncMock()),
            patch.object(scheduler._heavy, "run", AsyncMock()),
            patch(
                f"{MODULE}._registrar_now",
                lambda *_: noon + dt.timedelta(seconds=clock()),
            ),
        ):
            adding = asyncio.create_task(add_milestone())
            try:
                async with asyncio.timeout(20 * 60):
                    await scheduler.start()
            except TimeoutError:
                pass
            await adding

    with (
        patch(f"{MODULE}.get_settings", return_value=quiet_settings),
        patch(
            "seatwatch.automation.downloader.get_settings", return_value=quiet_settings
        ),
        patch(f"{MODULE}.TwoPhaseScheduler._log_decision"),
        asyncio.Runner(loop_factory=VirtualTimeLoop) as runner,
    ):
        runner.run(run())

    # The loop wakes within one control tick (15 s) of the insert at 60 s.
    assert any(60.0 <= at <= 75.0 for at in waits), waits
    # Without the milestone the second poll would start at 1800 s.
    assert polls[:2] == [0.0, 900.0]


def test_an_old_request_expires_without_running(control):
    scheduler = TwoPhaseScheduler(no_telegram=True, control=control)
    old = dt.datetime.now(dt.UTC) - dt.timedelta(minutes=11)
    expired = control.add_request("site", at=old)
    fresh = control.add_request("poll")

    scheduler._control_tick()

    assert control.request(expired).outcome == "expired"
    assert scheduler._site_job.requests == []
    assert scheduler._poll_requests == [fresh]
    assert scheduler._next_wait() == 0.0
    scheduler._control_tick()  # a taken request is not taken twice
    assert scheduler._poll_requests == [fresh]


def test_status_document_describes_the_scheduler(control, make_settings):
    soon = dt.datetime.now(dt.UTC) + dt.timedelta(hours=1)
    control.add_milestone(soon, "Capacity change", "email")
    scheduler = TwoPhaseScheduler(no_telegram=True, control=control)
    with patch(f"{MODULE}.get_settings", return_value=make_settings(semesters={})):
        scheduler._control_tick()
    status = control.read_status()
    assert status is not None
    updated, document = status
    assert updated.tzinfo is not None
    assert document["mode"] == "quiet"
    assert document["next_milestone"]["runtime"] is True
    assert dt.datetime.fromisoformat(document["next_milestone"]["at"]) == soon
    assert set(document["jobs"]) == {"priorities", "forecast-live", "site"}
    assert document["jobs"]["site"]["state"] == "due"


def test_logs_keep_the_newest_records_per_process(control):
    for index in range(LOG_LIMIT + 5):
        control.add_log("scheduler", "WARNING", f"scheduler {index}")
    control.add_log("bot", "WARNING", "bot 0")

    assert control.log_count() == LOG_LIMIT + 1
    newest = control.logs(limit=1)[0]
    assert newest.message == "bot 0"
    oldest = control.logs(offset=LOG_LIMIT, limit=1)[0]
    assert oldest.message == "scheduler 5"


def test_stored_log_messages_carry_no_secrets_or_ids(control, monkeypatch):
    monkeypatch.setenv("TELEGRAM_WEBHOOK_SECRET", "hook-secret-value")
    log = logging.getLogger("seatwatch.test_control")
    handler = ControlLogHandler(control, "bot")
    log.addHandler(handler)
    log.setLevel(logging.INFO)
    try:
        log.warning(
            "POST https://api.telegram.org/bot123456789:%s/send chat_id=-1001234567890",
            "A" * 35,
        )
        log.error("Webhook secret hook-secret-value rejected user_id=42")
        log.info("Ordinary info is not stored")
        log.info("Heavy job started name=site")
    finally:
        log.removeHandler(handler)

    messages = [record.message for record in reversed(control.logs())]
    assert messages == [
        "POST https://api.telegram.org/bot[bot token]/send chat_id=[id]",
        "Webhook secret [webhook secret] rejected user_id=[id]",
        "Heavy job started name=site",
    ]


def test_a_failing_store_does_not_break_logging(tmp_path):
    control = ControlStore(tmp_path / "control.db")
    handler = ControlLogHandler(control, "scheduler")
    control.path = tmp_path / "missing" / "dir" / "control.db"
    record = logging.LogRecord("seatwatch", logging.ERROR, __file__, 1, "x", (), None)
    handler.emit(record)  # does not raise


def test_a_request_result_the_store_refused_is_recorded_on_the_next_tick(
    control, make_settings, monkeypatch
):
    scheduler = TwoPhaseScheduler(no_telegram=True, control=control)
    first, second = control.add_request("site"), control.add_request("site")
    finish = control.finish_request
    failures = iter([OSError("database is locked")])

    def flaky_finish(request_id, outcome, at=None):
        if (error := next(failures, None)) is not None:
            raise error
        finish(request_id, outcome, at)

    monkeypatch.setattr(control, "finish_request", flaky_finish)
    scheduler._taken.update({first, second})
    scheduler._report_requests((first, second), True)
    assert control.request(first).outcome is None

    with patch(f"{MODULE}.get_settings", return_value=make_settings(semesters={})):
        scheduler._control_tick()
    assert [control.request(i).outcome for i in (first, second)] == ["ok", "ok"]


def test_status_pairs_a_poll_result_with_its_own_start(control, make_settings):
    scheduler = TwoPhaseScheduler(no_telegram=True, control=control)
    first = dt.datetime(2027, 1, 20, 12, 0)
    scheduler._last_poll_start = first + dt.timedelta(seconds=30)  # B in flight
    with patch(f"{MODULE}.get_settings", return_value=make_settings(semesters={})):
        scheduler._record_poll(None, first)  # A failed
        poll = scheduler._status()["last_poll"]
    assert dt.datetime.fromisoformat(poll["started"]).replace(tzinfo=None) == first
    assert poll["ok"] is False


@pytest.mark.parametrize(
    ("message", "cleaned"),
    [
        ('{"user_id": 123, "ok": true}', '{"user_id": [id], "ok": true}'),
        ("user_ids=[1, 2] sent", "user_ids=[id] sent"),
        ("chat_id='-1001234567890'", "chat_id=[id]"),
        ("chat id 5 is fine", "chat id 5 is fine"),
    ],
)
def test_ids_in_any_log_shape_are_hidden(message, cleaned):
    assert clean(message) == cleaned


def test_a_request_the_store_refuses_does_not_hold_up_the_others(control):
    scheduler = TwoPhaseScheduler(no_telegram=True, control=control)
    stuck, other = control.add_request("site"), control.add_request("poll")
    refuse = [True]
    start_request = control.start_request

    def flaky_start(request_id, at=None):
        if request_id == stuck and refuse[0]:
            raise OSError("database is locked")
        start_request(request_id, at=at)

    control.start_request = flaky_start  # type: ignore[method-assign]
    scheduler._report_requests([stuck], None)
    started = dt.datetime.now(dt.UTC)
    scheduler._report_requests([other], None)
    scheduler._report_requests([stuck, other], True)

    assert control.request(other).outcome == "ok"
    assert control.request(stuck).outcome is None  # its finish waits for its start
    refuse[0] = False
    scheduler._report_requests([], None)
    request = control.request(stuck)
    assert request.outcome == "ok"
    # Recorded at the time it happened, not when the store came back.
    assert request.started_at is not None
    assert request.started_at <= started
