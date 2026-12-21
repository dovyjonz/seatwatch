"""The heavy-work queue around slots, on a virtual clock with fake children."""

import asyncio
import contextlib
import datetime as dt
import gc
import itertools
import json
import logging
import os
import re
import signal
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from virtual_time import VirtualTimeLoop

from seatwatch.automation import scheduler as scheduler_module
from seatwatch.automation.scheduler import TwoPhaseScheduler
from seatwatch.cli.commands import PollResult
from seatwatch.control.store import Action, ControlStore

pytestmark = pytest.mark.unit

SLOT = dt.datetime(2026, 12, 22, 9, 0)
MINUTE = 60.0
HOUR = 60 * MINUTE
MODULE = "seatwatch.automation.scheduler"


@dataclass
class Child:
    """One fake child process; times are seconds from the slot."""

    name: str
    started: float
    command: list[str]
    ended: float | None = None


@dataclass
class Run:
    """What a simulated scheduler did."""

    children: list[Child] = field(default_factory=list)
    polls: list[float] = field(default_factory=list)
    reports: list[float] = field(default_factory=list)

    def starts(self, name: str) -> list[float]:
        return [child.started for child in self.children if child.name == name]


def _child_name(command: list[str]) -> str:
    if "--upload-only" in command:
        return "upload"
    if "forecast" in command:
        return "live"
    return "build" if command[-1] == "deploy" else command[-1]


