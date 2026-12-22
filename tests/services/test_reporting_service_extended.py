"""Extended tests for the reporting service (untested pathways)."""

from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.unit

from seatwatch.core.exceptions import ReportGenerationError
from seatwatch.services.reporting_service import ReportingService


@pytest.mark.asyncio
async def test_without_a_previous_snapshot_nothing_is_written_or_sent(
    current_snapshot,
):
    with (
        patch("seatwatch.services.reporting_service.DatabaseManager"),
        patch("seatwatch.services.reporting_service.TelegramReporter") as telegram_cls,
    ):
        service = ReportingService()
        assert await service.generate_and_send_reports(current_snapshot) == (True, [])

    telegram_cls.assert_not_called()


@pytest.mark.asyncio
async def test_debug_mode_writes_the_post_without_sending(
    tmp_path, make_settings, current_snapshot, previous_snapshot
):
    settings = make_settings(directories={"text_reports": str(tmp_path)})
    with (
        patch("seatwatch.services.reporting_service.DatabaseManager"),
        patch("seatwatch.services.reporting_service.TelegramReporter") as telegram_cls,
        patch("seatwatch.config.get_settings", return_value=settings),
    ):
        service = ReportingService()
        ok, files = await service.generate_and_send_reports(
            current_snapshot, previous_snapshot, debug_mode=True
        )

    assert ok
    assert [p.suffix for p in tmp_path.iterdir()] == [".html"]
    assert len(files) == 1
    telegram_cls.assert_not_called()


@pytest.mark.asyncio
async def test_a_failed_send_raises_report_generation_error(
    tmp_path, make_settings, current_snapshot, previous_snapshot
):
    reporter = AsyncMock()
    reporter.course_link = AsyncMock(return_value=lambda _code: None)
    reporter.send_post.side_effect = OSError("fail")
    settings = make_settings(directories={"text_reports": str(tmp_path)})
    with (
        patch("seatwatch.services.reporting_service.DatabaseManager"),
        patch(
            "seatwatch.services.reporting_service.TelegramReporter",
            return_value=reporter,
        ),
        patch("seatwatch.config.get_settings", return_value=settings),
    ):
        service = ReportingService()
        with pytest.raises(ReportGenerationError, match="Report generation failed"):
            await service.generate_and_send_reports(current_snapshot, previous_snapshot)
