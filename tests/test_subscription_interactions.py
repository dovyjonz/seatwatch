"""Representative private-chat command and callback flows."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from telegram.constants import ChatType, ParseMode
from telegram.error import BadRequest

from seatwatch.models import Course, Section
from seatwatch.subscriptions.catalog import SubscriptionCatalog
from seatwatch.subscriptions.interactions import SubscriptionInteractions
from seatwatch.subscriptions.models import BotProfile, SubscriptionTarget
from seatwatch.subscriptions.payloads import (
    encode_target,
    encode_watch_import,
    encode_watch_payload,
)
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

COURSE_SHARE_URL = "https://seatwatch.fyi/courses/spring-2024/cs-101/?v=Abcd_123"


@pytest.fixture
def interaction(tmp_path, current_snapshot, make_subscription_forecasts):
    store = SubscriptionStore(tmp_path / "subscriptions.db")
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    return (
        SubscriptionInteractions(
            store,
            make_subscription_forecasts(provide_catalog),
            course_share_url=lambda _semester, _course: COURSE_SHARE_URL,
        ),
        store,
    )


@pytest.fixture
def multi_interaction(tmp_path, current_snapshot, make_subscription_forecasts):
    current_snapshot.courses["MATH 202"] = Course(
        course_code="MATH 202",
        department="MATH",
        sections={
            "1L": Section(
                section_id="1L",
                section_type="L",
                enrollment=10,
                capacity=30,
                fill=0.33,
            )
        },
        average_fill=0.33,
    )
    store = SubscriptionStore(tmp_path / "subscriptions.db")
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    return (
        SubscriptionInteractions(
            store,
            make_subscription_forecasts(provide_catalog),
            course_share_url=lambda _semester, _course: COURSE_SHARE_URL,
        ),
        store,
    )


def make_update(*, text="", callback_data=None, private=True, user_id=41, chat_id=91):
    message = SimpleNamespace(text=text, reply_text=AsyncMock())
    user = SimpleNamespace(id=user_id)
    chat = SimpleNamespace(
        id=chat_id,
        type=ChatType.PRIVATE if private else ChatType.GROUP,
    )
    callback = None
    if callback_data is not None:
        callback = SimpleNamespace(
            data=callback_data,
            message=message,
            answer=AsyncMock(),
            edit_message_text=AsyncMock(),
        )
    return SimpleNamespace(
        effective_message=message,
        effective_user=user,
        effective_chat=chat,
        callback_query=callback,
    )


def make_context(*args):
    return SimpleNamespace(args=list(args), user_data={})


def profile_button(reply, label):
    buttons = [
        button for row in reply.kwargs["reply_markup"].inline_keyboard for button in row
    ]
    assert all(len(button.callback_data.encode()) <= 64 for button in buttons)
    return next(button.callback_data for button in buttons if button.text == label)


@pytest.mark.asyncio
async def test_profile_picker_and_watch_verdicts(
    interaction, publish_subscription_forecast
):
    bot, store = interaction
    publish_subscription_forecast(with_forecast=False)
    context = make_context()
    update = make_update()
    await bot.profile(update, context)
    reply = update.effective_message.reply_text.await_args

    async def tap(previous, label):
        update = make_update(callback_data=profile_button(previous, label))
        await bot.callback(update, context)
        update.callback_query.answer.assert_awaited_once()
        return update.callback_query.edit_message_text.await_args

    reply = await tap(reply, "Y3")
    reply = await tap(reply, "SCAI")
    reply = await tap(reply, "Next")
    reply = await tap(reply, "Undeclared")
    assert "Verdicts appear when a forecast is published" in reply.args[0]
    assert store.get_profile(41) == BotProfile(3, "SCAI", "Undeclared")

    reply = await tap(reply, "Change")
    reply = await tap(reply, "Y3")
    reply = await tap(reply, "SCAI")
    reply = await tap(reply, "Computer Science")
    assert store.get_profile(41) == BotProfile(3, "SCAI", "Computer Science")

    publish_subscription_forecast()
    update = make_update()
    await bot.watch(update, make_context("CS 101 / 10L"))
    await bot.watches(update, context)
    for call in update.effective_message.reply_text.await_args_list:
        message = call.args[0]
        assert "Your slot: P2 Y3 · Tue 23 Jan 11:00 — likely full" in message
        assert (
            "· In Spring 2023, at least half of the sections taught by Rybakova were full by P1 Y2.\n· This section has 40 seats. Similar sections averaged 50 last Spring."
            in message
        )
        assert message.count("Forecast from 16 Jan") == 1
    await bot.watch(update, make_context("CS 101"))
    await bot.watches(update, context)
    message = update.effective_message.reply_text.await_args.args[0]
    assert "Your slot: P2 Y3 · Tue 23 Jan 11:00 — likely full" in message
    assert "CS 101 / 10L" not in message

    confirmation = await tap(reply, "Clear")
    assert store.get_profile(41) is not None
    await tap(confirmation, "Confirm clear")
    assert store.get_profile(41) is None
    await bot.watches(update, context)
    assert (
        "Set /profile to see your slot"
        in update.effective_message.reply_text.await_args.args[0]
    )


@pytest.mark.asyncio
async def test_watch_uses_live_forecast_and_falls_back(
    interaction,
    publish_subscription_forecast,
    publish_live_subscription_forecast,
    caplog,
):
    bot, store = interaction
    publish_subscription_forecast()
    update = make_update()
    await bot.watch(update, make_context("CS 101 / 10L"))
    store.set_profile(41, BotProfile(3, "SCAI", "Computer Science"))

    async def watches_message():
        await bot.watches(update, make_context())
        return update.effective_message.reply_text.await_args.args[0]

    frozen = await watches_message()
    assert "likely full" in frozen
    assert "Forecast from 16 Jan" in frozen

    path = publish_live_subscription_forecast()
    live = await watches_message()
    assert "likely open" in live
    assert "· This section is now 63% full." in live
    assert "Updated 16 Jan 16:30" in live

    path.write_text("{")
    assert await watches_message() == frozen
    assert "Could not read live forecast for Spring 2024" in caplog.text

    path.unlink()
    assert await watches_message() == frozen

    caplog.clear()
    path.mkdir()
    assert await watches_message() == frozen
    assert "Could not read live forecast for Spring 2024" in caplog.text


@pytest.mark.asyncio
async def test_private_command_journey(interaction):
    bot, store = interaction
    update = make_update()

    await bot.start(update, make_context())
    await bot.watch(update, make_context("CS", "101"))
    store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101"))
    await bot.watches(update, make_context())
    await bot.help(update, make_context())

    sent = [
        call.args[0] for call in update.effective_message.reply_text.await_args_list
    ]
    assert any("Spring 2024" in text for text in sent)
    assert not any(text == "Select a course:" for text in sent)
    assert any("My watches" in text for text in sent)
    assert any("/watch" in text for text in sent)


@pytest.mark.asyncio
async def test_start_text_adds_watch_and_invalid_text_reprompts(interaction):
    bot, store = interaction
    context = make_context()

    await bot.start(make_update(), context)

    invalid_update = make_update(text="not a course")
    await bot.watch_text(invalid_update, context)

    invalid_reply = invalid_update.effective_message.reply_text.await_args.args[0]
    assert "No exact match found" in invalid_reply
    assert "Send a course code" in invalid_reply
    assert "<code>CSCI 115</code>" in invalid_reply
    assert (
        invalid_update.effective_message.reply_text.await_args.kwargs["parse_mode"]
        == ParseMode.HTML
    )

    valid_update = make_update(text="CS 101")
    await bot.watch_text(valid_update, context)

    assert store.list_subscriptions(41) == [SubscriptionTarget("Spring 2024", "CS 101")]
    assert (
        "Watching <code>CS 101</code>"
        in valid_update.effective_message.reply_text.await_args.args[0]
    )


@pytest.mark.asyncio
async def test_deep_link_confirms_then_callback_subscribes(interaction):
    bot, store = interaction
    target = SubscriptionTarget("Spring 2024", "CS 101", "10L")
    payload = encode_target(target)
    start_update = make_update()

    await bot.start(start_update, make_context(encode_watch_payload(target)))

    reply = start_update.effective_message.reply_text.await_args
    assert "Watch <code>CS 101 / 10L</code>?" in reply.args[0]
    assert "10L  25/30  open" in reply.args[0]
    assert "Updated 2024-01-15 10:30:00" in reply.args[0]
    assert "View on the website" in reply.args[0]
    assert (
        reply.kwargs["reply_markup"]
        .inline_keyboard[0][0]
        .callback_data.startswith("sub:")
    )

    callback_update = make_update(callback_data=f"sub:{payload}")
    await bot.callback(callback_update, make_context())

    callback_update.callback_query.answer.assert_awaited_once_with()
    assert store.list_subscriptions(41) == [target]
    callback_update.callback_query.edit_message_text.assert_awaited_once()


@pytest.mark.asyncio
async def test_single_watch_removal_requires_confirmation(interaction):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store.subscribe(41, target)
    payload = encode_target(target)

    prompt_update = make_update(callback_data=f"rm:{payload}")
    await bot.callback(prompt_update, make_context())

    assert store.list_subscriptions(41) == [target]
    prompt = prompt_update.callback_query.edit_message_text.await_args
    assert "Stop watching <code>CS 101</code>?" in prompt.args[0]
    assert (
        prompt.kwargs["reply_markup"].inline_keyboard[0][0].callback_data
        == f"unsub:{payload}"
    )

    confirm_update = make_update(callback_data=f"unsub:{payload}")
    await bot.callback(confirm_update, make_context())

    assert store.list_subscriptions(41) == []


@pytest.mark.asyncio
async def test_watches_group_semester_and_open_details_safely(interaction):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101", "10L"))
    store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101", "11L"))
    update = make_update()

    await bot.watches(update, make_context())

    reply = update.effective_message.reply_text.await_args
    assert reply.args[0].count("Spring 2024") == 1
    keyboard = reply.kwargs["reply_markup"].inline_keyboard
    assert len(keyboard[0]) == 2
    assert keyboard[0][0].text == "CS 101 / 10L"
    assert keyboard[0][0].callback_data.startswith("detail:")
    assert keyboard[-2][0].text == "Add a watch"
    assert keyboard[-1][0].text == "Data and settings"

    detail_update = make_update(callback_data=keyboard[0][0].callback_data)
    await bot.callback(detail_update, make_context())
    detail = detail_update.callback_query.edit_message_text.await_args
    assert "Current scope:" in detail.args[0]
    assert "Updated 2024-01-15 10:30:00" in detail.args[0]
    detail_buttons = [
        button.text
        for row in detail.kwargs["reply_markup"].inline_keyboard
        for button in row
    ]
    assert detail_buttons == ["Stop watching", "Back to my watches"]


@pytest.mark.asyncio
async def test_exact_watch_command_adds_course_or_section_immediately(interaction):
    bot, store = interaction
    course_update = make_update()

    await bot.watch(course_update, make_context("CS", "101"))

    assert store.list_subscriptions(41) == [SubscriptionTarget("Spring 2024", "CS 101")]
    assert (
        "Watching <code>CS 101</code>"
        in course_update.effective_message.reply_text.await_args.args[0]
    )
    assert (
        f'href="{COURSE_SHARE_URL}"'
        in course_update.effective_message.reply_text.await_args.args[0]
    )
    assert (
        course_update.effective_message.reply_text.await_args.kwargs[
            "link_preview_options"
        ].prefer_large_media
        is True
    )
    assert (
        course_update.effective_message.reply_text.await_args.kwargs[
            "link_preview_options"
        ].show_above_text
        is True
    )

    section_update = make_update()
    await bot.watch(section_update, make_context("CS", "101", "/", "10L"))

    assert store.list_subscriptions(41) == [SubscriptionTarget("Spring 2024", "CS 101")]
    assert (
        "whole-course watch already includes <code>CS 101 / 10L</code>"
        in section_update.effective_message.reply_text.await_args.args[0]
    )
    assert (
        "link_preview_options"
        not in section_update.effective_message.reply_text.await_args.kwargs
    )

    store.clear_subscriptions(41)
    section_update = make_update()
    await bot.watch(section_update, make_context("CS", "101", "/", "10L"))

    assert store.list_subscriptions(41) == [
        SubscriptionTarget("Spring 2024", "CS 101", "10L")
    ]
    assert (
        f'href="{COURSE_SHARE_URL}"'
        in section_update.effective_message.reply_text.await_args.args[0]
    )
    assert (
        section_update.effective_message.reply_text.await_args.kwargs[
            "link_preview_options"
        ].prefer_large_media
        is True
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("url", [COURSE_SHARE_URL, None])
async def test_watch_details_link_to_the_published_course_only_when_it_exists(
    interaction, url
):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store.subscribe(41, target)
    provider = Mock(side_effect=[url])
    bot._course_share_url = provider
    update = make_update(callback_data=f"detail:{encode_target(target)}")

    await bot.callback(update, make_context())

    text = update.callback_query.edit_message_text.await_args.args[0]
    assert (f'href="{url}"' in text) if url else ("href=" not in text)
    provider.assert_called_once_with("Spring 2024", "CS 101")


@pytest.mark.asyncio
async def test_website_import_requires_receipt_confirmation(interaction):
    bot, store = interaction
    context = make_context()
    import_update = make_update(text=encode_watch_import("Spring 2024", ["CS 101"]))

    await bot.import_watches(import_update, context)

    assert store.list_subscriptions(41) == []
    receipt = import_update.effective_message.reply_text.await_args.args[0]
    assert "Review import" in receipt
    assert "Nothing is added until you confirm" in receipt

    confirm_update = make_update(callback_data="import:confirm")
    await bot.callback(confirm_update, context)

    assert store.list_subscriptions(41) == [SubscriptionTarget("Spring 2024", "CS 101")]


@pytest.mark.asyncio
async def test_import_adds_sections_and_names_unknown_codes(multi_interaction):
    bot, store = multi_interaction
    context = make_context()
    text = encode_watch_import(
        "Spring 2024", ["CS 101", "MATH 202 / 1L", "NOPE 1", "CS 101 / 10L"]
    )
    update = make_update(text=text)

    await bot.import_watches(update, context)

    receipt = update.effective_message.reply_text.await_args
    assert "<code>CS 101</code>" in receipt.args[0]
    assert "<code>CS 101 / 10L</code>" not in receipt.args[0]
    assert "<code>MATH 202 / 1L</code>" in receipt.args[0]
    assert "Not found:\n• <code>NOPE 1</code>" in receipt.args[0]
    assert receipt.kwargs["reply_markup"] is not None

    await bot.callback(make_update(callback_data="import:confirm"), context)

    assert store.list_subscriptions(41) == [
        SubscriptionTarget("Spring 2024", "CS 101"),
        SubscriptionTarget("Spring 2024", "MATH 202", "1L"),
    ]


@pytest.mark.asyncio
async def test_import_without_a_match_has_no_confirm_button(multi_interaction):
    bot, store = multi_interaction
    update = make_update(text=encode_watch_import("Spring 2024", ["NOPE 1"]))

    await bot.import_watches(update, make_context())

    reply = update.effective_message.reply_text.await_args
    assert "Nothing to import" in reply.args[0]
    assert "reply_markup" not in reply.kwargs
    assert store.list_subscriptions(41) == []


@pytest.mark.asyncio
async def test_exact_watch_list_adds_every_code_or_none(multi_interaction):
    bot, store = multi_interaction
    update = make_update(text="CS 101, MATH 202 / 1L")

    await bot.watch_text(update, make_context())

    assert store.list_subscriptions(41) == [
        SubscriptionTarget("Spring 2024", "CS 101"),
        SubscriptionTarget("Spring 2024", "MATH 202", "1L"),
    ]
    assert "Added 2 watches" in update.effective_message.reply_text.await_args.args[0]

    typo = make_update(text="CS 101, NOPE 1")
    await bot.watch_text(typo, make_context())

    assert len(store.list_subscriptions(41)) == 2
    assert "NOPE 1" in typo.effective_message.reply_text.await_args.args[0]


@pytest.mark.asyncio
async def test_prompts_offer_the_app_only_when_it_is_enabled(
    tmp_path, current_snapshot, make_subscription_forecasts
):
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    store = SubscriptionStore(tmp_path / "subscriptions.db")
    forecasts = make_subscription_forecasts(provide_catalog)
    off = SubscriptionInteractions(store, forecasts)
    on = SubscriptionInteractions(store, forecasts, app_url="https://site.example.test")

    for bot, expected in ((off, False), (on, True)):
        update = make_update(callback_data="watch")
        await bot.callback(update, make_context())
        reply = update.callback_query.edit_message_text.await_args
        web_apps = [
            button.web_app.url
            for row in reply.kwargs["reply_markup"].inline_keyboard
            for button in row
            if button.web_app
        ]
        assert web_apps == (["https://site.example.test"] if expected else [])


@pytest.mark.asyncio
async def test_channel_course_link_confirms_before_watching(interaction):
    bot, store = interaction
    target = SubscriptionTarget("Spring 2024", "CS 101")
    update = make_update()

    await bot.start(update, make_context("watch_sp24_CS101"))

    reply = update.effective_message.reply_text.await_args
    assert "Watch <code>CS 101</code>?" in reply.args[0]
    assert store.list_subscriptions(41) == []  # nothing is added before Confirm
    confirm = reply.kwargs["reply_markup"].inline_keyboard[0][0]
    assert confirm.text == "Confirm"
    assert confirm.callback_data == f"sub:{encode_target(target)}"

    callback_update = make_update(callback_data=confirm.callback_data)
    await bot.callback(callback_update, make_context())

    assert store.list_subscriptions(41) == [target]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        "watch_fa26_CS101",  # another semester
        "watch_sp24_CS999",  # unknown course
        "watch_sp24_CS101_99Z",  # unknown section
        "garbage",
        "watch_sp24_cs101",  # payloads are upper-case only
        "watch_sp24_" + "A" * 60,  # over Telegram's 64-character limit
    ],
)
async def test_bad_or_stale_start_links_never_add_a_watch(interaction, payload):
    bot, store = interaction
    update = make_update()

    await bot.start(update, make_context(payload))

    assert store.list_subscriptions(41) == []
    reply = update.effective_message.reply_text.await_args
    assert "/watch" in reply.args[0]
    assert "Confirm" not in str(reply.kwargs.get("reply_markup"))


@pytest.mark.asyncio
async def test_ambiguous_start_link_is_refused(multi_interaction, current_snapshot):
    bot, store = multi_interaction
    # "CS 101" and "CS101" compact to the same deep-link code.
    current_snapshot.courses["CS101"] = current_snapshot.courses["CS 101"]
    update = make_update()

    await bot.start(update, make_context("watch_sp24_CS101"))

    assert store.list_subscriptions(41) == []
    assert (
        "not in the latest snapshot"
        in update.effective_message.reply_text.await_args.args[0]
    )


@pytest.mark.asyncio
async def test_a_second_tap_on_the_same_button_is_not_an_error(interaction):
    bot, _ = interaction
    update = make_update(callback_data="subs:0")
    update.callback_query.edit_message_text.side_effect = BadRequest(
        "Message is not modified: specified new message content is the same"
    )
    await bot.callback(update, make_context())
    update.callback_query.edit_message_text.assert_awaited_once()

    update.callback_query.edit_message_text.side_effect = BadRequest("Chat not found")
    with pytest.raises(BadRequest, match="Chat not found"):
        await bot.callback(update, make_context())


@pytest.mark.asyncio
async def test_rich_rehearsal_ignores_other_users_and_group_chats(interaction):
    interactions, _ = interaction
    interactions.test_user_id = 41
    bot = Mock()
    bot.do_api_request = AsyncMock()
    context = SimpleNamespace(args=["rich"], bot=bot)
    for update in (make_update(user_id=42), make_update(private=False)):
        await interactions.developer_diagnostics(update, context)
        update.effective_message.reply_text.assert_not_awaited()
    bot.do_api_request.assert_not_awaited()


@pytest.mark.asyncio
async def test_rich_rehearsal_rejects_reporting_channel_alias(interaction):
    interactions, _ = interaction
    interactions.test_user_id = 41
    interactions._reporting_channel = "@reporting"
    bot = Mock()
    bot.get_chat = AsyncMock(return_value=SimpleNamespace(id=-100123))
    bot.do_api_request = AsyncMock()
    update = make_update()
    context = SimpleNamespace(args=["rich", "-100123"], bot=bot)

    await interactions.developer_diagnostics(update, context)

    bot.get_chat.assert_awaited_once_with("@reporting")
    bot.do_api_request.assert_not_awaited()
    assert update.effective_message.reply_text.await_args.args[0].startswith(
        "Could not verify the test channel."
    )