class Simulation:
    """Run the real scheduler from ``start`` to ``stop`` seconds around the slot."""

    def __init__(self, make_settings, current_snapshot, previous_snapshot, tmp_path):
        self.make_settings = make_settings
        self.data = tmp_path / "data"
        self.db = MagicMock()
        self.db.get_latest_snapshot_id.return_value = 2
        self.db.get_last_reported_snapshot_id.return_value = 1
        self.changed_poll = PollResult(
            success=True,
            semester="Spring 2027",
            db_manager=self.db,
            snapshot_id_after=2,
            latest_snapshot=current_snapshot,
            previous_snapshot_id=1,
            previous_snapshot=previous_snapshot,
        )
        self.deadline = False  # the milestone is a deadline, not a slot
        self.later_slots = False
        self.next_slot_minutes = 120
        self.poll_succeeds: Callable[[float], bool] = lambda _: True
        self.active = True
        self.poll_seconds = 2.0
        self.poll_score = 0.0
        self.old_scope_ends: float | None = None
        self.scope_lingers_after_stop = False
        self.requests: list[
            tuple[float, Action]
        ] = []  # (seconds from the slot, action)

    def with_forecast(self, *, live_slot: str | None = None) -> None:
        folder = self.data / "forecasts"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "spring-2027.json").write_text("{}")
        self.later_slots = True
        if live_slot:
            (folder / "spring-2027.live.json").write_text(
                json.dumps(
                    {
                        "schemaVersion": 1,
                        "semester": "Spring 2027",
                        "forecastBuiltAt": "2026-12-16T18:00:00+05:00",
                        "asOf": {
                            "slot": live_slot,
                            "snapshotAt": "2026-12-22T09:28:00+05:00",
                        },
                        "courses": {},
                    }
                )
            )

    def run(
        self,
        *,
        start: float,
        stop: float,
        changes: tuple[float, ...] = (),
        child: Callable[[str, float], tuple[float, int]] | None = None,
    ) -> Run:
        """``child`` maps a name and start time to (duration, exit code)."""
        child = child or (lambda name, began: (3.0, 0))
        milestone = [(SLOT.isoformat(), "Y4+")]
        priorities = {} if self.deadline else {"1": milestone}
        if self.later_slots:
            priorities["3"] = [
                (
                    (SLOT + dt.timedelta(minutes=self.next_slot_minutes)).isoformat(),
                    "ALL",
                )
            ]
        settings = self.make_settings(
            directories={"data_storage": str(self.data)},
            semesters={
                "Spring 2027": {
                    "registrar_url": "https://registrar.test/x",
                    "deadlines": milestone if self.deadline else [],
                    "priorities": priorities,
                }
            },
        )
        result = Run()

        async def simulate():
            loop = asyncio.get_running_loop()
            scope_ends = self.old_scope_ends

            def now() -> float:
                return round(start + loop.time(), 3)

            async def list_scopes(*command, **_kwargs):
                assert command[:3] == ("systemctl", "--user", "list-units")
                scope_is_active = scope_ends is not None and now() < scope_ends
                return MagicMock(
                    returncode=0,
                    communicate=AsyncMock(
                        return_value=(
                            b"seatwatch-heavy-site.scope loaded active running"
                            if scope_is_active
                            else b"",
                            None,
                        )
                    ),
                )

            def spawn(command, **_kwargs):
                nonlocal scope_ends
                if command[0] == "systemctl":
                    assert command[1:3] == ["--user", "stop"]
                    if self.scope_lingers_after_stop:
                        scope_ends = now() + 25
                        return MagicMock(poll=MagicMock(return_value=None))
                    return MagicMock(poll=MagicMock(return_value=0))
                process = MagicMock(pid=-1)
                name = _child_name(list(command))
                record = Child(name, now(), list(command))
                result.children.append(record)
                seconds, code = child(name, record.started)

                def poll():
                    if now() < record.started + seconds:
                        return None
                    if record.ended is None:
                        record.ended = now()
                    return code

                process.poll = poll
                return process

            async def download():
                started = now()
                result.polls.append(started)
                await asyncio.sleep(self.poll_seconds)
                return "unchanged" if self.poll_succeeds(started) else "failed"

            async def process_file(file):
                if file == "failed":
                    return PollResult(success=False)
                if file != "changed":
                    return PollResult(
                        success=True, unchanged=True, change_score=self.poll_score
                    )
                scheduler._latest_poll = self.changed_poll
                return self.changed_poll

            async def report(**_kwargs):
                result.reports.append(now())
                return True

            async def make_changes():
                for at in changes:
                    await asyncio.sleep(at - now())
                    file = asyncio.create_task(asyncio.sleep(0, "changed"))
                    await scheduler.pending_polls.put((file, SLOT))

            async def make_requests():
                control = ControlStore.from_settings()
                for at, action in self.requests:
                    await asyncio.sleep(at - now())
                    control.add_request(action)

            scheduler = TwoPhaseScheduler()
            scheduler.report_cooldown_seconds = 0.0  # it runs on the host's clock
            scheduler.reporting_service = MagicMock(run_stateful_report_cycle=report)
            with (
                patch(f"{MODULE}.asyncio.create_subprocess_exec", list_scopes),
                patch(f"{MODULE}.subprocess.Popen", spawn),
                patch(f"{MODULE}.os.killpg"),
                patch(f"{MODULE}.DatabaseManager", return_value=self.db),
                patch.object(scheduler, "_scheduled_report_loop", AsyncMock()),
                patch.object(scheduler.downloader, "download", download),
                patch.object(scheduler, "_process_file", process_file),
                patch(
                    "seatwatch.services.website_service.WebsiteService"
                    ".is_any_semester_active",
                    return_value=self.active,
                ),
                patch(
                    f"{MODULE}._registrar_now",
                    lambda *_: SLOT + dt.timedelta(seconds=now()),
                ),
            ):
                scheduler._semester = "Spring 2027"
                # Nothing is unreported until a change arrives.
                with patch.object(
                    scheduler, "_check_and_trigger_updates", AsyncMock()
                ) as initial_check:

                    async def restore_check():
                        while not initial_check.await_count:
                            await asyncio.sleep(0.5)

                    running = asyncio.create_task(scheduler.start())
                    await restore_check()
                changing = asyncio.create_task(make_changes())
                requesting = asyncio.create_task(make_requests())
                await asyncio.sleep(stop - now())
                for task in (changing, requesting, running):
                    task.cancel()
                await asyncio.gather(
                    changing, requesting, running, return_exceptions=True
                )

        with (
            patch(f"{MODULE}.get_settings", return_value=settings),
            patch(
                "seatwatch.automation.downloader.get_settings", return_value=settings
            ),
            asyncio.Runner(loop_factory=VirtualTimeLoop) as runner,
        ):
            runner.run(simulate())
        for earlier, later in itertools.pairwise(result.children):
            assert earlier.ended is not None
            assert earlier.ended <= later.started, "two heavy children overlap"
        return result


@pytest.fixture
def simulation(
    make_settings,
    current_snapshot,
    previous_snapshot,
    tmp_path,
    mock_decision_logger,
    monkeypatch,
):
    monkeypatch.delenv("XDG_RUNTIME_DIR", raising=False)
    return Simulation(make_settings, current_snapshot, previous_snapshot, tmp_path)


