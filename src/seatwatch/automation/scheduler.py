"""Poll scheduler.

Polling cadence is declarative: ``Schedule`` holds the registration milestones
from ``settings.toml`` and ``Cadence`` maps the last change score to the next
interval using the tables below.

Quiet mode (default) polls every 5/15/30 minutes by score and backs off by 1.5x
after each silent poll up to 2h by day and 4h by night. A score of 12 or more
enters burst mode at once (60s at 12+, 10s at 25+, 120s/180s while cooling down),
which ends after three polls under 5. Leaving burst, waking from silence, and the
day/night change each restart from 5 minutes. Within 5 minutes before to 30 minutes
after a milestone the interval is at most 5 minutes, and a poll is always aligned to
the next window start or milestone.

Intervals run from the start of the last poll and are re-evaluated as soon as a poll
finishes. A poll that fails inside that milestone window says nothing about activity,
so it leaves the cadence alone and is retried 20s, 30s, then every 60s after the
failure, one poll at a time.

Heavy work (priority refresh, live re-forecast, site build and upload) goes through one
``HeavyQueue``: one job at a time, none started around a milestone, and never in the
way of a poll.

A control task shares state with the bot through ``control.db``: it merges runtime
milestones (added by the operator or from registrar email) into the ``Schedule``,
takes queued operator requests and writes a status document.
"""

import asyncio
import contextlib
import datetime as dt
import hashlib
import json
import logging
import math
import os
import shutil
import signal
import subprocess
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from ..config import Settings, get_settings, get_timezone
from ..control.logs import ControlLogHandler
from ..control.store import ControlStore
from ..data.database_manager import DatabaseManager
from ..forecast.live import POLL_DELAY, UPDATE_DELAY, active_slot, configured_slots
from ..forecast.read import forecast_path, live_forecast_path, load_live_forecast
from ..heartbeat import send_heartbeat
from ..website.config import semester_to_slug
from .downloader import DataDownloader

if TYPE_CHECKING:
    from ..cli.commands import PollResult
logger = logging.getLogger(__name__)

# ReportingService is imported lazily to avoid circular import
# (reporting_service imports the scheduler, scheduler imports ReportingService)
ReportingService = None  # type: ignore[misc, assignment]

# (minimum score, seconds), checked in order.
QUIET_BASE_INTERVALS = ((5, 300), (2, 900), (0, 1800))
BURST_INTERVALS = ((25, 10), (12, 60), (5, 120), (0, 180))
BURST_ENTRY_SCORE = 12.0
BURST_LOW_SCORE = 5.0  # polls below this count toward leaving burst mode
BURST_EXIT_COUNT = 3
QUIET_BACKOFF = 1.5
DAY_HOURS = range(8, 20)
DAY_CAP_SECONDS = 7200
NIGHT_CAP_SECONDS = 14400
RESET_INTERVAL_SECONDS = 300
HOT_WINDOW = (dt.timedelta(minutes=-5), dt.timedelta(minutes=30))
HOT_CAP_SECONDS = 300
HOT_RETRY_SECONDS = (20, 30, 60)  # after consecutive failures; the last one repeats
COOLDOWN_SECONDS = 300.0
REPORT_FAILURE_HEARTBEAT_SECONDS = 30 * 60
HEAVY_OOM_SCORE_ADJ = "500"  # the kernel kills a heavy job before the poller
HEAVY_SCOPE_PREFIX = "seatwatch-heavy-"
# No heavy job starts from 20 minutes before to 10 minutes after a milestone.
QUIET_WINDOW = (dt.timedelta(minutes=-20), dt.timedelta(minutes=10))
HEAVY_RETRY_SECONDS = 600.0
HEAVY_SCOPE_CHECK_SECONDS = 10.0
HEAVY_SCOPE_STOP_SECONDS = 15.0
HEAVY_CHILD_POLL_SECONDS = 0.125
SITE_REST_MIN_SECONDS = 300.0
SITE_REST_FACTOR = 3  # builds take at most about a quarter of the time
PRIORITIES_INTERVAL_SECONDS = 3600.0
PRIORITIES_TIMEOUT_SECONDS = 600.0
PROJECT_ROOT = Path(__file__).resolve().parents[3]
CONTROL_TICK_SECONDS = 15.0
REQUEST_EXPIRY = dt.timedelta(minutes=10)


def _has_user_manager() -> bool:
    return bool(shutil.which("systemd-run") and os.environ.get("XDG_RUNTIME_DIR"))


def isolated_command(command: list[str], memory_max: str, name: str) -> list[str]:
    """Prefix ``command`` so a heavy job cannot starve or take down the poller.

    With ``systemd-run`` and a user runtime directory the command gets its own
    transient scope, ``seatwatch-heavy-<name>``, with a memory cap and low CPU and
    I/O weight; the scheduler unit sets ``XDG_RUNTIME_DIR`` and the runtime user
    lingers. Without them it still runs at low CPU and I/O priority.
    """
    prefix: list[str] = []
    if _has_user_manager():
        prefix += [
            "systemd-run",
            "--user",
            "--scope",
            "--quiet",
            "--collect",
            f"--unit={HEAVY_SCOPE_PREFIX}{name}",
            "-p",
            f"MemoryMax={memory_max}",
            "-p",
            "CPUWeight=20",
            "-p",
            "IOWeight=20",
            "--",
        ]
    if shutil.which("nice"):
        prefix += ["nice", "-n", "10"]
    if shutil.which("ionice"):
        prefix += ["ionice", "-c", "3"]
    return prefix + command


def _prefer_oom_kill() -> None:
    """Child-side: raise the OOM score so the kernel picks the job first."""
    try:
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write(HEAVY_OOM_SCORE_ADJ)
    except OSError:
        pass


