"""The operator menu behind /test, driven with fake Telegram updates."""

import datetime as dt
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from zoneinfo import ZoneInfo

import pytest
from telegram.constants import ChatType
from telegram.error import BadRequest, TelegramError
from telegram.ext import ApplicationHandlerStop

from seatwatch.control.intake import intake
from seatwatch.control.store import ControlStore
from seatwatch.subscriptions.catalog import SubscriptionCatalog
from seatwatch.subscriptions.models import BotDiagnostics
from seatwatch.subscriptions.operator import OperatorMenu, request_result

pytestmark = pytest.mark.unit

ALMATY = ZoneInfo("Asia/Almaty")
OPERATOR = 41
NOW = dt.datetime(2026, 12, 21, 20, 0, tzinfo=ALMATY)


@pytest.fixture
def control(tmp_path):
    return ControlStore(tmp_path / "control.db")


@pytest.fixture
def menu(control, make_settings, current_snapshot, make_subscription_forecasts):
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    settings = make_settings(
        semesters={
            "Spring 2027": {
                "registrar_url": "https://registrar.test/x",
                "priorities": {
                    "1": [
                        ("2026-12-22T09:00:00", "Y4+"),
                        ("2026-12-23T09:00:00", "_Cap+"),
                    ]
                },
            }
        }
    )
    return OperatorMenu(
        control,
        settings=settings,
        tz=ALMATY,
        test_user_id=OPERATOR,
        forecasts=make_subscription_forecasts(provide_catalog),
        diagnostics=AsyncMock(
            return_value=BotDiagnostics(
                uptime="3h 2m", users=12, active_users=9, pending_deliveries=0
            )
        ),
        rich_test=AsyncMock(),
        clock=lambda: NOW,
    )


def make_update(*, text="", data=None, user_id=OPERATOR, private=True):
    message = SimpleNamespace(text=text, reply_text=AsyncMock(), message_id=7)
    query = None
    if data is not None:
        query = SimpleNamespace(
            data=data,
            message=message,
            answer=AsyncMock(),
            edit_message_text=AsyncMock(),
        )
    return SimpleNamespace(
        effective_message=message,
        effective_user=SimpleNamespace(id=user_id),
        effective_chat=SimpleNamespace(
            id=user_id, type=ChatType.PRIVATE if private else ChatType.GROUP
        ),
        callback_query=query,
    )


@pytest.fixture
def context():
    return SimpleNamespace(args=[], user_data={}, bot=Mock())


def labels(markup):
    return [button.text for row in markup.inline_keyboard for button in row]


async def press(menu, context, data):
    update = make_update(data=data)
    await menu.callback(update, context)
    update.callback_query.answer.assert_awaited_once()
    call = update.callback_query.edit_message_text.await_args
    return call.args[0], call.kwargs["reply_markup"]


async def send(menu, context, text):
    update = make_update(text=text)
    with pytest.raises(ApplicationHandlerStop):
        await menu.add_text(update, context)
    return update.effective_message.reply_text.await_args.args[0]


@pytest.mark.asyncio
async def test_others_get_no_reply(menu, context):
    for update in (
        make_update(user_id=42),
        make_update(private=False),
        make_update(data="op:home", user_id=42),
        make_update(data="op:act:site", private=False),
    ):
        await (menu.callback if update.callback_query else menu.command)(
            update, context
        )
        update.effective_message.reply_text.assert_not_awaited()
        if update.callback_query:
            update.callback_query.edit_message_text.assert_not_awaited()
    assert menu.control.open_requests() == []


@pytest.mark.asyncio
async def test_home_shows_health_next_milestone_and_six_buttons(menu, context, control):
    control.write_status(
        {
            "mode": "quiet",
            "last_poll": {
                "started": (NOW - dt.timedelta(minutes=2)).isoformat(),
                "ok": True,
            },
        },
        at=NOW - dt.timedelta(seconds=20),
    )
    update = make_update()

    await menu.command(update, context)

    reply = update.effective_message.reply_text.await_args
    assert reply.args[0] == (
        "Operator menu\n"
        "Scheduler polling, last check 2m ago.\n"
        "Next milestone: P1 Y4+ at 09:00, Tue 22 Dec, in 13h.\n"
        "Pending deliveries: 0"
    )
    assert labels(reply.kwargs["reply_markup"]) == [
        "Status",
        "Logs",
        "Milestones",
        "Announcements",
        "Actions",
        "Previews",
    ]