def test_jobs_due_together_run_one_by_one_in_order(simulation, caplog):
    with caplog.at_level(logging.INFO, logger=MODULE):
        run = simulation.run(
            start=-3 * HOUR, stop=-2.5 * HOUR, child=lambda *_: (40.0, 0)
        )

    assert [child.name for child in run.children] == ["refresh", "build", "upload"]
    logged = [m for m in caplog.messages if m.startswith("Heavy job")]
    assert logged == [
        "Heavy job started name=priorities",
        "Heavy job finished name=priorities duration_s=40.0",
        "Heavy job started name=site",
        "Heavy job finished name=site duration_s=80.0",
    ]


@pytest.mark.parametrize("deadline", [False, True], ids=["slot", "deadline"])
def test_no_build_starts_in_the_quiet_window(simulation, caplog, deadline):
    simulation.deadline = deadline
    changes = (-21 * MINUTE, -19 * MINUTE, 0.0, 5 * MINUTE)

    with caplog.at_level(logging.INFO, logger=MODULE):
        run = simulation.run(start=-30 * MINUTE, stop=25 * MINUTE, changes=changes)

    startup, *later = run.starts("build")
    assert startup < -29 * MINUTE
    assert later == [-21 * MINUTE, 10 * MINUTE]
    held = [m for m in caplog.messages if m.startswith("Quiet window")]
    assert held == [
        "Quiet window holds heavy work names=site until=2026-12-22T09:10:00"
    ]


def test_restart_in_the_quiet_window_still_builds_after_it(simulation):
    run = simulation.run(start=5 * MINUTE, stop=20 * MINUTE)

    assert run.starts("refresh") == [10 * MINUTE]
    assert run.starts("build") == [10 * MINUTE + 3]


def test_nothing_starts_while_a_job_from_before_the_restart_runs(
    simulation, monkeypatch
):
    monkeypatch.setenv("XDG_RUNTIME_DIR", "/run/user/1000")
    monkeypatch.setattr(f"{MODULE}.shutil.which", lambda name: f"/usr/bin/{name}")
    simulation.old_scope_ends = 14 * MINUTE

    run = simulation.run(start=5 * MINUTE, stop=30 * MINUTE)

    assert 14 * MINUTE <= run.children[0].started <= 14.5 * MINUTE
    scopes = [
        next(part for part in child.command if part.startswith("--unit="))
        for child in run.children
    ]
    assert [child.name for child in run.children] == ["refresh", "build", "upload"]
    assert all(scope.startswith("--unit=seatwatch-heavy-") for scope in scopes)
    assert all("MemoryMax=600M" in child.command for child in run.children)


def test_the_next_job_waits_if_scope_cleanup_times_out(simulation, monkeypatch):
    monkeypatch.setattr(scheduler_module, "_has_user_manager", lambda: True)
    simulation.scope_lingers_after_stop = True

    def child(name, _began):
        return 3.0, int(name == "refresh")

    run = simulation.run(start=HOUR, stop=HOUR + MINUTE, child=child)

    (refresh,) = run.starts("refresh")
    (build,) = run.starts("build")
    assert build == refresh + 3 + 25
    assert run.polls[0] < build


def test_polls_and_reports_do_not_wait_for_a_heavy_job(simulation, caplog):
    def slow_build(name, began):
        return (30 * MINUTE if name == "build" and began > -25 * MINUTE else 3.0), 0

    window = {"start": -30 * MINUTE, "stop": 25 * MINUTE}
    changes = (-21 * MINUTE, 1 * MINUTE)
    usual = simulation.run(**window, changes=changes)
    caplog.clear()
    busy = simulation.run(**window, changes=changes, child=slow_build)

    assert busy.children[3].ended == 9 * MINUTE  # it ran across the slot
    assert 0.0 in busy.polls
    assert busy.polls == usual.polls
    assert busy.reports == [-21 * MINUTE, 1 * MINUTE]
    warnings = [m for m in caplog.messages if "still running" in m]
    assert warnings == [
        "Heavy job still running at milestone name=site milestone=2026-12-22T09:00:00"
    ]