async def _wait_for_child(child: subprocess.Popen) -> int:
    while (returncode := child.poll()) is None:
        await asyncio.sleep(HEAVY_CHILD_POLL_SECONDS)
    return returncode


async def _kill_heavy_process_group(child: subprocess.Popen) -> None:
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(child.pid, signal.SIGKILL)
    await _wait_for_child(child)


async def _stop_heavy_scope(name: str) -> None:
    scope = f"{HEAVY_SCOPE_PREFIX}{name}.scope"
    try:
        stop = subprocess.Popen(
            ["systemctl", "--user", "stop", scope],
            stderr=subprocess.DEVNULL,  # a completed scope may already be gone
        )
        try:
            async with asyncio.timeout(HEAVY_SCOPE_STOP_SECONDS):
                await _wait_for_child(stop)
        finally:
            if stop.poll() is None:
                stop.kill()
    except (OSError, TimeoutError):
        logger.warning("Could not finish stopping heavy scope name=%s", scope)


async def _run_seatwatch(args: list[str], name: str, timeout: float) -> bool:
    """Run one ``seatwatch`` command as an isolated child; return its success."""
    managed = _has_user_manager()
    # A scoped job must survive event-loop shutdown. An asyncio subprocess
    # transport would kill it when closed, even if we skipped explicit cleanup.
    child = subprocess.Popen(
        isolated_command(
            [sys.executable, "-m", "seatwatch.main", *args],
            get_settings().website.build_memory_max,
            name,
        ),
        cwd=PROJECT_ROOT,
        preexec_fn=_prefer_oom_kill,
        start_new_session=True,
    )
    try:
        async with asyncio.timeout(timeout):
            returncode = await _wait_for_child(child)
    except asyncio.CancelledError:
        if not managed:
            await _kill_heavy_process_group(child)
        raise
    except TimeoutError:
        logger.exception("Heavy child timed out name=%s timeout_s=%d", name, timeout)
    else:
        if returncode == 0:
            return True
        logger.error("Heavy child failed name=%s exit_code=%s", name, returncode)

    if managed:
        await _stop_heavy_scope(name)
        if child.poll() is None:
            # The deadline can expire before systemd-run enters the scope.
            child.kill()
    else:
        await _kill_heavy_process_group(child)
    return False


async def _active_heavy_scopes() -> str | None:
    """List the job scopes that still run; None if systemd cannot tell."""
    try:
        async with asyncio.timeout(HEAVY_SCOPE_CHECK_SECONDS):
            child = await asyncio.create_subprocess_exec(
                "systemctl",
                "--user",
                "list-units",
                "--plain",
                "--no-legend",
                "--state=activating,active,deactivating",
                f"{HEAVY_SCOPE_PREFIX}*.scope",
                stdout=asyncio.subprocess.PIPE,
            )
            try:
                output, _ = await child.communicate()
            finally:
                if child.returncode is None:
                    with contextlib.suppress(ProcessLookupError):
                        child.kill()
    except (OSError, TimeoutError):
        return None
    return output.decode().strip() if child.returncode == 0 else None


async def _wait_for_old_heavy_jobs() -> None:
    """Wait for scopes left running by a restart or failed job."""
    if not _has_user_manager():
        return
    logged = False
    while (scopes := await _active_heavy_scopes()) != "":
        if not logged:
            logger.warning(
                "Heavy work waits for remaining job scopes: %s",
                "cannot list systemd user units" if scopes is None else scopes,
            )
            logged = True
        await asyncio.sleep(HEAVY_SCOPE_CHECK_SECONDS)


def _tier(table: tuple[tuple[int, int], ...], score: float) -> int:
    return next(seconds for minimum, seconds in table if score >= minimum)


def _registrar_datetime(value: str, settings: Settings) -> dt.datetime:
    """Parse a configured time as registrar-local wall time."""
    parsed = dt.datetime.fromisoformat(value)
    if parsed.tzinfo is not None:
        return parsed.astimezone(get_timezone(settings)).replace(tzinfo=None)
    return parsed


def _registrar_now(settings: Settings | None = None) -> dt.datetime:
    """Return current registrar-local wall time independent of the host timezone."""
    now = dt.datetime.now(dt.UTC).astimezone(get_timezone(settings))
    return now.replace(tzinfo=None)


def _seconds_since(start: dt.datetime | None, now: dt.datetime) -> float:
    return 0.0 if start is None else max(0.0, (now - start).total_seconds())


@dataclass(frozen=True)
class Schedule:
    """Registration milestones and deadlines in registrar-local wall time."""

    milestones: tuple[dt.datetime, ...] = ()

    @classmethod
    def from_settings(
        cls, settings: Settings | None = None, runtime: tuple[dt.datetime, ...] = ()
    ) -> "Schedule":
        """Configured milestones plus ``runtime`` ones (aware times)."""
        settings = settings if settings is not None else get_settings()
        times = set()
        for semester in settings.semesters.values():
            entries = list(semester.deadlines)
            for milestones in semester.priorities.values():
                entries.extend(milestones)
            times.update(_registrar_datetime(entry[0], settings) for entry in entries)
        timezone = get_timezone(settings)
        times.update(time.astimezone(timezone).replace(tzinfo=None) for time in runtime)
        return cls(tuple(sorted(times)))

    def in_hot_zone(self, now: dt.datetime) -> bool:
        before, after = HOT_WINDOW
        return any(m + before <= now <= m + after for m in self.milestones)

    def quiet_until(self, now: dt.datetime) -> dt.datetime | None:
        """End of the quiet window for heavy work around ``now``, if inside one."""
        before, after = QUIET_WINDOW
        return max(
            (m + after for m in self.milestones if m + before <= now < m + after),
            default=None,
        )

    def seconds_until_next_event(self, now: dt.datetime) -> float | None:
        """Seconds to the next hot window start or milestone, if any."""
        starts = (m + HOT_WINDOW[0] for m in self.milestones)
        upcoming = [
            (t - now).total_seconds() for t in (*starts, *self.milestones) if t > now
        ]
        return min(upcoming, default=None)

    def cut_to_next_event(self, wait: float, now: dt.datetime) -> float:
        """Shorten ``wait`` so a poll starts right after the next event.

        Whole seconds, rounded up: starting a moment early would poll twice.
        """
        until_event = self.seconds_until_next_event(now)
        return wait if until_event is None else min(wait, math.ceil(until_event))


