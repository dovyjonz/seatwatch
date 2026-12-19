"""Tests."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.unit

from seatwatch.services.reporting_service import ReportingService


def test_reporting_service_defers_telegram_reporter_initialization():
    """ReportingService should not require Telegram credentials until sending."""
    with (
        patch("seatwatch.services.reporting_service.DatabaseManager"),
        patch("seatwatch.services.reporting_service.SnapshotComparator"),
        patch("seatwatch.services.reporting_service.ReportFormatter"),
        patch("seatwatch.services.reporting_service.TelegramReporter") as telegram_cls,
    ):
        service = ReportingService(semester="Summer 2026")

    telegram_cls.assert_not_called()
    assert getattr(service, "_telegram_reporter", None) is None


@pytest.mark.asyncio
async def test_sending_writes_the_html_post_and_sends_it_once(
    tmp_path, make_settings, current_snapshot, previous_snapshot
):
    """The Telegram sender is built only to send; the sent HTML is kept as .html."""
    fake_reporter = AsyncMock()
    fake_reporter.course_link = AsyncMock(return_value=lambda _code: None)
    settings = make_settings(directories={"text_reports": str(tmp_path)})

    with (
        patch("seatwatch.services.reporting_service.DatabaseManager"),
        patch(
            "seatwatch.services.reporting_service.TelegramReporter",
            return_value=fake_reporter,
        ) as telegram_cls,
        patch("seatwatch.config.get_settings", return_value=settings),
    ):
        service = ReportingService(semester="Spring 2024")
        ok, files = await service.generate_and_send_reports(
            current_snapshot, previous_snapshot
        )

    telegram_cls.assert_called_once_with()
    assert ok
    assert len(files) == 1
    assert files[0].endswith(".html")
    post = fake_reporter.send_post.await_args.args[0]
    assert (tmp_path / files[0]).read_text(encoding="utf-8") == post.html
    assert post.html.startswith("<h4>")
    assert "<footer>" in post.html


@pytest.mark.asyncio
async def test_failed_channel_post_leaves_the_pair_unreported_and_retry_sends_one(
    tmp_path, make_settings, current_snapshot, previous_snapshot
):
    from seatwatch.core.exceptions import ReportGenerationError
    from seatwatch.subscriptions.store import SubscriptionStore

    fake_db = MagicMock()
    fake_db.get_latest_snapshot_id.return_value = 2
    fake_db.get_last_reported_snapshot_id.return_value = 1
    fake_db.get_snapshot_data.side_effect = lambda snapshot_id: (
        current_snapshot if snapshot_id == 2 else previous_snapshot
    )
    fake_db.was_snapshot_reported.return_value = False
    fake_reporter = AsyncMock()
    fake_reporter.course_link = AsyncMock(return_value=lambda _code: None)
    fake_reporter.send_post.side_effect = [OSError("Telegram is down"), None]
    store = SubscriptionStore(tmp_path / "bot.db")
    settings = make_settings(directories={"text_reports": str(tmp_path)})

    with (
        patch(
            "seatwatch.services.reporting_service.DatabaseManager",
            return_value=fake_db,
        ),
        patch(
            "seatwatch.services.reporting_service.TelegramReporter",
            return_value=fake_reporter,
        ),
        patch("seatwatch.config.get_settings", return_value=settings),
    ):
        service = ReportingService(semester="Spring 2024", subscription_store=store)
        with pytest.raises(ReportGenerationError):
            await service.run_stateful_report_cycle(send_telegram=True)
        fake_db.add_reporting_log.assert_not_called()
        assert store.list_pending_batches()  # no digest is released

        assert await service.run_stateful_report_cycle(send_telegram=True) is True

    assert fake_reporter.send_post.await_count == 2  # one failed, one retry
    fake_db.add_reporting_log.assert_called_once_with(
        snapshot_id=2, changes_were_found=True
    )
    assert not store.list_pending_batches()


@pytest.mark.asyncio
async def test_stateful_report_cycle_honors_no_telegram(
    current_snapshot, previous_snapshot
):
    """Stateful reporting should still generate a report but skip Telegram."""
    fake_db = MagicMock()
    fake_db.get_latest_snapshot_id.return_value = 2
    fake_db.get_last_reported_snapshot_id.return_value = 1
    fake_db.get_snapshot_data.side_effect = lambda snapshot_id: (
        current_snapshot if snapshot_id == 2 else previous_snapshot
    )
    fake_db.add_reporting_log.return_value = None

    with (
        patch(
            "seatwatch.services.reporting_service.DatabaseManager",
            return_value=fake_db,
        ),
        patch("seatwatch.services.reporting_service.TelegramReporter") as telegram_cls,
    ):
        service = ReportingService(semester="Spring 2024")
        with patch.object(
            service,
            "generate_and_send_reports",
            new_callable=AsyncMock,
            return_value=(True, ["report.html"]),
        ) as generate_and_send_reports:
            assert await service.run_stateful_report_cycle(send_telegram=False) is True

    generate_and_send_reports.assert_awaited_once()
    assert generate_and_send_reports.await_args is not None
    assert generate_and_send_reports.await_args.kwargs["send_telegram"] is False
    telegram_cls.assert_not_called()


@pytest.mark.asyncio
async def test_stateful_first_run_sets_baseline_without_sending():
    fake_db = MagicMock()
    fake_db.get_latest_snapshot_id.return_value = 2
    fake_db.get_last_reported_snapshot_id.return_value = None
    fake_db.get_first_snapshot_id.return_value = 2
    fake_db.add_reporting_log.return_value = None

    with (
        patch(
            "seatwatch.services.reporting_service.DatabaseManager",
            return_value=fake_db,
        ),
        patch("seatwatch.services.reporting_service.TelegramReporter") as telegram_cls,
    ):
        service = ReportingService(semester="Spring 2024")
        with patch.object(
            service, "generate_and_send_reports", new_callable=AsyncMock
        ) as generate_and_send_reports:
            assert await service.run_stateful_report_cycle(send_telegram=True) is False

    generate_and_send_reports.assert_not_awaited()
    telegram_cls.assert_not_called()


@pytest.mark.asyncio
async def test_stateful_first_run_reports_retained_history(
    current_snapshot, previous_snapshot
):
    """A first report cycle must report changes in retained snapshot history."""
    fake_db = MagicMock()
    fake_db.get_latest_snapshot_id.return_value = 2
    fake_db.get_last_reported_snapshot_id.return_value = None
    fake_db.get_first_snapshot_id.return_value = 1
    fake_db.get_snapshot_data.side_effect = lambda snapshot_id: (
        current_snapshot if snapshot_id == 2 else previous_snapshot
    )
    fake_db.add_reporting_log.return_value = None

    with patch(
        "seatwatch.services.reporting_service.DatabaseManager",
        return_value=fake_db,
    ):
        service = ReportingService(semester="Spring 2024")
        with patch.object(
            service,
            "generate_and_send_reports",
            new_callable=AsyncMock,
            return_value=(True, ["report.html"]),
        ) as generate_and_send_reports:
            assert await service.run_stateful_report_cycle(send_telegram=False) is True

    generate_and_send_reports.assert_awaited_once_with(
        current_snapshot=current_snapshot,
        previous_snapshot=previous_snapshot,
        send_telegram=False,
        debug_mode=False,
    )
    fake_db.add_reporting_log.assert_called_once_with(
        snapshot_id=2, changes_were_found=True
    )


@pytest.mark.asyncio
async def test_generating_a_report_prunes_old_reports(
    tmp_path, make_settings, current_snapshot, previous_snapshot
):
    import os

    reports = tmp_path / "changes"
    reports.mkdir()
    for number in range(5):
        old = reports / f"old_{number}.html"
        old.write_text("old")
        os.utime(old, (1_000_000 + number, 1_000_000 + number))
    settings = make_settings(directories={"text_reports": str(reports)})

    with (
        patch("seatwatch.services.reporting_service.DatabaseManager"),
        patch("seatwatch.services.reporting_service.KEEP_REPORTS", 3),
        patch("seatwatch.config.get_settings", return_value=settings),
    ):
        service = ReportingService(semester="Spring 2024")
        _, files = await service.generate_and_send_reports(
            current_snapshot, previous_snapshot, send_telegram=False
        )

    kept = sorted(p.name for p in reports.glob("*.html"))
    assert len(kept) == 3
    assert os.path.basename(files[0]) in kept