@pytest.mark.asyncio
async def test_add_a_milestone_then_cancel_and_restore_it(menu, context, control):
    text, markup = await press(menu, context, "op:ms:add")
    assert "2027-01-20 16:30 Cap raise" in text

    reply = await send(menu, context, "2027-01-20 16:30 Cap raise")

    assert reply == "Hidden milestone added for 16:30, Wed 20 Jan: Cap raise."
    (milestone,) = control.milestones()
    assert milestone.at == dt.datetime(2027, 1, 20, 16, 30, tzinfo=ALMATY)
    assert (milestone.label, milestone.source) == ("Cap raise", "manual")
    assert "op_add" not in context.user_data

    text, markup = await press(menu, context, "op:ms")
    assert "Cap raise (manual)" in text
    assert "hidden" in text  # the _Cap+ label is not shown
    await press(menu, context, f"op:ms:x:{milestone.id}:0")
    assert control.milestone(milestone.id).cancelled_at is not None
    text, markup = await press(menu, context, f"op:ms:r:{milestone.id}:0")
    assert control.milestone(milestone.id).cancelled_at is None
    assert "Cancel 16:30 20 Jan" in labels(markup)


@pytest.mark.asyncio
async def test_a_time_long_past_is_rejected_with_the_format(menu, context, control):
    await press(menu, context, "op:ms:add")

    reply = await send(menu, context, "2020-01-01 10:00 x")

    assert reply == (
        "Send a time from 1 hour ago to 120 days ahead, as YYYY-MM-DD HH:MM label, "
        "such as 2027-01-20 16:30 Cap raise."
    )
    assert control.milestones() == []
    assert context.user_data["op_add"]  # the next message is still the Add reply


@pytest.mark.asyncio
async def test_a_pasted_registrar_email_adds_its_milestone(menu, context, control):
    await press(menu, context, "op:ms:add")

    reply = await send(
        menu,
        context,
        "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES - EFFECTIVE FROM 16.00, "
        "DECEMBER 22, 2026\nSoM UG NUSM 401 Introduction to Being a Physician 1L 52",
    )

    assert reply.startswith("Capacity change from 16:00, Tue 22 Dec\nNUSM 401 1L\n")
    (milestone,) = control.milestones()
    assert milestone.source == "manual"
    (announcement,) = control.announcements()
    text, _ = await press(menu, context, "op:ann")
    assert "Capacity change: from 16:00, Tue 22 Dec, 1 section, milestone added" in text

    text, markup = await press(menu, context, f"op:an:cancel:{announcement.id}")
    assert (text, labels(markup)) == ("Milestone cancelled.", ["Restore"])
    assert control.active_milestone_times() == ()


@pytest.mark.asyncio
async def test_messages_without_a_pending_add_pass_through(menu, context):
    update = make_update(text="CSCI 151")

    await menu.add_text(update, context)  # no ApplicationHandlerStop

    update.effective_message.reply_text.assert_not_awaited()


@pytest.mark.asyncio
async def test_actions_queue_requests_and_warn_when_the_scheduler_is_stopped(
    menu, context, control
):
    control.write_status({"mode": "quiet"}, at=NOW - dt.timedelta(hours=3))

    text, _ = await press(menu, context, "op:act")
    assert "The scheduler is stopped. Requests expire after 10 minutes." in text

    update = make_update(data="op:act:site")
    await menu.callback(update, context)
    update.callback_query.answer.assert_awaited_once_with("Queued.")
    assert [request.action for request in control.open_requests()] == ["site"]


