"""Representative private-chat command and callback flows."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from telegram.constants import ChatType
from telegram.error import BadRequest

from seatwatch.models import Course, Section
from seatwatch.subscriptions.catalog import SubscriptionCatalog
from seatwatch.subscriptions.forecasts import WatchForecast
from seatwatch.subscriptions.formatting import render_watch_forecast
from seatwatch.subscriptions.interactions import SubscriptionInteractions
from seatwatch.subscriptions.models import (
    AlertSection,
    BotProfile,
    SubscriptionTarget,
)
from seatwatch.subscriptions.payloads import (
    encode_target,
    encode_watch_payload,
)
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

SITE = "https://seatwatch.example"


@pytest.fixture
def interaction(tmp_path, current_snapshot, make_subscription_forecasts):
    store = SubscriptionStore(tmp_path / "subscriptions.db")
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    return (
        SubscriptionInteractions(
            store, make_subscription_forecasts(provide_catalog), site_url=SITE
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
            store, make_subscription_forecasts(provide_catalog), site_url=SITE
        ),
        store,
    )


def make_update(*, text="", callback_data=None, private=True, user_id=41, chat_id=91):
    message = SimpleNamespace(text=text, reply_text=AsyncMock(), message_id=7)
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
    bot = AsyncMock()
    bot.do_api_request.return_value = SimpleNamespace(message_id=700)
    return SimpleNamespace(args=list(args), user_data={}, bot=bot)


def rich(context, index=-1):
    """Method, HTML and buttons of a rich send or edit."""
    method, params = context.bot.do_api_request.await_args_list[index].args
    return method, params["rich_message"]["html"], params["reply_markup"]


def buttons(markup):
    return [button for row in markup.inline_keyboard for button in row]


def button(markup, label):
    return next(item for item in buttons(markup) if item.text == label)


def profile_button(reply, label):
    found = buttons(reply.kwargs["reply_markup"])
    assert all(len(item.callback_data.encode()) <= 64 for item in found)
    return next(item.callback_data for item in found if item.text == label)


async def press(bot, data, context=None, **kwargs):
    update = make_update(callback_data=data, **kwargs)
    context = context or make_context()
    await bot.callback(update, context)
    update.callback_query.answer.assert_awaited_once()
    return update, context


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
        update, _ = await press(bot, profile_button(previous, label), context)
        return update.callback_query.edit_message_text.await_args

    reply = await tap(reply, "Y3")
    reply = await tap(reply, "SCAI")
    reply = await tap(reply, "Next")
    reply = await tap(reply, "Undeclared")
    assert "Verdicts appear when a forecast is published" in reply.args[0]
    assert "Y3, SCAI, Undeclared" in reply.args[0]
    assert store.get_profile(41) == BotProfile(3, "SCAI", "Undeclared")

    reply = await tap(reply, "Change")
    reply = await tap(reply, "Y3")
    reply = await tap(reply, "SCAI")
    reply = await tap(reply, "Computer Science")
    assert store.get_profile(41) == BotProfile(3, "SCAI", "Computer Science")

    publish_subscription_forecast()
    section = SubscriptionTarget("Spring 2024", "CS 101", "10L")
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, section)
    _, detail = await press(bot, f"d:{encode_target(section)}")
    _, html, _ = rich(detail)
    assert "Your slot: P2 Y3, <tg-time unix=" in html
    assert "23 Jan 11:00</tg-time>. Likely full.</li>" in html
    assert (
        "In Spring 2023, at least half of the sections taught by Rybakova were "
        "full by P1 Y2.</li><li>10L has 40 seats. Similar sections averaged "
        "50 last Spring."
    ) in html
    assert html.count("Forecast from 16 Jan") == 1

    confirmation = await tap(reply, "Clear")
    assert store.get_profile(41) is not None
    clear = button(confirmation.kwargs["reply_markup"], "Clear profile")
    assert clear.api_kwargs == {"style": "danger"}
    await tap(confirmation, "Clear profile")
    assert store.get_profile(41) is None
    _, detail = await press(bot, f"d:{encode_target(section)}")
    assert "Set /profile to see your slot." in rich(detail)[1]
    # Telegram links the command only if it may look for one.
    params = detail.bot.do_api_request.await_args.args[1]
    assert params["rich_message"]["skip_entity_detection"] is False


@pytest.mark.asyncio
async def test_watch_screen_uses_live_forecast_and_falls_back(
    interaction,
    publish_subscription_forecast,
    publish_live_subscription_forecast,
    caplog,
):
    bot, store = interaction
    publish_subscription_forecast()
    target = SubscriptionTarget("Spring 2024", "CS 101", "10L")
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, target)
    store.set_profile(41, BotProfile(3, "SCAI", "Computer Science"))

    async def watch_screen():
        _, context = await press(bot, f"d:{encode_target(target)}")
        return rich(context)[1]

    frozen = await watch_screen()
    assert "Likely full" in frozen
    assert "Forecast from 16 Jan" in frozen

    path = publish_live_subscription_forecast()
    live = await watch_screen()
    assert "Likely open" in live
    assert "At the last forecast update, 10L was 63% full" in live
    assert "Updated 16 Jan 16:30" in live

    path.write_text("{")
    assert await watch_screen() == frozen
    assert "Could not read live forecast for Spring 2024" in caplog.text

    path.unlink()
    assert await watch_screen() == frozen


@pytest.mark.parametrize("state", ["full now", "open now"])
def test_a_watch_shows_its_live_state_as_a_sentence(state):
    forecast = WatchForecast("", "P1 Y3", None, None, state)

    html = render_watch_forecast(forecast, has_profile=True, has_program=True)

    assert html == f"<p>{state.capitalize()}</p>"


@pytest.mark.asyncio
async def test_start_without_a_link_offers_find_courses_and_my_watches(interaction):
    bot, _ = interaction
    update = make_update()

    await bot.start(update, make_context())

    reply = update.effective_message.reply_text.await_args
    assert (
        reply.args[0]
        == "Get a message when seats open or run out in courses you watch."
    )
    labels = [item.text for item in buttons(reply.kwargs["reply_markup"])]
    assert labels == ["Find courses", "My watches"]


@pytest.mark.asyncio
async def test_typed_codes_add_a_watch_or_say_what_was_not_found(interaction):
    bot, store = interaction

    missing = make_update(text="CSCI 999")
    await bot.watch_text(missing, make_context())
    reply = missing.effective_message.reply_text.await_args
    assert reply.args[0] == (
        "CSCI 999 isn't in Spring 2024. Check the code or find the course in the app."
    )
    assert [item.text for item in buttons(reply.kwargs["reply_markup"])] == [
        "Find courses"
    ]

    valid = make_update(text="CS 101")
    context = make_context()
    await bot.watch_text(valid, context)
    assert store.list_subscriptions(41) == [SubscriptionTarget("Spring 2024", "CS 101")]
    _, html, markup = rich(context)
    assert "<p>You now watch this course.</p><table" in html
    open_course = button(markup, "Open course")
    assert open_course.url == f"{SITE}/courses/spring-2024/cs-101/"

    section = make_update()
    context = make_context("CS", "101", "/", "10L")
    await bot.watch(section, context)
    assert "You already watch all of CS 101, including 10L." in rich(context)[1]

    store.clear_subscriptions(41)
    section = make_update()
    context = make_context("CS", "101", "/", "10L")
    await bot.watch(section, context)
    assert store.list_subscriptions(41) == [
        SubscriptionTarget("Spring 2024", "CS 101", "10L")
    ]
    assert "<p>You now watch 10L.</p>" in rich(context)[1]


@pytest.mark.asyncio
async def test_watch_without_a_code_prompts(interaction):
    bot, _ = interaction
    update = make_update()

    await bot.watch(update, make_context())

    reply = update.effective_message.reply_text.await_args
    assert reply.args[0] == "Send a course code, such as CSCI 151 or CSCI 151 / 1L."
    assert button(reply.kwargs["reply_markup"], "Find courses").url == SITE


@pytest.mark.asyncio
async def test_link_shows_course_facts_and_watching_needs_a_tap(interaction):
    bot, store = interaction
    target = SubscriptionTarget("Spring 2024", "CS 101", "10L")
    update = make_update()
    context = make_context(encode_watch_payload(target))

    await bot.start(update, context)

    method, html, markup = rich(context)
    assert method == "sendRichMessage"
    assert "<h4>CS 101" in html
    assert "<td>10L, Professor not assigned</td>" in html
    assert '<td align="right">25 of 30</td><td align="right">5</td>' in html
    assert '<tg-time unix="' in html
    assert 'format="r"' in html
    assert store.list_subscriptions(41) == []
    watch = button(markup, "Watch")
    assert watch.callback_data == f"w:{encode_target(target)}"
    assert watch.api_kwargs == {"style": "primary"}

    tapped, tapped_context = await press(bot, watch.callback_data)

    tapped.callback_query.answer.assert_awaited_once_with("Watching CS 101 / 10L")
    assert store.list_subscriptions(41) == [target]
    method, _, markup = rich(tapped_context)
    assert method == "editMessageText"
    assert button(markup, "Stop watching").callback_data == f"u:{encode_target(target)}"


@pytest.mark.asyncio
async def test_stop_watching_takes_one_tap_and_offers_watch_again(interaction):
    bot, store = interaction
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, target)

    update, context = await press(bot, f"u:{encode_target(target)}")

    assert store.list_subscriptions(41) == []
    update.callback_query.answer.assert_awaited_once_with("Stopped watching CS 101")
    method, html, markup = rich(context)
    assert method == "editMessageText"
    assert "<p>You stopped watching this course.</p><table" in html
    again = button(markup, "Watch")
    assert again.callback_data == f"w:{encode_target(target)}"


@pytest.mark.asyncio
async def test_my_watches_is_one_table_and_rows_open_the_watch(interaction):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101", "10L"))
    store.subscribe(41, SubscriptionTarget("Spring 2024", "MATH 999"))
    update = make_update()
    context = make_context()

    await bot.watches(update, context)

    _, html, markup = rich(context)
    detail = f"d:{encode_target(SubscriptionTarget('Spring 2024', 'CS 101', '10L'))}"
    assert (
        f'<tg-button type="callback_data" style="link" data="{detail}">'
        "CS 101 / 10L</tg-button>"
    ) in html
    assert '<td align="right">Not listed</td>' in html
    assert [item.text for item in buttons(markup)] == [
        "Find courses",
        "Data and settings",
    ]

    opened, opened_context = await press(bot, detail)
    _, html, markup = rich(opened_context)
    assert "<td>10L, Professor not assigned</td>" in html
    assert [item.text for item in buttons(markup)] == [
        "Stop watching",
        "Open course",
        "My watches",
    ]


@pytest.mark.asyncio
async def test_old_buttons_show_my_watches_with_a_notice(interaction):
    bot, _ = interaction
    for data in ("subs:0", "rm:abc", "d:not-a-target", "nonsense"):
        update, context = await press(bot, data)
        update.callback_query.answer.assert_awaited_once_with("That button expired.")
        assert "<h4>My watches</h4>" in rich(context)[1]


@pytest.mark.asyncio
async def test_every_press_is_answered_once_even_when_the_action_fails(interaction):
    bot, store = interaction
    store.add_watch = Mock(side_effect=RuntimeError("disk full"))
    target = SubscriptionTarget("Spring 2024", "CS 101")
    update = make_update(callback_data=f"w:{encode_target(target)}")

    with pytest.raises(RuntimeError):
        await bot.callback(update, make_context())

    update.callback_query.answer.assert_awaited_once_with()


@pytest.mark.asyncio
async def test_a_press_telegram_already_dropped_is_not_an_error(interaction):
    bot, _ = interaction
    update = make_update(callback_data="watches")
    update.callback_query.answer.side_effect = BadRequest(
        "Query is too old and response timeout expired or query id is invalid"
    )

    await bot.callback(update, make_context())

    update.callback_query.answer.assert_awaited_once()


@pytest.mark.asyncio
async def test_clear_and_delete_ask_first_with_a_red_button(interaction):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101"))

    update, _ = await press(bot, "clear")
    confirm = button(
        update.callback_query.edit_message_text.await_args.kwargs["reply_markup"],
        "Clear all watches",
    )
    assert confirm.api_kwargs == {"style": "danger"}
    update, _ = await press(bot, confirm.callback_data)
    assert update.callback_query.edit_message_text.await_args.args[0] == (
        "Cleared 1 watch."
    )
    assert store.list_subscriptions(41) == []

    update, _ = await press(bot, "delete")
    confirm = button(
        update.callback_query.edit_message_text.await_args.kwargs["reply_markup"],
        "Delete my data",
    )
    assert confirm.api_kwargs == {"style": "danger"}
    update, _ = await press(bot, confirm.callback_data)
    assert update.callback_query.edit_message_text.await_args.args[0] == (
        "Your data was deleted."
    )


@pytest.mark.asyncio
async def test_exact_watch_list_adds_every_code_or_none(multi_interaction):
    bot, store = multi_interaction
    update = make_update(text="CS 101, MATH 202 / 1L")

    context = make_context()
    await bot.watch_text(update, context)

    assert store.list_subscriptions(41) == [
        SubscriptionTarget("Spring 2024", "CS 101"),
        SubscriptionTarget("Spring 2024", "MATH 202", "1L"),
    ]
    assert rich(context)[1] == (
        "<h4>Added 2 watches</h4><ul><li>CS 101</li><li>MATH 202 / 1L</li></ul>"
    )

    typo = make_update(text="CS 101, NOPE 1")
    await bot.watch_text(typo, make_context())

    assert len(store.list_subscriptions(41)) == 2
    assert "NOPE 1" in typo.effective_message.reply_text.await_args.args[0]


@pytest.mark.asyncio
async def test_find_courses_opens_the_app_only_when_it_is_enabled(
    tmp_path, current_snapshot, make_subscription_forecasts
):
    catalog = SubscriptionCatalog(current_snapshot)

    async def provide_catalog(_semester):
        return catalog

    store = SubscriptionStore(tmp_path / "subscriptions.db")
    forecasts = make_subscription_forecasts(provide_catalog)
    off = SubscriptionInteractions(store, forecasts, site_url=SITE)
    on = SubscriptionInteractions(
        store, forecasts, site_url=SITE, app_url="https://site.example.test"
    )

    for bot, expected in ((off, None), (on, "https://site.example.test")):
        update = make_update()
        await bot.watch(update, make_context())
        find = button(
            update.effective_message.reply_text.await_args.kwargs["reply_markup"],
            "Find courses",
        )
        assert (find.web_app.url if find.web_app else None) == expected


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
    context = make_context(payload)

    await bot.start(update, context)

    assert store.list_subscriptions(41) == []
    context.bot.do_api_request.assert_not_awaited()
    reply = update.effective_message.reply_text.await_args.args[0]
    assert reply.startswith(("That link doesn't work.", "That course isn't in"))


@pytest.mark.asyncio
async def test_ambiguous_start_link_is_refused(multi_interaction, current_snapshot):
    bot, store = multi_interaction
    # "CS 101" and "CS101" compact to the same deep-link code.
    current_snapshot.courses["CS101"] = current_snapshot.courses["CS 101"]
    update = make_update()

    await bot.start(update, make_context("watch_sp24_CS101"))

    assert store.list_subscriptions(41) == []
    assert (
        "That course isn't in Spring 2024"
        in update.effective_message.reply_text.await_args.args[0]
    )


@pytest.mark.asyncio
async def test_a_second_tap_on_the_same_button_is_not_an_error(interaction):
    bot, store = interaction
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store.touch_user(telegram_user_id=41, private_chat_id=41)
    store.add_watch(41, target)
    update = make_update(callback_data=f"u:{encode_target(target)}")
    context = make_context()
    context.bot.do_api_request.side_effect = BadRequest(
        "Message is not modified: specified new message content is the same"
    )
    await bot.callback(update, context)
    context.bot.do_api_request.assert_awaited_once()

    store.add_watch(41, target)
    update = make_update(callback_data=f"u:{encode_target(target)}")
    context.bot.do_api_request.side_effect = BadRequest("Chat not found")
    with pytest.raises(BadRequest, match="Chat not found"):
        await bot.callback(update, context)
    update.callback_query.answer.assert_awaited_once_with()


@pytest.mark.asyncio
async def test_every_callback_fits_in_64_bytes(interaction, current_snapshot):
    bot, store = interaction
    course = "ABCDEFGH 1234"
    section = "1234567"
    current_snapshot.courses[course] = Course(
        course, "ABC", {section: Section(section, "L", 1, 2, 0.5)}, 0.5
    )
    target = SubscriptionTarget("Spring 2024", course, section)
    assert len(encode_target(target)) == 58
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, target)
    context = make_context()
    await bot.watches(make_update(), context)
    _, html, _ = rich(context)
    data = html.split('data="')[1].split('"')[0]
    assert len(data.encode()) <= 64
    for action in ("d", "w", "u"):
        update, context = await press(bot, f"{action}:{encode_target(target)}")
        markups = [
            call.args[1]["reply_markup"]
            for call in context.bot.do_api_request.await_args_list
        ]
        if update.callback_query.edit_message_text.await_args:
            markups.append(
                update.callback_query.edit_message_text.await_args.kwargs[
                    "reply_markup"
                ]
            )
        for markup in markups:
            for item in buttons(markup):
                if item.callback_data:
                    assert len(item.callback_data.encode()) <= 64


@pytest.mark.asyncio
async def test_rich_rehearsal_rejects_reporting_channel_alias(interaction):
    interactions, _ = interaction
    interactions.test_user_id = 41
    interactions._reporting_channel = "@reporting"
    bot = Mock()
    bot.get_chat = AsyncMock(return_value=SimpleNamespace(id=-100123))
    bot.do_api_request = AsyncMock()
    update = make_update()

    await interactions.rich_test(update.effective_message, bot, ["-100123"])

    bot.get_chat.assert_awaited_once_with("@reporting")
    bot.do_api_request.assert_not_awaited()
    assert update.effective_message.reply_text.await_args.args[0].startswith(
        "Could not verify the test channel."
    )


@pytest.mark.asyncio
async def test_registered_button_asks_first_then_stops_the_whole_course(
    multi_interaction,
):
    bot, store = multi_interaction
    course = SubscriptionTarget("Spring 2024", "CS 101")
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    for section in ("10L", "11L"):
        store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101", section))
    other = SubscriptionTarget("Spring 2024", "MATH 202")
    store.subscribe(41, other)

    _, context = await press(bot, f"r:{encode_target(course)}")
    # Asked in a new message, so the alert keeps its seats and buttons.
    method, html, choices = rich(context)
    assert method == "sendRichMessage"
    assert "Stop watching CS 101?" in html
    assert len(store.list_subscriptions(41)) == 3

    _, context = await press(bot, button(choices, "Keep watching").callback_data)
    method, html, _ = rich(context)
    assert method == "editMessageText"
    assert "You still watch 10L and 11L." in html
    assert len(store.list_subscriptions(41)) == 3

    _, context = await press(bot, button(choices, "Stop watching").callback_data)
    assert "You stopped watching this course." in rich(context)[1]
    assert store.list_subscriptions(41) == [other]


@pytest.mark.asyncio
async def test_watches_command_pins_one_list_whose_buttons_open_below(interaction):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    target = SubscriptionTarget("Spring 2024", "CS 101")
    store.subscribe(41, target)
    context = make_context()

    await bot.watches(make_update(), context)
    context.bot.pin_chat_message.assert_awaited_once()
    assert store.live_list_id(41) == 700

    # Asked for again, the new message takes the old one's place.
    context.bot.do_api_request.return_value = SimpleNamespace(message_id=701)
    await bot.watches(make_update(), context)
    context.bot.delete_message.assert_awaited_once_with(91, 700)
    assert store.live_list_id(41) == 701
    assert context.bot.pin_chat_message.await_count == 2
    method, html, _ = rich(context)
    assert method == "sendRichMessage"
    assert "Updates here when your seats change" in html

    # Too old to delete, a list is unpinned and stops saying that it updates.
    context.bot.delete_message.side_effect = BadRequest("Message can't be deleted")
    context.bot.do_api_request.return_value = SimpleNamespace(message_id=700)
    await bot.watches(make_update(), context)
    context.bot.unpin_chat_message.assert_awaited_once_with(91, 701)
    method, html, _ = rich(context, -2)
    assert method == "editMessageText"
    assert "Updates here" not in html
    assert store.live_list_id(41) == 700
    context.bot.unpin_chat_message.reset_mock()

    # A refresh of the replaced list changes nothing.
    store.record_live_list(41, 701, "old", was=701)
    assert store.live_list_id(41) == 700

    update = make_update(callback_data=f"d:{encode_target(target)}")
    update.callback_query.message.message_id = 700
    await bot.callback(update, context)
    assert rich(context)[0] == "sendRichMessage"

    await press(bot, "delete:yes", context)
    context.bot.unpin_chat_message.assert_awaited_once_with(91, 700)


@pytest.mark.asyncio
async def test_an_alert_that_shows_something_else_is_not_rewritten(interaction):
    bot, store = interaction
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, SubscriptionTarget("Spring 2024", "CS 101"))
    offer = AlertSection("CS 101", "10L", "2024-01-15 10:30:00", True)
    store.record_alert(41, "Spring 2024", 7, (offer,))

    await press(bot, f"r:{encode_target(SubscriptionTarget('Spring 2024', 'CS 101'))}")
    # My watches under the alert pins a list below it.
    _, context = await press(bot, "pin")
    assert rich(context)[0] == "sendRichMessage"
    context.bot.pin_chat_message.assert_awaited_once()
    assert store.recent_alerts(41, "Spring 2024")
    await press(bot, "watches")
    assert not store.recent_alerts(41, "Spring 2024")
