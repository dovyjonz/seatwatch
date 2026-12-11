"""Tests for the event-driven _check_and_trigger_updates scheduler logic."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.unit


@pytest.fixture(autouse=True)
def _use_mock_decision_logger(mock_decision_logger):
    """Pull in mock_decision_logger from conftest for this module."""


from seatwatch.automation.scheduler import TwoPhaseScheduler


def _make_snapshot(courses=None):
    """Build a minimal mock EnrollmentSnapshot."""
    snap = MagicMock()
    snap.overall_fill = 0.5
    snap.courses = courses or {}
    return snap


def _make_comparison(new=(), removed=(), changed=()):
    """Build a minimal mock EnrollmentComparison."""
    comp = MagicMock()
    comp.new_courses = list(new)
    comp.removed_courses = list(removed)
    comp.changed_courses = list(changed)
    return comp


@pytest.fixture
def scheduler():
    """Create a TwoPhaseScheduler with mocked low zone (no telegram)."""
    return TwoPhaseScheduler(no_telegram=True)


class TestCheckAndTriggerUpdates:
    """Tests for TwoPhaseScheduler._check_and_trigger_updates."""

    @pytest.mark.asyncio
    async def test_no_snapshots_does_nothing(self, scheduler):
        """When there is no latest snapshot, _check_and_trigger_updates returns silently."""
        mock_db = MagicMock()
        mock_db.get_latest_snapshot_id.return_value = None

        with (
            patch(
                "seatwatch.automation.scheduler.DatabaseManager",
                return_value=mock_db,
            ),
            patch.object(scheduler._heavy, "request") as request,
            patch.object(
                TwoPhaseScheduler, "_run_report_cycle", new_callable=AsyncMock
            ) as mock_run_report_cycle,
        ):
            await scheduler._check_and_trigger_updates()

        request.assert_not_called()
        mock_run_report_cycle.assert_not_awaited()

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("enrollment", "requests"),
        [(30, 1), (28, 0)],
        ids=["section filled up", "minor change"],
    )
    async def test_only_a_significant_change_makes_the_site_due(
        self, scheduler, enrollment, requests
    ):
        """Open to full counts even when the enrollment barely moved."""

        def snapshot(enrolled):
            section = MagicMock(enrollment=enrolled, capacity=30)
            return _make_snapshot({"CS101": MagicMock(sections={"01": section})})

        section_change = MagicMock(
            section_id="01",
            current_enrollment=enrollment,
            previous_enrollment=29,
            current_capacity=30,
            previous_capacity=30,
        )
        change = MagicMock(
            course_code="CS101",
            added_sections=[],
            removed_sections=[],
            modified_sections=[section_change],
        )
        db = MagicMock()
        db.get_latest_snapshot_id.return_value = 2
        db.get_last_reported_snapshot_id.return_value = 1
        scheduler._latest_poll = MagicMock(
            db_manager=db,
            snapshot_id_after=2,
            latest_snapshot=snapshot(enrollment),
            previous_snapshot_id=1,
            previous_snapshot=snapshot(29),
        )

        with (
            patch(
                "seatwatch.data.snapshot_comparator.SnapshotComparator"
            ) as comparator,
            patch.object(scheduler._heavy, "request") as request,
        ):
            comparator.return_value.compare_snapshots.return_value = _make_comparison(
                changed=[change]
            )
            await scheduler._check_and_trigger_updates()

        assert request.call_count == requests

    @pytest.mark.asyncio
    async def test_report_cycle_force_poll_false_uses_cached_score(self):
        """_run_report_cycle with force_poll=False should not poll for a fresh score."""
        sched = TwoPhaseScheduler(no_telegram=True)

        sched._last_change_score = 42.0

        with (
            patch.object(
                sched, "_single_poll_and_process", new=AsyncMock(return_value=99.0)
            ) as mock_poll,
            patch.object(
                sched,
                "reporting_service",
                new=MagicMock(run_stateful_report_cycle=AsyncMock(return_value=False)),
            ),
        ):
            await sched._run_report_cycle(force_poll=False)

        mock_poll.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_report_cycle_force_poll_true_polls_for_fresh_score(self):
        """_run_report_cycle with force_poll=True should poll for a fresh score."""
        sched = TwoPhaseScheduler(no_telegram=True)

        with (
            patch.object(
                sched, "_single_poll_and_process", new=AsyncMock(return_value=99.0)
            ) as mock_poll,
            patch.object(
                sched,
                "reporting_service",
                new=MagicMock(run_stateful_report_cycle=AsyncMock(return_value=False)),
            ),
        ):
            await sched._run_report_cycle(force_poll=True)

        mock_poll.assert_awaited_once()