@pytest.mark.asyncio
async def test_finished_requests_are_reported_once(menu, control):
    request = control.add_request("site", at=NOW - dt.timedelta(minutes=5))
    control.start_request(request, at=NOW - dt.timedelta(minutes=4))
    control.finish_request(request, "ok", at=NOW - dt.timedelta(seconds=48))
    bot = Mock(send_message=AsyncMock())

    await menu.notify(bot)
    await menu.notify(bot)

    bot.send_message.assert_awaited_once_with(
        chat_id=OPERATOR, text="Site published in 3m 12s.", reply_markup=None
    )


def test_request_results_name_what_happened(control):
    failed = control.add_request("site")
    control.finish_request(failed, "failed")
    expired = control.add_request("poll")
    control.finish_request(expired, "expired")

    assert (
        request_result(control.request(failed)) == "Site publishing failed. See Logs."
    )
    assert request_result(control.request(expired)) == (
        "Check now expired: the scheduler didn't start it within 10 minutes."
    )


@pytest.mark.asyncio
async def test_logs_page_and_paging(menu, context, control):
    text, markup = await press(menu, context, "op:logs:0")
    assert text == "Logs\nNo warnings stored."

    for index in range(12):
        control.add_log("bot", "WARNING", f"warning {index} " + "x" * 600)
    text, markup = await press(menu, context, "op:logs:0")
    assert text.startswith("Logs 1–10 of 12\n")
    assert len(text) < 4096
    assert labels(markup) == ["Older", "Back"]
    text, markup = await press(menu, context, "op:logs:10")
    assert labels(markup) == ["Newer", "Back"]


@pytest.mark.asyncio
async def test_status_page_reads_every_part(menu, context, control):
    control.write_status(
        {
            "mode": "burst",
            "hot": True,
            "last_poll": {"started": NOW.isoformat(), "ok": True},
            "next_poll": NOW.isoformat(),
            "next_milestone": {"at": NOW.isoformat(), "runtime": True},
            "jobs": {
                "site": {
                    "state": "idle",
                    "last_finished": NOW.isoformat(),
                    "duration_s": 192,
                    "ok": True,
                }
            },
            "last_report": None,
            "started": NOW.isoformat(),
        },
        at=NOW,
    )

    text, _ = await press(menu, context, "op:status")

    assert "Mode: burst, hot window: yes" in text
    assert "Job site: idle, last 20:00, Mon 21 Dec, 3m 12s, ok" in text
    assert "Email intake is off." in text
    assert "Running for 3h 2m, 12 users (9 active), 0 pending deliveries" in text


@pytest.mark.asyncio
async def test_an_email_note_telegram_refused_is_sent_on_the_next_round(
    menu, control, registrar_email
):
    subject, body, received = registrar_email("1a03cdefd9ff8ea1")
    intake(
        control,
        message_id="m1",
        subject=subject,
        body=body,
        received_at=received,
        now=received,
        tz=menu.tz,
    )
    bot = Mock(send_message=AsyncMock(side_effect=[TelegramError("down"), None]))

    await menu.notify(bot)
    await menu.notify(bot)
    await menu.notify(bot)

    assert bot.send_message.await_count == 2
    sent = bot.send_message.await_args.kwargs
    assert sent["text"].startswith("Capacity change from 16:00")
    assert labels(sent["reply_markup"]) == ["Cancel milestone"]


@pytest.mark.asyncio
async def test_milestones_page_through_every_added_one(menu, context, control):
    for hour in range(1, 11):
        control.add_milestone(NOW + dt.timedelta(hours=hour), f"Raise {hour}", "email")

    text, markup = await press(menu, context, "op:ms")
    assert "Raise 8 " in text
    assert "Raise 9 " not in text
    assert "Later" in labels(markup)
    assert "Earlier" not in labels(markup)

    text, markup = await press(menu, context, "op:ms:p:8")
    assert "Raise 10 " in text
    assert "Raise 8 " not in text
    assert "Earlier" in labels(markup)
    assert "Later" not in labels(markup)
    ninth = control.milestones()[8]
    text, markup = await press(menu, context, f"op:ms:x:{ninth.id}:8")
    assert "Raise 9 (email, cancelled)" in text  # the same page stays open