@dataclass
class Decision:
    """Outcome of one cadence step."""

    interval: float
    reset: bool


class Cadence:
    """Quiet/burst polling state machine."""

    def __init__(self) -> None:
        self.mode = "quiet"
        self.consecutive_low = 0
        self.silent_polls = 0
        self.is_day: bool | None = None

    def step(
        self,
        score: float,
        now: dt.datetime,
        schedule: Schedule,
        *,
        update: bool = True,
        elapsed: float = 0.0,
    ) -> Decision:
        """Return the wait before the next poll.

        With ``update`` False the interval is re-evaluated without recording the
        score (no new poll has completed since the last step). ``elapsed`` is the
        time since the last poll started; it counts toward the interval.
        """
        is_day = now.hour in DAY_HOURS
        prev_mode, prev_silent, prev_is_day = self.mode, self.silent_polls, self.is_day
        mode, low, silent = self.mode, self.consecutive_low, self.silent_polls

        if update:
            low = low + 1 if prev_mode == "burst" and score < BURST_LOW_SCORE else 0
            if score >= BURST_ENTRY_SCORE:
                mode = "burst"
            elif prev_mode == "burst" and low >= BURST_EXIT_COUNT:
                mode = "quiet"
            silent = silent + 1 if mode == "quiet" and score == 0.0 else 0

        if mode == "quiet":
            interval = _tier(QUIET_BASE_INTERVALS, score) * (
                QUIET_BACKOFF ** max(0, silent - 1)
            )
        else:
            interval = _tier(BURST_INTERVALS, score)
        interval = min(interval, DAY_CAP_SECONDS if is_day else NIGHT_CAP_SECONDS)

        entering_burst = mode == "burst" and prev_mode == "quiet"
        reset = not entering_burst and (
            (score > 0.0 and prev_silent > 0)
            or (prev_is_day is not None and prev_is_day != is_day)
            or mode != prev_mode
        )
        if reset:
            interval = RESET_INTERVAL_SECONDS
            silent = 0
        if schedule.in_hot_zone(now):
            interval = min(interval, HOT_CAP_SECONDS)
        wait = schedule.cut_to_next_event(max(0.0, interval - elapsed), now)

        if update:
            self.mode, self.consecutive_low, self.silent_polls = mode, low, silent
            self.is_day = is_day
        return Decision(wait, reset)


class _Coalesced:
    """Run one async job at a time; a trigger during a run reruns it once."""

    def __init__(self, name: str, job: Callable[[], Awaitable[object]]):
        self.name = name
        self.job = job
        self.task: asyncio.Task | None = None
        self.pending = False

    def trigger(self) -> None:
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(self._run())
        else:
            self.pending = True

    async def _run(self) -> None:
        while True:
            self.pending = False
            try:
                await self.job()
            except Exception:
                logger.exception("Background job failed name=%s", self.name)
            if not self.pending:
                return
            logger.info("Another %s is pending; running it again", self.name)

    async def cancel(self) -> None:
        if self.task and not self.task.done():
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass


@dataclass(eq=False)
class HeavyJob:
    """One kind of heavy work. Times are on the event loop's monotonic clock."""

    name: str
    run: Callable[[], Awaitable[bool]]  # returns success
    rest: Callable[[float], float]  # seconds to wait after a run of this length
    needed: Callable[[], bool] = lambda: True  # False clears the job without a run
    repeats: bool = False  # due again by itself after a success
    due: bool = True  # everything is due at start: a restart forgets waiting work
    not_before: float = 0.0
    ready_in: Callable[[dt.datetime], float | None] = lambda _: 0.0
    retrying: bool = False
    requests: list[int] = field(default_factory=list)  # operator request ids
    last_finished: dt.datetime | None = None  # aware
    last_duration: float | None = None
    last_ok: bool | None = None


RequestReport = Callable[[tuple[int, ...], bool | None], None]


