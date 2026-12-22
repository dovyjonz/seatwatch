"""Tests for the Telegram reporter module."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from pydantic import SecretStr
from telegram.error import NetworkError

from seatwatch.models import Course, EnrollmentSnapshot
from seatwatch.reporting.channel_post import ChannelPost
from seatwatch.reporting.telegram_reporter import TelegramReporter
from seatwatch.subscriptions.models import SubscriptionTarget
from seatwatch.subscriptions.payloads import watch_deep_link

pytestmark = pytest.mark.unit


@pytest.fixture
def mock_config(make_settings):
    """Settings with a temporary report directory and a short write delay."""
    return make_settings(
        directories={"text_reports": "/tmp/txt"},
        notifications={"dry_run": False},
    )


@pytest.fixture
def credentials(mock_config):
    return mock_config.model_copy(
        update={
            "telegram_bot_token": SecretStr("test_token"),
            "telegram_chat_id": SecretStr("123456789"),
        }
    )


@pytest.fixture
def reporter(mock_config, credentials):
    """Create a TelegramReporter instance with mocked dependencies."""
    with (
        patch(
            "seatwatch.reporting.telegram_reporter.get_settings",
            return_value=credentials,
        ),
        patch("seatwatch.reporting.telegram_reporter.Bot"),
    ):
        reporter = TelegramReporter()
        reporter.bot = AsyncMock()
        return reporter


def test_telegram_reporter_requires_credentials(mock_config):
    """Missing Telegram credentials should fail with an actionable message."""
    missing = mock_config.model_copy(
        update={"telegram_bot_token": None, "telegram_chat_id": None}
    )

    with (
        patch(
            "seatwatch.reporting.telegram_reporter.get_settings",
            return_value=missing,
        ),
        patch("seatwatch.reporting.telegram_reporter.Bot"),
        pytest.raises(ValueError, match="TELEGRAM_BOT_TOKEN"),
    ):
        TelegramReporter()


@pytest.mark.asyncio
async def test_send_post_sends_one_rich_message_with_its_sound_setting(reporter):
    reporter.bot.do_api_request = AsyncMock()

    await reporter.send_post(ChannelPost("<h4>A 1 1L is full</h4>", silent=True))

    call = reporter.bot.do_api_request.await_args
    assert call is not None
    method, params = call.args
    assert method == "sendRichMessage"
    assert params["chat_id"] == "123456789"
    assert params["rich_message"]["html"] == "<h4>A 1 1L is full</h4>"
    assert params["disable_notification"] is True
    assert params["reply_markup"] is None  # no buttons under channel posts


@pytest.mark.asyncio
async def test_send_post_propagates_telegram_failure(reporter):
    """The report cycle must not log success when Telegram rejects the send."""
    reporter.bot.do_api_request = AsyncMock(side_effect=NetworkError("unavailable"))

    with pytest.raises(NetworkError, match="unavailable"):
        await reporter.send_post(ChannelPost("<h4>x</h4>", silent=False))


@pytest.mark.asyncio
async def test_dry_run_sends_nothing(reporter):
    reporter.dry_run = True
    reporter.bot.do_api_request = AsyncMock()

    await reporter.send_post(ChannelPost("<h4>x</h4>", silent=False))

    reporter.bot.do_api_request.assert_not_awaited()


@pytest.mark.asyncio
async def test_course_link_covers_only_courses_in_the_snapshot(reporter):
    reporter.bot.get_me.return_value = SimpleNamespace(username="registrar_bot")
    snapshot = EnrollmentSnapshot(
        timestamp="t",
        semester="Fall 2026",
        overall_fill=0,
        courses={"CS 101": Course("CS 101", "CS", {}, 0)},
    )

    link = await reporter.course_link(snapshot)
    await reporter.course_link(snapshot)

    assert link("CS 101") == watch_deep_link(
        "registrar_bot", SubscriptionTarget("Fall 2026", "CS 101")
    )
    assert link("GONE 1") is None
    reporter.bot.get_me.assert_awaited_once()  # username is cached