def test_heavy_jobs_start_while_polls_are_always_in_flight(simulation):
    simulation.poll_seconds = 30.0
    simulation.poll_score = 30.0  # a poll every 10 seconds
    changes = tuple(minute * MINUTE for minute in range(12, 40))

    run = simulation.run(start=11 * MINUTE, stop=40 * MINUTE, changes=changes)

    burst = run.polls[2:]
    assert max(b - a for a, b in itertools.pairwise(burst)) < simulation.poll_seconds
    assert len(run.starts("build")) >= 4


@pytest.mark.parametrize(
    ("build_seconds", "rest"), [(4 * MINUTE, 12 * MINUTE), (30.0, 5 * MINUTE)]
)
def test_the_next_build_rests_in_proportion_to_the_last(
    simulation, build_seconds, rest
):
    def child(name, _began):
        return {"build": build_seconds - 5, "upload": 5.0}.get(name, 3.0), 0

    changes = tuple(minute * MINUTE for minute in range(61, 100))
    run = simulation.run(start=HOUR, stop=100 * MINUTE, changes=changes, child=child)

    uploads = [child for child in run.children if child.name == "upload"]
    starts = run.starts("build")
    assert starts[1] == uploads[0].ended + rest


def test_a_failed_job_is_retried_without_blocking_the_others(simulation):
    def child(name, began):
        # The first refresh and the first build fail.
        return 3.0, int(name != "upload" and began < HOUR + 5 * MINUTE)

    run = simulation.run(start=HOUR, stop=HOUR + 30 * MINUTE, child=child)

    refresh, refresh_retry = run.starts("refresh")
    build, build_retry = run.starts("build")
    assert build == refresh + 3  # right after the failed refresh
    assert refresh_retry == refresh + 3 + 10 * MINUTE
    assert build_retry == build + 3 + 10 * MINUTE
    assert len(run.starts("upload")) == 1  # a failed build uploads nothing


def test_a_retry_waits_for_the_quiet_window_to_end(simulation):
    def child(name, began):
        return 3.0, int(name == "build" and began < 0)

    run = simulation.run(start=-25 * MINUTE, stop=20 * MINUTE, child=child)

    assert run.starts("build")[1:] == [10 * MINUTE]


def test_without_an_active_term_the_build_is_skipped(simulation, caplog):
    simulation.active = False

    with caplog.at_level(logging.INFO, logger=MODULE):
        run = simulation.run(start=HOUR, stop=1.5 * HOUR)

    assert [child.name for child in run.children] == ["refresh"]
    assert "failed" not in caplog.text


@pytest.mark.parametrize(("changed", "builds"), [(True, 2), (False, 1)])
def test_a_changed_priority_list_makes_the_site_due(simulation, changed, builds):
    latest = simulation.data / "priorities" / "spring-2027" / "latest.json"
    latest.parent.mkdir(parents=True)
    latest.write_text("old")

    def child(name, began):
        if name == "refresh":
            latest.write_text("new" if changed and began > 1.5 * HOUR else "old")
        return 3.0, 0

    run = simulation.run(start=HOUR, stop=2.5 * HOUR, child=child)

    startup, hourly = run.starts("refresh")
    assert hourly == startup + 3 + HOUR  # an hour after the last success
    assert len(run.starts("build")) == builds
    if changed:
        assert run.starts("build")[1] == hourly + 3


def test_a_timed_out_job_takes_its_own_children_down(tmp_path, monkeypatch):
    """With real processes: npm and wrangler must not outlive a killed build."""
    monkeypatch.delenv("XDG_RUNTIME_DIR", raising=False)
    pid_file = tmp_path / "pid"
    script = f"sleep 60 & echo $! > {pid_file}.tmp; mv {pid_file}.tmp {pid_file}; wait"
    monkeypatch.setattr(
        scheduler_module, "isolated_command", lambda *_: ["sh", "-c", script]
    )

    assert not asyncio.run(scheduler_module._run_seatwatch([], "site", 1.0))

    grandchild = int(pid_file.read_text())
    try:
        for _ in range(50):
            os.kill(grandchild, 0)
            time.sleep(0.1)
    except ProcessLookupError:
        return
    os.kill(grandchild, signal.SIGKILL)
    pytest.fail("the grandchild survived")