class HeavyQueue:
    """Run heavy jobs one at a time, in list order, outside the quiet windows.

    ``report`` hears about operator requests a run takes: ``None`` when it
    starts, then whether it succeeded.
    """

    def __init__(
        self,
        jobs: list[HeavyJob],
        schedule: Callable[[], Schedule] = Schedule.from_settings,
        report: RequestReport = lambda _ids, _outcome: None,
    ) -> None:
        self.jobs = jobs
        self.schedule = schedule
        self.report = report
        self.running: str | None = None  # name of the job in progress
        self._requested = asyncio.Event()
        self._held_until: dt.datetime | None = None  # quiet window already logged

    def wake(self) -> None:
        """Re-evaluate waits, e.g. after the milestones changed."""
        self._requested.set()

    def request(self, job: HeavyJob) -> None:
        """Mark ``job`` due; requests made before it starts become one run."""
        job.due = True
        self._requested.set()

    async def run(self) -> None:
        await _wait_for_old_heavy_jobs()
        while True:
            self._requested.clear()
            clock = asyncio.get_running_loop().time()
            now = _registrar_now()
            waits = {
                job: max(delay, job.not_before - clock)
                for job in self.jobs
                if job.due and (delay := job.ready_in(now)) is not None
            }
            ready = [job for job, delay in waits.items() if delay <= 0]
            quiet_until = self.schedule().quiet_until(now)
            if ready and quiet_until is None:
                await self._run_job(ready[0])
                continue
            if ready and quiet_until is not None:
                wait = (quiet_until - now).total_seconds()
                if quiet_until != self._held_until:
                    self._held_until = quiet_until
                    logger.info(
                        "Quiet window holds heavy work names=%s until=%s",
                        ",".join(job.name for job in ready),
                        quiet_until.isoformat(),
                    )
            else:
                wait = min(waits.values(), default=None)
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(wait):
                    await self._requested.wait()

    async def _run_job(self, job: HeavyJob) -> None:
        loop = asyncio.get_running_loop()
        job.due = False  # a request during the run makes it due again
        taken, job.requests = tuple(job.requests), []
        started = loop.time()
        now = _registrar_now()
        overrun_warnings = []
        succeeded = False
        self.running = job.name
        self.report(taken, None)
        try:
            if not job.needed():
                if taken:
                    logger.warning(
                        "Heavy job skipped name=%s: no registration window is active",
                        job.name,
                    )
                self.report(taken, False)
                return
            logger.info("Heavy job started name=%s", job.name)
            overrun_warnings = [
                loop.call_later(
                    (milestone - now).total_seconds(),
                    logger.warning,
                    "Heavy job still running at milestone name=%s milestone=%s",
                    job.name,
                    milestone.isoformat(),
                )
                for milestone in self.schedule().milestones
                if milestone > now
            ]
            succeeded = await job.run()
        except Exception:
            logger.exception("Heavy job raised name=%s", job.name)
        finally:
            self.running = None
            for warning in overrun_warnings:
                warning.cancel()
        ended = loop.time()
        duration = ended - started
        job.retrying = not succeeded
        job.last_finished = dt.datetime.now(dt.UTC)
        job.last_duration = duration
        job.last_ok = succeeded
        self.report(taken, succeeded)
        if succeeded:
            logger.info(
                "Heavy job finished name=%s duration_s=%.1f", job.name, duration
            )
            job.due = job.due or job.repeats
            # A request that arrived during the run skips the rest.
            job.not_before = 0.0 if job.requests else ended + job.rest(duration)
        else:
            logger.error("Heavy job failed name=%s duration_s=%.1f", job.name, duration)
            job.due = True
            # A request that arrived during the run retries at once.
            job.not_before = 0.0 if job.requests else ended + HEAVY_RETRY_SECONDS
            # A bounded stop can expire while systemd is still cleaning up.
            await _wait_for_old_heavy_jobs()


def _pending_activity(comparison, current, previous) -> tuple[float, bool]:
    """Score unreported changes and report whether any section changed state."""
    score = len(comparison.new_courses) * 5.0 + len(comparison.removed_courses) * 5.0
    status_changed = bool(comparison.new_courses or comparison.removed_courses)
    for course in comparison.changed_courses:
        score += (len(course.added_sections) + len(course.removed_sections)) * 2.0
        status_changed |= bool(course.added_sections or course.removed_sections)
        now_course = current.courses.get(course.course_code)
        was_course = previous.courses.get(course.course_code)
        for change in course.modified_sections:
            score += (
                abs(
                    (change.current_enrollment or 0) - (change.previous_enrollment or 0)
                )
                / 5.0
            )
            if (
                change.current_capacity is not None
                and change.previous_capacity is not None
                and change.current_capacity != change.previous_capacity
            ):
                score += 3.0
            if now_course and was_course:
                now_sec = now_course.sections.get(change.section_id)
                was_sec = was_course.sections.get(change.section_id)
                if now_sec and was_sec:
                    status_changed |= _is_full(now_sec) != _is_full(was_sec)
    return score, status_changed


def _is_full(section) -> bool:
    return section.capacity > 0 and section.enrollment >= section.capacity


