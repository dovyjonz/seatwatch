"""Tests for TwoPhaseScheduler loop and orchestration methods."""

import asyncio
from datetime import datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.unit


@pytest.fixture(autouse=True)
def _use_mock_decision_logger(mock_decision_logger):
    """Pull in mock_decision_logger from conftest for this module."""


from seatwatch.automation.scheduler import TwoPhaseScheduler, isolated_command


class TestTwoPhaseSchedulerLoop:
    """Tests for TwoPhaseScheduler loop and orchestration."""

    @pytest.fixture
    def scheduler(self, make_settings):
        """Create a scheduler with mocked settings."""
        with (
            patch(
                "seatwatch.automation.scheduler.get_settings",
                return_value=make_settings(semesters={}),
            ),
        ):
            yield TwoPhaseScheduler(no_telegram=True)

    @pytest.mark.asyncio
    @pytest.mark.parametrize(("unchanged", "checks"), [(True, 0), (False, 1)])
    async def test_unchanged_poll_in_the_queue_skips_the_update_check(
        self, scheduler, unchanged, checks
    ):
        """Only a poll that stored something looks for reportable changes."""
        download = asyncio.create_task(asyncio.sleep(0, result="/tmp/new.xls"))
        await scheduler.pending_polls.put((download, datetime(2024, 1, 15, 10, 0)))
        consumer = asyncio.create_task(scheduler._process_pending_polls_loop())
        poll = MagicMock(success=True, unchanged=unchanged, change_score=1.0)
        with (
            patch.object(scheduler, "_process_file", AsyncMock(return_value=poll)),
            patch.object(scheduler, "_check_and_trigger_updates", AsyncMock()) as check,
        ):
            await asyncio.wait_for(scheduler.pending_polls.join(), 2)
        consumer.cancel()
        assert check.await_count == checks
        assert scheduler._last_change_score == 1.0


class TestIsolatedCommand:
    @staticmethod
    def _which(available):
        return lambda name: f"/usr/bin/{name}" if name in available else None

    def test_scope_with_memory_cap_and_low_priority(self, monkeypatch):
        monkeypatch.setenv("XDG_RUNTIME_DIR", "/run/user/1000")
        with patch(
            "seatwatch.automation.scheduler.shutil.which",
            self._which({"systemd-run", "nice", "ionice"}),
        ):
            command = isolated_command(["python", "-m", "build"], "600M", "site")

        assert command == [
            "systemd-run",
            "--user",
            "--scope",
            "--quiet",
            "--collect",
            "--unit=seatwatch-heavy-site",
            "-p",
            "MemoryMax=600M",
            "-p",
            "CPUWeight=20",
            "-p",
            "IOWeight=20",
            "--",
            "nice",
            "-n",
            "10",
            "ionice",
            "-c",
            "3",
            "python",
            "-m",
            "build",
        ]

    @pytest.mark.parametrize("runtime_dir", [None, ""])
    def test_without_a_user_manager_it_only_lowers_priority(
        self, monkeypatch, runtime_dir
    ):
        if runtime_dir is None:
            monkeypatch.delenv("XDG_RUNTIME_DIR", raising=False)
        else:
            monkeypatch.setenv("XDG_RUNTIME_DIR", runtime_dir)
        with patch(
            "seatwatch.automation.scheduler.shutil.which",
            self._which({"systemd-run", "nice", "ionice"}),
        ):
            command = isolated_command(["build"], "600M", "site")
        assert command == ["nice", "-n", "10", "ionice", "-c", "3", "build"]

    def test_runs_directly_when_no_tools_exist(self, monkeypatch):
        monkeypatch.setenv("XDG_RUNTIME_DIR", "/run/user/1000")
        with patch("seatwatch.automation.scheduler.shutil.which", lambda name: None):
            assert isolated_command(["build"], "600M", "site") == ["build"]
