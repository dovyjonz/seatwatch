"""Rich bot messages: course facts, My watches and personal digests."""

import ast
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest
from telegram.error import RetryAfter

from seatwatch.data.snapshot_comparator import SnapshotComparator
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.reporting.telegram_rich import SUPPORTED_TAGS, rich_size
from seatwatch.subscriptions.dispatcher import SubscriptionDispatcher
from seatwatch.subscriptions.formatting import (
    BotLinks,
    professor_name,
    render_course_facts,
    render_personal_digest,
    render_watches,
)
from seatwatch.subscriptions.models import SubscriptionTarget
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

LINKS = BotLinks("https://seatwatch.example")
TERM = "Spring 2027"


def section(code, enrolled, capacity, instructor=None, kind="L"):
    fill = enrolled / capacity if capacity else 0
    return Section(code, kind, enrolled, capacity, fill, instructor)


def course(code, *sections, title="Programming"):
    return Course(code, code.split()[0], {s.section_id: s for s in sections}, 0, title)


def snapshot(*courses, timestamp="2027-01-15 10:30:00"):
    return EnrollmentSnapshot(
        timestamp, TERM, 0, {item.course_code: item for item in courses}
    )


def assert_within_telegram_limits(html):
    size = rich_size(html)
    assert size.blocks <= 500
    assert size.chars <= 32_768
    assert size.depth <= 16
    assert size.tags <= SUPPORTED_TAGS


def digest(previous, current, targets):
    comparison = SnapshotComparator().compare_snapshots(current, previous)
    messages = render_personal_digest(comparison, current, previous, targets, LINKS)
    for message in messages:
        assert_within_telegram_limits(message.html)
    return messages


@pytest.mark.parametrize(
    ("instructor", "name"),
    [
        ("Aziza Bakytzhanova", "Bakytzhanova"),
        ("Anjan Ghosh, Aziza Bakytzhanova", "Ghosh +1"),
        ("Ghosh, Anjan", "Ghosh"),
        ("TBA", None),
        ("  ", None),
        (None, None),
    ],
)
def test_professor_names_are_short(instructor, name):
    assert professor_name(instructor) == name


def test_course_facts_name_professors_and_say_full_and_no_seats():
    item = course(
        "CSCI 151",
        section("1L", 60, 60, "Anjan Ghosh"),
        section("2L", 10, 30, "TBA"),
        section("3L", 0, 0, "Aziza Bakytzhanova"),
    )

    message = render_course_facts(
        TERM, item, "2027-01-15 10:30:00", watching=False, links=LINKS
    )

    assert "<h4>CSCI 151 Programming</h4>" in message.html
    assert "<td>1L, Ghosh</td>" in message.html
    assert '<td align="right">60 of 60</td><td align="right">Full</td>' in message.html
    assert "<td>2L, Professor not assigned</td>" in message.html
    assert '<td align="right">20</td>' in message.html
    assert '<td>3L, Bakytzhanova</td><td align="right">0 of 0</td>' in message.html
    assert '<td align="right">No seats</td>' in message.html
    assert_within_telegram_limits(message.html)
    assert message.markup is not None
    open_course = message.markup.inline_keyboard[0][1]
    assert open_course.url == "https://seatwatch.example/courses/spring-2027/csci-151/"


def test_sixty_watches_half_whole_courses_fit_in_one_message():
    courses = [
        course(
            f"CSCI {100 + index}",
            section("1L", 30, 30, "Anjan Ghosh"),
            section("1R", 20, 30, kind="R"),
        )
        for index in range(30)
    ]
    targets = [SubscriptionTarget(TERM, item.course_code) for item in courses] + [
        SubscriptionTarget(TERM, item.course_code, "1R") for item in courses
    ]

    message = render_watches(targets, snapshot(*courses), LINKS)

    assert message.html.count("<tg-button") == 60
    assert "Showing" not in message.html
    assert (
        "</tg-button><br>Lecture</td>" in message.html
    )  # the lecture limits the course
    assert '<td align="right">Full</td>' in message.html
    assert_within_telegram_limits(message.html)


def test_my_watches_stops_at_the_size_limit_and_says_so():
    courses = [
        course(f"CSCI {1000 + index}", section("1L", 1, 9)) for index in range(450)
    ]
    targets = [SubscriptionTarget(TERM, item.course_code) for item in courses]

    message = render_watches(targets, snapshot(*courses), LINKS)

    assert_within_telegram_limits(message.html)
    shown = message.html.count("<tg-button")
    assert f"Showing {shown} of 450 watches." in message.html