@pytest.mark.asyncio
async def test_a_label_over_60_characters_is_rejected(menu, context, control):
    await press(menu, context, "op:ms:add")

    reply = await send(menu, context, "2027-01-20 16:30 " + "x" * 61)

    assert reply.startswith("Keep the label to 60 characters.")
    assert control.milestones() == []


@pytest.mark.asyncio
async def test_a_one_line_postponement_paste_keeps_its_time(menu, context, control):
    await press(menu, context, "op:ms:add")

    reply = await send(
        menu, context, "Registration for priority 2 is postponed to 21:30 today."
    )

    assert reply.startswith("Registration postponed from 21:30, Mon 21 Dec")
    (milestone,) = control.milestones()
    assert milestone.at == NOW.replace(hour=21, minute=30)


@pytest.mark.asyncio
async def test_a_paste_whose_times_have_passed_adds_nothing(menu, context, control):
    await press(menu, context, "op:ms:add")

    reply = await send(
        menu,
        context,
        "[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES - EFFECTIVE FROM 16.00, "
        "DECEMBER 20, 2026\nSoM UG NUSM 401 Introduction to Being a Physician 1L 52",
    )

    assert reply.startswith("That email has no time from 1 hour ago to 120 days")
    assert control.announcements() == []
    assert context.user_data.get("op_add")  # still waiting for a time


@pytest.mark.asyncio
async def test_a_paste_whose_reply_failed_is_sent_later_with_cancel(
    menu, context, control
):
    await press(menu, context, "op:ms:add")
    update = make_update(
        text="[SCHEDULE ANNOUNCEMENT] CAPACITY RAISE FOR COURSES - EFFECTIVE FROM "
        "16.00, DECEMBER 22, 2026\nSoM UG NUSM 401 Introduction to Being a Physician 1L 52"
    )
    update.effective_message.reply_text.side_effect = TelegramError("down")
    with pytest.raises(TelegramError):
        await menu.add_text(update, context)

    bot = Mock(send_message=AsyncMock())
    await menu.notify(bot)

    sent = bot.send_message.await_args.kwargs
    assert sent["text"].startswith("Capacity change from 16:00, Tue 22 Dec")
    assert labels(sent["reply_markup"]) == ["Cancel milestone"]


def _two_notes(control):
    for message_id in ("m1", "m2"):
        intake(
            control,
            message_id=message_id,
            subject="[IMP] " + "Very long registrar notice " * 40,
            body="See the registrar website. " * 30,
            received_at=NOW,
            now=NOW,
            tz=ALMATY,
        )


@pytest.mark.asyncio
async def test_a_refused_note_is_dropped_and_the_rest_still_go(menu, control):
    _two_notes(control)
    request = control.add_request("site")
    control.finish_request(request, "failed")
    bot = Mock(send_message=AsyncMock(side_effect=[BadRequest("too long"), None, None]))

    await menu.notify(bot)

    texts = [call.kwargs["text"] for call in bot.send_message.await_args_list]
    assert len(texts) == 3
    assert texts[2] == "Site publishing failed. See Logs."
    assert control.unsent_notes() == []
    assert all(len(text) <= 4096 for text in texts)


@pytest.mark.asyncio
async def test_a_note_telegram_could_not_take_still_lets_request_results_go(
    menu, control
):
    _two_notes(control)
    request = control.add_request("poll")
    control.finish_request(request, "expired")
    bot = Mock(send_message=AsyncMock(side_effect=[TelegramError("down"), None]))

    await menu.notify(bot)

    assert len(control.unsent_notes()) == 2
    assert bot.send_message.await_args.kwargs["text"].startswith("Check now expired")


@pytest.mark.asyncio
async def test_without_an_operator_nothing_is_marked_sent(menu, control):
    _two_notes(control)
    menu.test_user_id = None
    bot = Mock(send_message=AsyncMock())

    await menu.notify(bot)

    bot.send_message.assert_not_awaited()
    assert len(control.unsent_notes()) == 2