class TwoPhaseScheduler:
    """Poll the registrar on the declarative cadence and trigger reports."""

    def __init__(
        self,
        log_file: str | Path | None = None,
        no_telegram: bool = False,
        control: ControlStore | None = None,
    ):
        self.no_telegram = no_telegram
        self.control = control  # opened in start() when not given
        self._runtime_milestones: tuple[dt.datetime, ...] = ()
        self._taken: set[int] = set()  # operator requests already taken
        self._poll_now = False  # an operator asked for a poll
        self._poll_requests: list[int] = []  # waiting for the next download
        self._request_polls: dict[asyncio.Task, list[int]] = {}
        self._last_poll: tuple[dt.datetime | None, bool] | None = None  # (start, ok)
        # Request events (id, ok or None for started, when) not yet recorded.
        self._unreported: list[tuple[int, bool | None, dt.datetime]] = []
        self._next_poll_at: dt.datetime | None = None  # registrar wall time
        self._started_at = dt.datetime.now(dt.UTC)
        if log_file is None:
            log_dir = get_settings().directories.logs
            log_file = Path(log_dir) / "scheduler_decisions.jsonl"
        self.log_file = Path(log_file)

        self.cadence = Cadence()
        self._new_poll_processed = False
        self._poll_finished = asyncio.Event()  # wakes the polling loop
        self._last_poll_start: dt.datetime | None = None
        self._last_failure: dt.datetime | None = None
        self._hot_failures = 0  # consecutive failed polls inside a hot window
        self._last_change_score = 0.0
        self._deferred = False  # a report was held back by its cooldown
        self._report_failure_since: float | None = None
        self.last_report_sent_time: dt.datetime | None = None
        self.report_cooldown_seconds = COOLDOWN_SECONDS

        self._report_cycle_lock = asyncio.Lock()
        self._report_job = _Coalesced(
            "Telegram report", lambda: self._run_report_cycle(force_poll=False)
        )
        self._site_job = HeavyJob(
            "site",
            self._build_and_upload_site,
            rest=lambda duration: max(
                SITE_REST_MIN_SECONDS, SITE_REST_FACTOR * duration
            ),
            needed=self._any_semester_active,
        )
        self._successful_poll_starts: dict[str, dt.datetime] = {}
        self._live_completed: dict[str, str] = {}
        self._live_job = HeavyJob(
            "forecast-live",
            self._run_live_forecast,
            rest=lambda _: 0.0,
            repeats=True,
            ready_in=self._live_ready_in,
        )
        self._priorities_job = HeavyJob(
            "priorities",
            self._refresh_priorities,
            rest=lambda _: PRIORITIES_INTERVAL_SECONDS,
            repeats=True,
        )
        # In priority order, so one build publishes what the jobs before it changed.
        self._heavy = HeavyQueue(
            [self._priorities_job, self._live_job, self._site_job],
            schedule=self._schedule,
            report=self._report_requests,
        )
        self.reporting_service = None
        self._reporting_service_class = None
        try:
            from ..services.reporting_service import ReportingService as RS

            self._reporting_service_class = RS  # type: ignore[assignment]
        except ImportError:
            logger.warning("ReportingService unavailable")

        self._semester: str | None = None  # active semester, learned from polls
        self._rows_digest: str | None = None  # parsed rows of the last stored poll
        self._latest_poll: PollResult | None = None  # consumed by the next check

        self.downloader = DataDownloader()
        self.pending_polls: asyncio.Queue = asyncio.Queue()
        self._in_flight: set[asyncio.Task] = set()  # started, not yet processed

    @property
    def mode(self) -> str:
        return self.cadence.mode

    def _schedule(self) -> Schedule:
        return Schedule.from_settings(runtime=self._runtime_milestones)

    # Control state shared with the bot (control.db)

    async def _control_loop(self) -> None:
        while True:
            await asyncio.sleep(CONTROL_TICK_SECONDS)
            self._control_tick()

    def _control_tick(self) -> None:
        """Merge runtime milestones, take requests and write the status."""
        if self.control is None:
            return
        try:
            times = self.control.active_milestone_times()
            if times != self._runtime_milestones:
                logger.info("Runtime milestones changed count=%d", len(times))
                self._runtime_milestones = times
                self._poll_finished.set()  # the loop recomputes its wait
                self._heavy.wake()  # quiet windows moved
            self._flush_requests(self.control)
            self._take_requests(self.control)
            self.control.write_status(self._status())
        except Exception as error:
            logger.warning("Control update failed: %s", error)

    def _take_requests(self, control: ControlStore) -> None:
        now = dt.datetime.now(dt.UTC)
        for request in control.open_requests():
            if request.id in self._taken:
                continue
            if now - request.requested_at > REQUEST_EXPIRY:
                control.finish_request(request.id, "expired")
                logger.warning("Operator request expired action=%s", request.action)
                continue
            self._taken.add(request.id)
            logger.info("Operator request taken action=%s", request.action)
            if request.action == "poll":
                self._poll_requests.append(request.id)
                self._poll_now = True
                self._poll_finished.set()
                continue
            job = self._site_job if request.action == "site" else self._priorities_job
            job.requests.append(request.id)
            job.not_before = 0.0  # skip the rest; the quiet window still holds
            self._heavy.request(job)

    def _report_requests(self, ids: tuple[int, ...] | list[int], ok: bool | None):
        if self.control is None:
            return
        at = dt.datetime.now(dt.UTC)
        self._unreported.extend((request_id, ok, at) for request_id in ids)
        self._flush_requests(self.control)

    def _flush_requests(self, control: ControlStore) -> None:
        """Record request events with their own times; keep failures for later.

        Events of one request stay in order: once one fails, its later events
        wait too. Other requests go on.
        """
        blocked: set[int] = set()
        kept: list[tuple[int, bool | None, dt.datetime]] = []
        for event in self._unreported:
            request_id, ok, at = event
            if request_id not in blocked:
                try:
                    if ok is None:
                        control.start_request(request_id, at=at)
                    else:
                        control.finish_request(
                            request_id, "ok" if ok else "failed", at=at
                        )
                    continue
                except Exception as error:
                    logger.warning("Could not record an operator request: %s", error)
                    blocked.add(request_id)
            kept.append(event)
        self._unreported = kept

    def _status(self) -> dict:
        timezone = get_timezone()
        now = _registrar_now()
        schedule = self._schedule()

        def aware(value: dt.datetime | None) -> str | None:
            return None if value is None else value.replace(tzinfo=timezone).isoformat()

        runtime = {
            time.astimezone(timezone).replace(tzinfo=None)
            for time in self._runtime_milestones
        }
        upcoming = next((m for m in schedule.milestones if m > now), None)
        jobs = {}
        for job in self._heavy.jobs:
            if self._heavy.running == job.name:
                state = "running"
            elif job.due and job.retrying:
                state = "retrying"
            elif job.due and job.ready_in(now) is not None:
                state = "due"
            else:
                state = "idle"
            jobs[job.name] = {
                "state": state,
                "last_finished": job.last_finished and job.last_finished.isoformat(),
                "duration_s": job.last_duration,
                "ok": job.last_ok,
            }
        report = self.last_report_sent_time
        poll_started, poll_ok = self._last_poll or (None, None)
        return {
            "mode": self.mode,
            "started": self._started_at.isoformat(),
            "last_poll": {
                "started": aware(poll_started),
                "ok": poll_ok,
            },
            "next_poll": aware(self._next_poll_at),
            "hot": schedule.in_hot_zone(now),
            "next_milestone": upcoming
            and {"at": aware(upcoming), "runtime": upcoming in runtime},
            "jobs": jobs,
            "last_report": report and report.astimezone().isoformat(),
        }

    def get_next_poll_interval(
        self,
        last_change_score: float = 0,
        timestamp: dt.datetime | None = None,
        update_state: bool = True,
    ) -> tuple[float, Decision]:
        """Return the wait before the next poll and log the decision."""
        now = timestamp if timestamp is not None else _registrar_now()
        decision = self.cadence.step(
            last_change_score,
            now,
            self._schedule(),
            update=update_state,
            elapsed=_seconds_since(self._last_poll_start, now),
        )
        self._log_decision(
            {
                "timestamp": now.isoformat(),
                "change_score": last_change_score,
                "mode": self.cadence.mode,
                "consecutive_low": self.cadence.consecutive_low,
                "silent_polls": self.cadence.silent_polls,
                "final_interval_seconds": decision.interval,
                "reset_condition": decision.reset,
            }
        )
        return decision.interval, decision

    def _next_wait(self) -> float | None:
        """Seconds until the next poll, or None to wait for the one in flight."""
        now = _registrar_now()
        schedule = self._schedule()
        if self._hot_failures and self._in_flight:
            return None  # also when the window ends while a retry is running
        if self._poll_now:
            self._poll_now = False
            return 0.0
        if self._hot_failures and schedule.in_hot_zone(now):
            delay = HOT_RETRY_SECONDS[
                min(self._hot_failures, len(HOT_RETRY_SECONDS)) - 1
            ]
            wait = max(0.0, delay - _seconds_since(self._last_failure, now))
            return schedule.cut_to_next_event(wait, now)
        wait, _ = self.get_next_poll_interval(
            self._last_change_score, now, update_state=self._new_poll_processed
        )
        self._new_poll_processed = False
        return wait

    def _record_poll(
        self, result: "PollResult | None", started: dt.datetime | None = None
    ) -> None:
        """Record a finished poll (None: the download failed) and wake the loop."""
        now = _registrar_now()
        self._last_poll = (started, result is not None and result.success)
        if result is not None and result.success:
            self._hot_failures = 0
            if started is not None and (semester := result.semester or self._semester):
                previous = self._successful_poll_starts.get(semester, started)
                self._successful_poll_starts[semester] = max(started, previous)
                self._heavy.request(self._live_job)
            self._last_change_score = result.change_score
            self._new_poll_processed = True
        elif self._schedule().in_hot_zone(now):
            self._hot_failures += 1
            self._last_failure = now
        else:
            self._hot_failures = 0
            self._last_change_score = 0.0
            self._new_poll_processed = True
        self._poll_finished.set()

    async def _wait_for_poll(self, seconds: float | None) -> bool:
        """Sleep for ``seconds``; return True early if a poll finishes first."""
        try:
            async with asyncio.timeout(seconds):
                await self._poll_finished.wait()
        except TimeoutError:
            return False
        return True

    def _log_decision(self, entry: dict) -> None:
        """Append one decision to the JSON-lines log."""
        try:
            self.log_file.parent.mkdir(parents=True, exist_ok=True)
            with self.log_file.open("a", encoding="utf-8") as f:
                f.write(json.dumps(entry) + "\n")
        except OSError:
            logger.warning("Failed to write scheduler decision log %s", self.log_file)

    def _get_next_report_time(self) -> dt.datetime:
        """Next :15 or :45 in registrar-local wall time."""
        now = _registrar_now()
        hour = now.replace(minute=0, second=0, microsecond=0)
        slots = [
            hour + dt.timedelta(hours=h, minutes=m) for h in (0, 1) for m in (15, 45)
        ]
        return min(t for t in slots if t > now)

    def _any_semester_active(self) -> bool:
        from ..services.website_service import WebsiteService

        if WebsiteService().is_any_semester_active():
            return True
        logger.info("Outside active registration windows; skipping the site build")
        return False

    async def _build_and_upload_site(self) -> bool:
        """Generate, then upload, each in a disposable resource-capped process."""
        from ..services.website_service import DEPLOY_TIMEOUT_SECONDS

        # Two scope names: systemd may still be removing the first scope when the
        # upload starts. Wrangler is a Node process, so it gets the same caps.
        return await _run_seatwatch(
            ["deploy"], "site", get_settings().website.generation_timeout_seconds
        ) and await _run_seatwatch(
            ["deploy", "--upload-only"], "site-upload", DEPLOY_TIMEOUT_SECONDS + 60
        )

    async def _refresh_priorities(self) -> bool:
        """Refresh the priority lists; a changed one makes the site due."""
        before = self._priority_list_hashes()
        succeeded = await _run_seatwatch(
            ["priorities", "refresh"], "priorities", PRIORITIES_TIMEOUT_SECONDS
        )
        # One term can change even when another one fails.
        if self._priority_list_hashes() != before:
            logger.info("Priority lists changed; the site is out of date")
            self._heavy.request(self._site_job)
        return succeeded

    @staticmethod
    def _priority_list_hashes() -> dict[Path, str]:
        root = Path(get_settings().directories.data_storage) / "priorities"
        return {
            path: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in root.glob("*/latest.json")
        }

    def _live_candidate(self, now: dt.datetime) -> tuple[dt.datetime, str, str] | None:
        settings = get_settings()
        root = Path(settings.directories.data_storage)
        eligible = []
        for semester, polled in self._successful_poll_starts.items():
            slots = configured_slots(semester, settings)
            active = active_slot(slots, now)
            if active is None:
                continue
            slot, opens = active
            if (
                slot == next(reversed(slots))
                or polled < opens + POLL_DELAY
                or self._live_completed.get(semester) == slot
            ):
                continue
            slug = semester_to_slug(semester)
            if not forecast_path(root, slug).is_file():
                continue
            try:
                live = load_live_forecast(live_forecast_path(root, slug), semester)
            except (OSError, ValueError):
                logger.warning("Could not read live forecast semester=%s", semester)
                live = None
            if (
                live is not None
                and slots.get(live["asOf"]["slot"], dt.datetime.min) >= opens
            ):
                self._live_completed[semester] = slot
                continue
            eligible.append((opens + UPDATE_DELAY, semester, slot))
        return min(eligible, default=None)

    def _live_ready_in(self, now: dt.datetime) -> float | None:
        candidate = self._live_candidate(now)
        return (candidate[0] - now).total_seconds() if candidate else None

    async def _run_live_forecast(self) -> bool:
        now = _registrar_now()
        candidate = self._live_candidate(now)
        if candidate is None or candidate[0] > now:
            return True
        _, semester, slot = candidate
        succeeded = await _run_seatwatch(
            ["forecast", "live", "--semester", semester],
            "forecast-live",
            PRIORITIES_TIMEOUT_SECONDS,
        )
        if succeeded:
            self._live_completed[semester] = slot
            if not self._site_job.retrying:
                self._site_job.not_before = 0.0  # publish without the build rest
            self._heavy.request(self._site_job)
        return succeeded

    def _cooled_down(self, last, seconds: float, now: dt.datetime) -> bool:
        return last is None or (now - last).total_seconds() >= seconds

    async def _check_and_trigger_updates(self):
        """Report and publish when unreported snapshots hold significant changes."""
        try:
            from ..cli.utils import detect_active_semester
            from ..data.snapshot_comparator import SnapshotComparator
        except ImportError:
            from seatwatch.cli.utils import detect_active_semester
            from seatwatch.data.snapshot_comparator import SnapshotComparator

        try:
            self._deferred = False
            poll, self._latest_poll = self._latest_poll, None
            if poll is not None and poll.db_manager is not None:
                db_manager = poll.db_manager
                semester = poll.semester
            else:
                poll = None
                semester = self._semester or await detect_active_semester()
                db_manager = DatabaseManager(semester=semester)
            latest_snapshot_id = db_manager.get_latest_snapshot_id()
            last_reported_id = db_manager.get_last_reported_snapshot_id()
            if not latest_snapshot_id:
                return

            # A single retained snapshot is only a baseline. If history exists,
            # compare the latest state against its first retained snapshot so
            # the initial reporting cycle does not discard changes.
            if not last_reported_id:
                first_snapshot_id = db_manager.get_first_snapshot_id()
                if first_snapshot_id is None or first_snapshot_id == latest_snapshot_id:
                    logger.info(
                        "First run with one snapshot; setting baseline reported "
                        "snapshot_id=%s semester=%s",
                        latest_snapshot_id,
                        semester,
                    )
                    db_manager.add_reporting_log(
                        snapshot_id=latest_snapshot_id, changes_were_found=False
                    )
                    return
                logger.info(
                    "First run with retained history; comparing latest "
                    "snapshot_id=%s against first snapshot_id=%s semester=%s",
                    latest_snapshot_id,
                    first_snapshot_id,
                    semester,
                )
                last_reported_id = first_snapshot_id

            if latest_snapshot_id == last_reported_id:
                return

            # The poll already read the latest snapshot and the one before it.
            current = (
                poll.latest_snapshot
                if poll and latest_snapshot_id == poll.snapshot_id_after
                else None
            ) or db_manager.get_snapshot_data(latest_snapshot_id)
            previous = (
                poll.previous_snapshot
                if poll and last_reported_id == poll.previous_snapshot_id
                else None
            ) or db_manager.get_snapshot_data(last_reported_id)
            if not current or not previous:
                return

            comparison = SnapshotComparator().compare_snapshots(current, previous)
            score, status_changed = _pending_activity(comparison, current, previous)
            if not (status_changed or score >= 1.0):
                if self._report_failure_since is not None:
                    self._report_job.trigger()
                # Minor changes accumulate; the reporting log is not advanced.
                logger.info(
                    "Minor activity; accumulating changes semester=%s score=%.1f",
                    semester,
                    score,
                )
                return

            logger.info(
                "Significant activity semester=%s score=%.1f status_changed=%s",
                semester,
                score,
                status_changed,
            )
            if not self.no_telegram:
                logger.info("Triggering Telegram report semester=%s", semester)
                self._report_job.trigger()
            self._heavy.request(self._site_job)

        except Exception:
            logger.exception("Error in check_and_trigger_updates")

    async def _single_poll_and_process(self) -> float:
        """Download and process the latest file once; return its change score."""
        started = self._last_poll_start = _registrar_now()
        result = None
        try:
            result = await self._process_file(await self.downloader.download())
        finally:
            self._record_poll(result, started)
        return result.change_score

    async def _process_file(self, file_path: str) -> "PollResult":
        try:
            from ..cli.commands import PollCommand
        except ImportError:
            from seatwatch.cli.commands import PollCommand

        result = await PollCommand(debug=False).run_with_result(
            file_path=file_path,
            semester=self._semester,
            previous_digest=self._rows_digest,
        )
        if not result.success:
            # The digest stays, so the same rows are processed again next time.
            return result
        self._rows_digest = result.rows_digest
        self._semester = result.semester or self._semester
        self._latest_poll = None if result.unchanged else result
        if not self._report_heartbeat_blocked():
            await send_heartbeat()  # an unchanged file is still a healthy poll
        return result

    def _report_heartbeat_blocked(self) -> bool:
        return (
            self._report_failure_since is not None
            and time.monotonic() - self._report_failure_since
            >= REPORT_FAILURE_HEARTBEAT_SECONDS
        )

    async def _process_pending_polls_loop(self):
        """Process downloads in chronological FIFO order and trigger updates."""
        while True:
            try:
                download_task, poll_start_time = await self.pending_polls.get()
                result = None
                try:
                    file_path = await download_task
                    logger.info(
                        "Processing poll started_at=%s",
                        poll_start_time.strftime("%H:%M:%S"),
                    )
                    result = await self._process_file(file_path)
                except Exception:
                    logger.exception("Error processing pending poll")
                self._in_flight.discard(download_task)
                self._record_poll(result, poll_start_time)
                self._report_requests(
                    self._request_polls.pop(download_task, []),
                    result is not None and result.success,
                )
                if result is not None and result.success:
                    if result.unchanged:
                        logger.info("No registrar changes; nothing stored")
                    if (
                        not result.unchanged
                        or self._deferred
                        or self._report_failure_since is not None
                    ):
                        await self._check_and_trigger_updates()
                self.pending_polls.task_done()
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("Error in pending polls loop")
                await asyncio.sleep(1)

    async def _run_report_cycle(self, force_poll: bool = True) -> float:
        """Serialize stateful reporting across scheduled and event-driven triggers."""
        async with self._report_cycle_lock:
            return await self._run_report_cycle_unlocked(force_poll=force_poll)

    async def _run_report_cycle_unlocked(self, force_poll: bool = True) -> float:
        """Optionally poll, then generate and send the stateful report."""
        logger.info("Starting reporting cycle force_poll=%s", force_poll)
        if force_poll:
            start_time = time.time()
            change_score = await self._single_poll_and_process()
            logger.info(
                "Data fetched duration_s=%.1f change_score=%.2f mode=%s",
                time.time() - start_time,
                change_score,
                self.mode,
            )
        else:
            change_score = self._last_change_score

        if not self.no_telegram and not self._cooled_down(
            self.last_report_sent_time, self.report_cooldown_seconds, dt.datetime.now()
        ):
            self._deferred = True
            logger.info("Telegram report on cooldown; will report next cycle")
            return change_score

        try:
            if self._reporting_service_class and not self.reporting_service:
                try:
                    from ..cli.utils import detect_active_semester
                except ImportError:
                    from seatwatch.cli.utils import detect_active_semester

                semester = self._semester or await detect_active_semester()
                self.reporting_service = self._reporting_service_class(
                    semester=semester
                )
                logger.info("Reporting semester=%s", semester or "default")

            if not self.reporting_service:
                logger.error("ReportingService not initialized; skipping report")
                return change_score
            changes_found = await self.reporting_service.run_stateful_report_cycle(
                send_telegram=not self.no_telegram,
                debug_mode=False,
            )
        except Exception:
            logger.exception("Error during reporting")
            if not self.no_telegram and self._report_failure_since is None:
                self._report_failure_since = time.monotonic()
            return change_score

        resume_heartbeat = self._report_heartbeat_blocked()
        self._report_failure_since = None
        if not changes_found:
            logger.info("No significant changes to report")
        elif self.no_telegram:
            logger.info("Report generated; not sent (--no-telegram)")
        elif not get_settings().notifications.dry_run:
            logger.info("Report generated and sent")
            self.last_report_sent_time = dt.datetime.now()
        if resume_heartbeat:
            await send_heartbeat()
        return change_score

    async def _scheduled_report_loop(self) -> None:
        """Run stateful reports at :15 and :45 without forcing an extra poll."""
        while True:
            next_report_time = self._get_next_report_time()
            await asyncio.sleep(
                max(0.0, (next_report_time - _registrar_now()).total_seconds())
            )
            try:
                await self._run_report_cycle(force_poll=False)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Scheduled stateful report failed")

    async def start(self):
        """Run the polling loop."""
        logger.info("Starting two-phase scheduler (event-driven polling)")
        if self.control is None:
            self.control = ControlStore.from_settings()
        log_handler = ControlLogHandler(self.control, "scheduler")
        package_logger = logging.getLogger("seatwatch")
        package_logger.addHandler(log_handler)
        self._control_tick()  # runtime milestones count from the first poll
        control_task = asyncio.create_task(self._control_loop())
        try:
            await self._run()
        finally:
            control_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await control_task
            package_logger.removeHandler(log_handler)

    async def _run(self) -> None:
        schedule = self._schedule()
        upcoming = [m for m in schedule.milestones if m > _registrar_now()]
        logger.info(
            "Schedule loaded milestones=%d next=%s",
            len(schedule.milestones),
            upcoming[0].isoformat() if upcoming else "none",
        )

        logger.info("Performing initial sync")
        try:
            await self._single_poll_and_process()
        except Exception:
            logger.exception("Initial sync failed")
        await self._check_and_trigger_updates()

        processor_task = asyncio.create_task(self._process_pending_polls_loop())
        scheduled_report_task = asyncio.create_task(self._scheduled_report_loop())
        heavy_task = asyncio.create_task(self._heavy.run())
        try:
            while True:
                self._poll_finished.clear()
                wait = self._next_wait()
                self._next_poll_at = (
                    None
                    if wait is None
                    else _registrar_now() + dt.timedelta(seconds=wait)
                )
                if wait is None:
                    logger.info("Waiting for the retry in flight")
                else:
                    logger.info(
                        "Next poll in wait_s=%d mode=%s failures=%d",
                        wait,
                        self.mode.upper(),
                        self._hot_failures,
                    )
                if await self._wait_for_poll(wait):
                    continue  # its result may change the wait

                self._last_poll_start = _registrar_now()
                download_task = asyncio.create_task(self.downloader.download())
                self._in_flight.add(download_task)
                if self._poll_requests:
                    taken, self._poll_requests = self._poll_requests, []
                    self._request_polls[download_task] = taken
                    self._report_requests(taken, None)
                await self.pending_polls.put((download_task, self._last_poll_start))
        except KeyboardInterrupt:
            logger.warning("Scheduler interrupted by user")
        finally:
            for task in (processor_task, scheduled_report_task, heavy_task):
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass
            await self._report_job.cancel()
            logger.info("Scheduler stopped")