def test_one_filled_section_names_it_in_the_heading():
    previous = snapshot(course("CSCI 151", section("1L", 58, 60, "Anjan Ghosh")))
    current = snapshot(course("CSCI 151", section("1L", 60, 60, "Anjan Ghosh")))

    [message] = digest(previous, current, [SubscriptionTarget(TERM, "CSCI 151")])

    assert message.html.startswith("<h4>CSCI 151 1L is full</h4>")
    assert "<td>1L, Ghosh</td>" in message.html
    assert '<td>+2</td><td align="right">Full</td>' in message.html
    assert "Spring 2027. Seats as of <tg-time" in message.html
    assert message.markup is not None
    labels = [button.text for button in message.markup.inline_keyboard[0]]
    assert labels == ["My watches", "Open course"]


def test_several_changes_are_counted_and_ordered_by_importance():
    previous = snapshot(
        course("AAA 101", section("1L", 5, 30)),
        course("BBB 101", section("1L", 29, 30), section("2L", 29, 30)),
        course("CCC 101", section("1L", 30, 30)),
    )
    current = snapshot(
        course("AAA 101", section("1L", 6, 30)),
        course("BBB 101", section("1L", 30, 30), section("2L", 30, 30)),
        course("CCC 101", section("1L", 29, 30)),
    )
    targets = [SubscriptionTarget(TERM, code) for code in current.courses]

    [message] = digest(previous, current, targets)

    assert message.html.startswith("<h4>1 section open again, 2 filled</h4>")
    order = [message.html.index(code) for code in ("CCC 101", "BBB 101", "AAA 101")]
    assert order == sorted(order)
    assert message.markup is not None
    assert len(message.markup.inline_keyboard[0]) == 1  # no Open course


def test_professor_changes_show_only_next_to_another_change():
    previous = snapshot(
        course("CSCI 151", section("1L", 5, 30, "Anjan Ghosh"), section("2L", 5, 30))
    )
    professor_only = snapshot(
        course(
            "CSCI 151", section("1L", 5, 30, "Aziza Bakytzhanova"), section("2L", 5, 30)
        )
    )
    with_seats = snapshot(
        course(
            "CSCI 151",
            section("1L", 5, 30, "Aziza Bakytzhanova"),
            section("2L", 30, 30),
        )
    )
    for targets in (
        [SubscriptionTarget(TERM, "CSCI 151")],
        [SubscriptionTarget(TERM, "CSCI 151", code) for code in ("1L", "2L")],
    ):
        assert digest(previous, professor_only, targets) == []
        [message] = digest(previous, with_seats, targets)
        assert "<td>Now Bakytzhanova</td>" in message.html


@pytest.mark.parametrize(
    ("before", "after", "heading", "register", "silent"),
    [
        ((5, 30), (12, 30), None, False, False),  # seats taken, plenty left
        ((5, 30), (5, 20), None, False, False),  # a cut that leaves plenty of seats
        ((28, 30), (29, 30), None, False, False),  # already almost full
        ((32, 30), (31, 30), None, False, False),  # still full
        ((0, 4), (1, 4), None, False, False),  # three left, but nearly empty
        ((20, 30), (27, 30), "C 1 1L is almost full", True, False),
        ((20, 30), (20, 22), "C 1 1L is almost full", True, False),
        ((30, 30), (29, 30), "C 1 1L is open again", True, False),
        ((30, 30), (30, 35), "C 1 1L is open again", True, False),
        ((0, 0), (0, 30), "Seats opened in C 1 1L", True, False),
        ((5, 30), (30, 30), "C 1 1L is full", False, True),
        ((5, 30), (5, 0), "C 1 1L has no seats now", False, False),
    ],
)
def test_only_changes_a_reader_may_act_on_send_a_digest(
    before, after, heading, register, silent
):
    messages = digest(
        snapshot(course("C 1", section("1L", *before))),
        snapshot(course("C 1", section("1L", *after))),
        [SubscriptionTarget(TERM, "C 1")],
    )

    if heading is None:
        assert messages == []
        return
    [message] = messages
    assert message.html.startswith(f"<h4>{heading}</h4>")
    assert message.silent is silent
    buttons = [button.text for row in message.markup.inline_keyboard for button in row]
    assert ("Register" in buttons) is register