@pytest.mark.parametrize("managed", [True, False], ids=["scoped", "unscoped"])
def test_cancelling_a_heavy_job_leaves_only_scoped_children_running(
    tmp_path, monkeypatch, managed
):
    ready, release, finished = (
        tmp_path / name for name in ("ready", "release", "done")
    )
    command = [
        "sh",
        "-c",
        (
            'echo $$ > "$1.tmp"; mv "$1.tmp" "$1"; '
            'while [ ! -f "$2" ]; do sleep 0.02; done; touch "$3"'
        ),
        "test-heavy-job",
        str(ready),
        str(release),
        str(finished),
    ]
    monkeypatch.setattr(scheduler_module, "isolated_command", lambda *_: command)
    monkeypatch.setattr(scheduler_module, "_has_user_manager", lambda: managed)

    async def cancel():
        task = asyncio.create_task(scheduler_module._run_seatwatch([], "site", 10.0))
        try:
            async with asyncio.timeout(3):
                while not ready.exists():
                    await asyncio.sleep(0.02)
        finally:
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task

    try:
        asyncio.run(cancel())
        gc.collect()
        pid = int(ready.read_text())
        if not managed:
            with pytest.raises(ProcessLookupError):
                os.kill(pid, 0)
            return
        release.touch()
        deadline = time.monotonic() + 3
        while not finished.exists() and time.monotonic() < deadline:
            time.sleep(0.02)
        assert finished.exists(), "the scoped child did not survive asyncio.run"
    finally:
        if ready.exists() and not finished.exists():
            with contextlib.suppress(ProcessLookupError):
                os.killpg(int(ready.read_text()), signal.SIGKILL)