def test_routine_changes_come_along_folded():
    previous = snapshot(*(course(f"C {i}", section("1L", 1, 30)) for i in range(3)))
    current = snapshot(
        course("C 0", section("1L", 30, 30)),
        *(course(f"C {i}", section("1L", 2, 30)) for i in (1, 2)),
    )
    targets = [SubscriptionTarget(TERM, code) for code in current.courses]

    [message] = digest(previous, current, targets)

    assert message.html.startswith("<h4>C 0 1L is full</h4>")
    assert "<details><summary>Seat changes in 2 more courses</summary>" in message.html


def test_large_digests_split_between_courses_and_huge_courses_fail():
    def many(enrolled):
        return snapshot(
            *(
                course(f"C {i}", *(section(f"{n}L", enrolled, 30) for n in range(40)))
                for i in range(30)
            )
        )

    targets = [SubscriptionTarget(TERM, f"C {i}") for i in range(30)]
    messages = digest(many(1), many(30), targets)
    assert len(messages) > 1
    assert all(message.markup is None for message in messages[:-1])
    assert messages[-1].markup is not None
    assert "(2 of" in messages[1].html

    huge = [section(f"{n}L", 1, 30) for n in range(600)]
    bigger = [section(f"{n}L", 30, 30) for n in range(600)]
    with pytest.raises(ValueError, match="don't fit"):
        digest(
            snapshot(course("C 1", *huge)),
            snapshot(course("C 1", *bigger)),
            [SubscriptionTarget(TERM, "C 1")],
        )


@pytest.mark.asyncio
async def test_a_half_sent_digest_resumes_at_the_next_message(tmp_path):
    def many(enrolled):
        return snapshot(
            *(
                course(f"C {i}", *(section(f"{n}L", enrolled, 30) for n in range(40)))
                for i in range(30)
            )
        )

    store = SubscriptionStore(
        tmp_path / "subscriptions.db",
        clock=lambda: datetime(2026, 8, 24, 12, tzinfo=UTC),
    )
    store.touch_user(telegram_user_id=41, private_chat_id=91)
    store.subscribe(41, SubscriptionTarget(TERM, "C 1"))
    for i in range(30):
        store.subscribe(41, SubscriptionTarget(TERM, f"C {i}"))
    batch = store.stage_batch(TERM, 10, 11)
    store.mark_channel_succeeded(batch.batch_id)
    store.activate_batch(batch.batch_id)
    reader = MagicMock()
    reader.get_snapshot_data.side_effect = lambda id_: many(30 if id_ == 11 else 1)
    messenger = AsyncMock()
    messenger.do_api_request.side_effect = [None, RetryAfter(1)]
    dispatcher = SubscriptionDispatcher(
        store, reader, messenger, links=LINKS, per_chat_interval=0, global_interval=0
    )

    await dispatcher.dispatch_one()

    delivery = store.list_deliveries(batch.batch_id)[0]
    assert (delivery.status, delivery.next_chunk_index) == ("retry", 1)
    first = messenger.do_api_request.await_args_list[0].args[1]["rich_message"]["html"]
    messenger.do_api_request.reset_mock(side_effect=True)
    store.retry_delivery(delivery.delivery_id, delay_seconds=0, category="rate_limit")

    await dispatcher.dispatch_one()

    resent = messenger.do_api_request.await_args_list[0].args[1]["rich_message"]["html"]
    assert resent != first
    assert store.list_deliveries(batch.batch_id)[0].status == "sent"


BANNED = ("snapshot", "catalog", "payload", "(es)")
OPERATOR_ONLY = {"rich_test", "_simulate_change_preview"}


def _user_strings(path):
    tree = ast.parse(path.read_text())
    skipped = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef | ast.FunctionDef):
            if node.name in OPERATOR_ONLY:
                skipped.update(id(child) for child in ast.walk(node))
            docstring = ast.get_docstring(node, clean=False)
            if docstring and isinstance(node.body[0], ast.Expr):
                skipped.add(id(node.body[0].value))
        if isinstance(node, ast.Call) and getattr(node.func, "attr", "") in {
            "info",
            "warning",
        }:
            skipped.update(id(child) for child in ast.walk(node))
    return [
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and id(node) not in skipped
    ]


@pytest.mark.parametrize(
    "name", ["interactions.py", "formatting.py", "miniapp.py", "operator.py"]
)
def test_user_facing_strings_avoid_system_words(name):
    path = Path(__file__).parents[2] / "src/seatwatch/subscriptions" / name
    for text in _user_strings(path):
        if " " not in text:  # identifiers, keys and callback data
            continue
        assert not any(word in text.lower() for word in BANNED), text