@pytest.mark.parametrize("failure", ["timeout", "nonzero", "missing_scope"])
def test_a_failed_scoped_job_waits_for_systemctl_stop(tmp_path, monkeypatch, failure):
    stopped = tmp_path / "stopped"
    systemctl = tmp_path / "systemctl"
    systemctl.write_text(
        '#!/bin/sh\nsleep 0.2\nprintf "%s\\n" "$@" > "$STOPPED"\nexit "$STOP_CODE"\n'
    )
    systemctl.chmod(0o755)
    monkeypatch.setenv("PATH", f"{tmp_path}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("STOPPED", str(stopped))
    monkeypatch.setenv("STOP_CODE", "5" if failure == "missing_scope" else "0")
    monkeypatch.setattr(scheduler_module, "_has_user_manager", lambda: True)
    command = ["sleep", "60"] if failure == "timeout" else ["sh", "-c", "exit 1"]
    monkeypatch.setattr(scheduler_module, "isolated_command", lambda *_: command)

    assert not asyncio.run(scheduler_module._run_seatwatch([], "site", 0.5))
    assert stopped.read_text().splitlines() == [
        "--user",
        "stop",
        "seatwatch-heavy-site.scope",
    ]


def test_the_priority_refresh_has_no_systemd_unit_of_its_own():
    root = Path(__file__).parents[1]
    for path in [*(root / "scripts").glob("*.sh"), root / "docs/operations.md"]:
        assert not re.search("seatwatch-priorities", path.read_text()), path


def test_live_waits_for_0930_and_one_site_build_follows_without_the_usual_rest(
    simulation,
):
    simulation.with_forecast()
    run = simulation.run(
        start=25 * MINUTE,
        stop=37 * MINUTE,
        child=lambda name, _: (90, 0) if name == "build" else (3, 0),
    )
    assert run.starts("live") == [30 * MINUTE]
    assert [child.name for child in run.children] == [
        "refresh",
        "build",
        "upload",
        "live",
        "build",
        "upload",
    ]
    assert run.starts("build")[1] == 30 * MINUTE + 3
    live_child = run.children[3]
    assert live_child.command[-4:] == ["forecast", "live", "--semester", "Spring 2027"]


def test_a_live_update_keeps_a_failed_builds_retry_delay(simulation):
    simulation.with_forecast()

    def child(name, began):
        return 3.0, int(name == "build" and began < 30 * MINUTE)

    run = simulation.run(start=25 * MINUTE, stop=45 * MINUTE, child=child)
    assert run.starts("live") == [30 * MINUTE]
    failed, retry = run.starts("build")[:2]
    assert failed < 30 * MINUTE
    assert retry == failed + 3 + 10 * MINUTE


def test_live_waits_for_a_successful_poll_started_at_or_after_0920(simulation):
    simulation.with_forecast()
    simulation.poll_succeeds = lambda start: (
        start < 20 * MINUTE or start >= 30 * MINUTE + 5
    )
    run = simulation.run(start=15 * MINUTE, stop=38 * MINUTE)
    first_success = next(start for start in run.polls if start >= 30 * MINUTE + 5)
    assert run.starts("live") == [first_success + simulation.poll_seconds]


@pytest.mark.parametrize(
    "case", ["missed opening", "last slot", "deadline", "no forecast"]
)
def test_live_skips_ineligible_slots(simulation, case):
    start, stop = 15 * MINUTE, 95 * MINUTE
    simulation.next_slot_minutes = 60
    if case == "no forecast":
        simulation.later_slots = True
    else:
        simulation.with_forecast()
    if case == "missed opening":
        simulation.poll_succeeds = lambda at: at < 20 * MINUTE or at >= HOUR
    elif case == "last slot":
        start, stop = 90 * MINUTE, 100 * MINUTE
    elif case == "deadline":
        simulation.deadline = True
    assert simulation.run(start=start, stop=stop).starts("live") == []


@pytest.mark.parametrize("covered", [True, False])
def test_live_checks_asof_after_a_restart_and_successful_poll(simulation, covered):
    simulation.with_forecast(live_slot="P1 Y4+" if covered else None)
    run = simulation.run(start=45 * MINUTE, stop=50 * MINUTE)
    assert run.starts("live") == ([] if covered else [45 * MINUTE + 5])


def _requests() -> list:
    control = ControlStore.from_settings()
    return [control.request(i) for i in range(1, 10) if control.request(i)]


def test_a_requested_build_waits_for_the_running_job_then_skips_its_rest(simulation):
    # Due at start: refresh 0-40, build 40-80, upload 80-120; the build would rest
    # until 420. Priorities are requested at 150, the site while they run.
    simulation.requests = [(-3 * HOUR + 150, "priorities"), (-3 * HOUR + 170, "site")]
    run = simulation.run(start=-3 * HOUR, stop=-2.5 * HOUR, child=lambda *_: (40.0, 0))

    refresh, build = run.starts("refresh"), run.starts("build")
    assert len(refresh) == 2
    assert len(build) == 2
    second_refresh = next(c for c in run.children if c.started == refresh[1])
    assert -3 * HOUR + 150 <= refresh[1] <= -3 * HOUR + 166
    assert second_refresh.ended is not None
    assert second_refresh.ended <= build[1] < -3 * HOUR + 420
    priorities, site = _requests()
    assert (priorities.action, priorities.outcome) == ("priorities", "ok")
    assert (site.action, site.outcome) == ("site", "ok")
    assert site.started_at is not None
    assert site.finished_at is not None


def test_a_build_requested_in_the_quiet_window_waits_for_its_end(simulation):
    simulation.requests = [(-15 * MINUTE, "site")]
    run = simulation.run(
        start=-30 * MINUTE, stop=15 * MINUTE, child=lambda *_: (5.0, 0)
    )

    builds = run.starts("build")
    assert len(builds) == 2
    assert 10 * MINUTE <= builds[1] <= 10 * MINUTE + 16
    [site] = _requests()
    assert site.outcome == "ok"


def test_a_job_requested_while_it_runs_runs_again_right_after(simulation):
    # Priorities run 0-40 and would rest an hour; the request arrives at 20.
    simulation.requests = [(-3 * HOUR + 20, "priorities")]
    run = simulation.run(start=-3 * HOUR, stop=-2.5 * HOUR, child=lambda *_: (40.0, 0))

    refresh = run.starts("refresh")
    assert len(refresh) == 2
    assert -3 * HOUR + 40 <= refresh[1] <= -3 * HOUR + 56
    [priorities] = _requests()
    assert priorities.outcome == "ok"


def test_a_job_requested_while_it_fails_retries_right_after(simulation):
    # The first priorities run fails at 40; without the request it would retry
    # 600 s later.
    simulation.requests = [(-3 * HOUR + 20, "priorities")]
    run = simulation.run(
        start=-3 * HOUR,
        stop=-2.5 * HOUR,
        child=lambda name, began: (40.0, 1 if began < -3 * HOUR + 30 else 0),
    )

    refresh = run.starts("refresh")
    assert len(refresh) >= 2
    assert -3 * HOUR + 40 <= refresh[1] <= -3 * HOUR + 56
    [priorities] = _requests()
    assert priorities.outcome == "ok"
