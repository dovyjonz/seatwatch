"""Channel posts about the priority list, the forecast and the registration dates."""

import datetime as dt
import json
import re
import sqlite3
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock
from zoneinfo import ZoneInfo

import pytest
from telegram.error import Forbidden, NetworkError

from seatwatch.control.intake import intake
from seatwatch.control.store import ControlStore
from seatwatch.forecast import SLOTS
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.priorities.rules import normalize_rule, split_items
from seatwatch.reporting.priority_moves import MAJOR_CODES
from seatwatch.reporting.telegram_rich import SUPPORTED_TAGS, rich_size
from seatwatch.reporting.update_posts import render_priority_post
from seatwatch.services.channel_updates import _dates_update, announce_updates
from seatwatch.subscriptions.dispatcher import SubscriptionDispatcher
from seatwatch.subscriptions.formatting import BotLinks, too_big
from seatwatch.subscriptions.models import BotProfile, PersonalCopy, SubscriptionTarget
from seatwatch.subscriptions.reader_slots import ReaderSlots
from seatwatch.subscriptions.store import SubscriptionStore

pytestmark = pytest.mark.unit

SEMESTER = "Spring 2027"
TZ = ZoneInfo("Asia/Almaty")
TAG = "[SCHEDULE ANNOUNCEMENT]"
NOW = dt.datetime(2026, 12, 22, 9, 35)


PROGRAMS = {
    "SCAI": ["Computer Science", "Mathematics", "Undeclared"],
    "SOE": ["Geology", "Undeclared"],
    "SSH": ["Economics", "Physics", "Sociology", "Undeclared"],
}


def _listed(*raw: str, **fields) -> dict:
    raw_tiers = [*raw, *[""] * (4 - len(raw))]
    return {
        "title": "Title",
        "prereq": "",
        "coreq": "",
        "antireq": "",
        "permission": False,
        "rawTiers": raw_tiers,
        "tiers": [
            [rule for item in split_items(cell) if (rule := normalize_rule(item))]
            for cell in raw_tiers
        ],
        **fields,
    }


def _priority_html(old: dict, new: dict) -> str:
    post = render_priority_post(
        old, new, programs=PROGRAMS, semester=SEMESTER, found_at=None
    )
    assert post is not None
    return post.html


def test_priority_post_says_who_registers_earlier_and_later():
    html = _priority_html(
        {"GEOL 103": _listed("3 year UG SSH, 4 year UG SSH")},
        {
            "GEOL 103": _listed(
                "4 year UG SSH", "3 year UG SSH", "", "2 year UG SSH", prereq="X"
            )
        },
    )

    assert "Priority list changed for GEOL 103" in html
    # The fourth tier shares round three.
    assert (
        "<ul><li><b>Later, P1 to P2:</b> Y3 SSH</li>"
        "<li><b>Added to P3:</b> Y2 SSH</li><li>Prerequisites added</li></ul>"
    ) in html


@pytest.mark.parametrize(
    ("before", "after", "line"),
    [
        ("", "3 year UG SSH, 2 year UG SSH", "Added to P1:</b> Y2–Y3 SSH<"),
        ("", "SOE, SSH", "Added to P1:</b> All years SoE, SSH<"),
        ("", "SCAI, SOE, SSH", "Added to P1:</b> All years everyone<"),
        ("", "4 year UG SSH Economics", "Added to P1:</b> Y4+ ECON<"),
        ("", "Undeclared SOE", "Added to P1:</b> All years undeclared SoE<"),
        ("3 year UG SSH Sociology", "SSH", "Y4+ SSH; Y3 SSH (except SOC); Y1–Y2 SSH<"),
        ("SSH, SOE", "SOE", "Removed from P1:</b> All years SSH<"),
    ],
)
def test_priority_moves_name_years_and_groups_as_the_site_does(before, after, line):
    # A blank list is open to everyone, so start each with text that names nobody.
    old, new = (_listed(f"Permission, {cell}".rstrip(", ")) for cell in (before, after))
    assert line in _priority_html({"A 1": old}, {"A 1": new})


def test_major_codes_match_the_site():
    script = Path("frontend/src/model/priority.mjs").read_text()
    table = script.partition("const MAJOR_CODES = {")[2].partition("};")[0]
    assert dict(re.findall(r"'([^']+)': '([A-Z]+)'", table)) == MAJOR_CODES


def test_a_new_course_lists_its_rounds():
    html = _priority_html({}, {"A 1": _listed("4 year UG SSH", "SSH")})
    assert "Added to the list</li><li><b>P1:</b> Y4+ SSH" in html
    assert "<b>P2:</b> Y1–Y3 SSH" in html


def test_a_parser_only_difference_is_not_a_change():
    old = _listed("SSH")
    new = {**old, "tiers": [[], [], [], []]}
    assert (
        render_priority_post(
            {"A 1": old},
            {"A 1": new},
            programs=PROGRAMS,
            semester=SEMESTER,
            found_at=None,
        )
        is None
    )


def test_an_oversized_priority_post_leaves_out_the_smallest_changes():
    new = {f"C {n}": _listed("SSH", title="T" * 200) for n in range(400)}
    new["BIG 1"] = _listed("SSH", "SCAI, SOE")

    post = render_priority_post(
        {}, new, programs=PROGRAMS, semester=SEMESTER, found_at=None
    )

    assert post is not None
    assert not too_big(post.html)
    assert post.left_out > 0
    assert post.html.index("BIG 1") < post.html.index("C 0")
    assert rich_size(post.html).tags <= SUPPORTED_TAGS


class Channel:
    """The updates service on a temporary data directory with a fake reporter."""

    def __init__(self, tmp_path, make_settings):
        self.root = tmp_path
        self.make_settings = make_settings
        self.reporter = AsyncMock()
        self.reporter.course_link.return_value = lambda _code: None
        self.y3_opens = "2026-12-22T11:00:00"
        self.dry_run = False
        self.professor = "Doe, Jane"
        self.control = ControlStore(tmp_path / "control.db")
        self.bot = SubscriptionStore(tmp_path / "bot.db")

    def watch(self, user: int, course: str, section: str = "") -> None:
        self.bot.touch_user(telegram_user_id=user, private_chat_id=user)
        self.bot.subscribe(user, SubscriptionTarget(SEMESTER, course, section))

    def email(self, subject: str, body: str = "Dear Students, read this.") -> None:
        intake(
            self.control,
            message_id=str(self.control.last_announcement_id() + 1),
            subject=subject,
            body=body,
            received_at=NOW.replace(tzinfo=TZ),
            now=NOW.replace(tzinfo=TZ),
            tz=TZ,
        )

    def private(self) -> dict[int, str]:
        """Queued private messages by user; takes them off the queue."""
        found = {}
        while update := self.bot.due_update():
            found[update.telegram_user_id] = update.html
            self.bot.finish_update(update.update_id)
        return found

    def write(self, name: str, value: dict) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value))

    def priorities(self, courses: dict) -> None:
        self.write(
            "priorities/spring-2027/latest.json",
            {
                "courses": courses,
                "programs": PROGRAMS,
                "fetchedAt": "2026-12-22T09:30:00+05:00",
            },
        )

    def forecast(self, built: str = "2026-12-21T14:00:00+05:00", p: float = 0.3):
        section = {"p": [p] * len(SLOTS), "reasons": []}
        course = {
            "permission": False,
            "changed": False,
            "tiersDigest": "0" * 12,
            "p1": [0] * 4,
            "p2": [0] * 4,
            "sections": {code: section for code in ("1L", "2L", "3L")},
        }
        self.write(
            "forecasts/spring-2027.json",
            {
                "schemaVersion": 1,
                "semester": SEMESTER,
                "builtAt": built,
                "model": "fixture",
                "slots": SLOTS,
                "thresholds": {
                    "1": [0.15, None],
                    "2": [0.2, 0.7],
                    "3": [0.2, 0.7],
                    "fillsBy": 0.5,
                },
                "programs": {},
                "courses": {"CS 101": course},
            },
        )

    def live(self, **chances: float) -> None:
        self.write(
            "forecasts/spring-2027.live.json",
            {
                "schemaVersion": 1,
                "semester": SEMESTER,
                "forecastBuiltAt": "2026-12-21T14:00:00+05:00",
                "asOf": {
                    "slot": "P1 Y4+",
                    "snapshotAt": "2026-12-22T09:31:00+05:00",
                },
                "courses": {
                    "CS 101": {
                        section.removeprefix("s"): {
                            "fill": 0.5,
                            "sibFull": 0,
                            "siblings": 3,
                            "p": {"P1 Y3": p},
                        }
                        for section, p in chances.items()
                    }
                },
            },
        )

    async def run(self) -> list[str]:
        """Announce once; return the HTML of the posts sent."""
        self.reporter.send_post.reset_mock()
        settings = self.make_settings(
            directories={
                "data_storage": str(self.root),
                "telegram_bot_state": str(self.root / "bot.db"),
            },
            notifications={"dry_run": self.dry_run},
            semesters={
                SEMESTER: {
                    "deadlines": [("2027-01-22T17:30:00", "Close")],
                    "priorities": {
                        "1": [
                            ("2026-12-22T09:00:00", "Y4+"),
                            (self.y3_opens, "Y3"),
                            ("2026-12-22T13:00:00", "_Cap+"),
                        ]
                    },
                }
            },
        )
        course = Course(
            "CS 101",
            "CS",
            {
                code: Section(code, "L", enrolled, 10, 0.0, instructor=self.professor)
                for code, enrolled in (("1L", 5), ("2L", 5), ("3L", 10))
            },
        )
        snapshot = EnrollmentSnapshot(
            "2026-12-22 09:31:00", SEMESTER, 0.0, {"CS 101": course}
        )
        await announce_updates(
            settings,
            NOW,
            control=self.control,
            make_reporter=lambda: self.reporter,
            latest_snapshot=lambda _semester: snapshot,
        )
        return [call.args[0].html for call in self.reporter.send_post.await_args_list]


@pytest.fixture
def channel(tmp_path, make_settings):
    return Channel(tmp_path, make_settings)


@pytest.mark.asyncio
async def test_a_changed_list_is_posted_once_after_a_silent_first_run(channel):
    channel.priorities({"A 1": _listed("SSH")})
    assert await channel.run() == []

    channel.priorities({"A 1": _listed("SCAI")})
    (html,) = await channel.run()
    assert (
        "<b>Added to P1:</b> All years SCAI</li><li><b>Removed from P1:</b> All years SSH"
        in html
    )
    assert await channel.run() == []


@pytest.mark.asyncio
async def test_a_failed_post_is_sent_on_the_next_run(channel):
    channel.priorities({"A 1": _listed("SSH")})
    await channel.run()
    channel.priorities({"A 1": _listed("SCAI")})

    channel.reporter.send_post.side_effect = RuntimeError("Telegram is down")
    await channel.run()
    channel.reporter.send_post.side_effect = None

    assert len(await channel.run()) == 1


@pytest.mark.asyncio
async def test_the_first_live_forecast_is_compared_with_the_one_it_updates(channel):
    channel.forecast()
    # 2L moves too little, and 3L is already full.
    channel.live(s1L=0.8, s2L=0.35, s3L=0.99)

    (html,) = await channel.run()

    assert "Forecast updated after P1 Y4+ opened" in html
    assert (
        '<td>1L, Doe</td><td>P1\N{NO-BREAK SPACE}Y3</td><td align="right">30%</td>'
        '<td align="right"><b>80%</b></td>'
    ) in html
    assert "2L" not in html
    assert "3L" not in html
    assert await channel.run() == []


@pytest.mark.asyncio
async def test_a_new_forecast_is_posted_even_without_large_changes(channel):
    channel.forecast()
    assert await channel.run() == []

    channel.forecast(built="2026-12-22T09:20:00+05:00", p=0.32)
    (html,) = await channel.run()

    assert "New registration forecast" in html
    assert "changed by 10 points or more" in html


@pytest.mark.asyncio
async def test_a_moved_slot_is_posted_and_hidden_ones_are_not(channel):
    assert await channel.run() == []

    channel.y3_opens = "2026-12-22T14:00:00"
    (html,) = await channel.run()

    assert "Spring 2027 registration dates changed" in html
    assert "P1\N{NO-BREAK SPACE}Y3" in html
    assert "22 Dec 14:00" in html
    assert "Cap" not in html


@pytest.mark.asyncio
async def test_a_changed_professor_is_posted_once(channel):
    assert await channel.run() == []

    channel.professor = "Doe,  Jane "  # spelling only
    assert await channel.run() == []

    channel.professor = "Smith, Ann"
    (html,) = await channel.run()
    assert "Professors changed in 3 sections" in html
    assert "<td>1L</td><td>Doe</td><td><b>Smith</b></td>" in html
    assert await channel.run() == []

    channel.professor = ""
    (html,) = await channel.run()
    assert "<td>Smith</td><td><b>Not assigned</b></td>" in html


@pytest.mark.asyncio
async def test_a_dry_run_posts_and_records_nothing(channel):
    channel.dry_run = True
    channel.forecast()
    channel.live(s1L=0.8)

    assert await channel.run() == []
    assert not (channel.root / "announced").exists()


CAP_BODY = "Dear Students,\nSoM UG CS 101 Introduction to Things 1L 40\n"


@pytest.mark.asyncio
async def test_an_email_about_a_coming_change_is_a_warning(channel):
    await channel.run()
    channel.watch(1, "CS 101", "1L")
    channel.watch(2, "CS 101", "2L")
    channel.email(
        f"{TAG} CAPACITY RAISE - EFFECTIVE FROM 16.00, DECEMBER 22, 2026", CAP_BODY
    )

    (html,) = await channel.run()

    assert "Capacity change from 16:00, Tue 22 Dec" in html
    assert (
        '<td>1L, Doe</td><td align="right">10</td><td align="right"><b>40</b></td>'
        in html
    )
    assert channel.private().keys() == {1}
    assert await channel.run() == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "subject",
    [
        # In force already: the seat posts show it.
        f"{TAG} CAPACITY RAISE - EFFECTIVE IMMEDIATELY",
        f"{TAG} CAPACITY RAISE - EFFECTIVE FROM 9.00, DECEMBER 22, 2026",
        # Possibly personal.
        f"Re: {TAG} CAPACITY RAISE - EFFECTIVE FROM 16.00, DECEMBER 22, 2026",
        "Your request to postpone the exam",
        "Your registration dates exception",
        f"[External] Re: {TAG} REGISTRATION POSTPONED",
    ],
)
async def test_other_emails_are_not_posted(channel, subject):
    await channel.run()
    channel.email(subject, CAP_BODY + "We may postpone it.")

    assert await channel.run() == []


@pytest.mark.asyncio
async def test_a_postponement_reaches_every_watcher(channel):
    await channel.run()
    channel.watch(1, "OTHER 1")
    channel.email(
        f"{TAG} REGISTRATION POSTPONED FOR 1 HOUR",
        "Dear Students, registration will begin at 14:00.",
    )

    (html,) = await channel.run()

    assert "<h4>Registration postponed</h4>" in html
    assert "<p>registration will begin at 14:00.</p>" in html
    assert channel.private().keys() == {1}


@pytest.mark.asyncio
async def test_watchers_get_only_what_they_watch(channel):
    channel.forecast()
    channel.priorities({"CS 101": _listed("SSH"), "A 1": _listed("SSH")})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.watch(2, "CS 101", "2L")
    channel.watch(3, "B 1")

    channel.priorities({"CS 101": _listed("SCAI"), "A 1": _listed("SCAI")})
    await channel.run()
    private = channel.private()
    assert private.keys() == {1, 2}
    assert "Priority list changed for CS 101<" in private[1]

    channel.live(s1L=0.8)
    await channel.run()
    # 2L did not move, so its watcher hears nothing.
    assert channel.private().keys() == {1}

    channel.professor = "Smith, Ann"
    await channel.run()
    private = channel.private()
    assert "Professors changed in 3 sections" in private[1]
    assert "Professor changed in CS 101 2L" in private[2]


@pytest.mark.asyncio
async def test_a_private_update_is_retried_and_stops_when_the_bot_is_blocked(tmp_path):
    clock = [dt.datetime(2026, 12, 22, tzinfo=dt.UTC)]
    store = SubscriptionStore(tmp_path / "bot.db", clock=lambda: clock[0])
    store.touch_user(telegram_user_id=1, private_chat_id=1)
    watch = SubscriptionTarget(SEMESTER, "CS 101")
    store.subscribe(1, watch)
    store.stage_updates("a", [PersonalCopy(1, (watch,), "<h4>News</h4>", True)])
    assert store.due_update() is None  # the channel post is not out yet
    store.release_updates("a")
    bot = MagicMock(do_api_request=AsyncMock(side_effect=NetworkError("down")))
    dispatcher = SubscriptionDispatcher(
        store, None, bot, links=BotLinks(), sleep=AsyncMock()
    )

    assert await dispatcher.dispatch_update()
    assert not await dispatcher.dispatch_update()  # waits before the retry

    clock[0] += dt.timedelta(minutes=1)
    bot.do_api_request.side_effect = Forbidden("blocked")
    assert await dispatcher.dispatch_update()

    clock[0] += dt.timedelta(days=1)
    assert not await dispatcher.dispatch_update()
    user = store.get_user(1)
    assert user is not None
    assert not user.active


@pytest.mark.asyncio
async def test_a_tagged_email_to_one_student_is_not_posted(channel):
    await channel.run()
    channel.email("[IMPORTANT] Your appeal", "Dear Jane, we decided.")

    assert await channel.run() == []


@pytest.mark.asyncio
async def test_a_row_without_a_clear_section_still_names_its_course(channel):
    await channel.run()
    channel.watch(1, "CS 101", "1L")
    channel.watch(2, "CS 101", "2L")
    channel.watch(3, "CS 101")
    channel.email(
        f"{TAG} NEW COURSES/SECTIONS - EFFECTIVE FROM 16.00, DECEMBER 22, 2026",
        "Dear Students,\n"
        "SEDS UG CS 101 Programming 2 Online Online Jane Doe\n"
        "SEDS UG CS 900 Robots Online Online Jane Doe\n",
    )

    (html,) = await channel.run()

    assert "Section 2, see the registrar's email" in html
    assert "CS 900" in html
    assert "Section not clear, see the registrar's email" in html
    assert channel.private().keys() == {2, 3}


@pytest.mark.asyncio
async def test_an_unclear_seat_count_points_to_the_email(channel):
    await channel.run()
    channel.email(
        f"{TAG} CAPACITY RAISE - EFFECTIVE FROM 16.00, DECEMBER 22, 2026",
        CAP_BODY.replace("40", "increase 13"),
    )

    (html,) = await channel.run()

    assert '<td align="right">see email</td>' in html


@pytest.mark.asyncio
async def test_a_seat_count_already_in_the_registrar_file_is_not_news(channel):
    await channel.run()
    channel.email(
        f"{TAG} CAPACITY RAISE - EFFECTIVE FROM 16.00, DECEMBER 22, 2026",
        CAP_BODY.replace("40", "10"),
    )

    assert await channel.run() == []


@pytest.mark.asyncio
async def test_a_failed_private_release_does_not_repeat_the_channel_post(
    channel, monkeypatch
):
    channel.priorities({"CS 101": _listed("SSH")})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.priorities({"CS 101": _listed("SCAI")})

    with monkeypatch.context() as patch:
        real = SubscriptionStore.release_updates

        def locked(self, announcement):
            if self.watchers(SEMESTER) and channel.reporter.send_post.await_count:
                raise sqlite3.OperationalError("database is locked")
            real(self, announcement)

        patch.setattr(SubscriptionStore, "release_updates", locked)
        assert len(await channel.run()) == 1
    assert channel.private() == {}

    assert await channel.run() == []
    assert channel.private().keys() == {1}


@pytest.mark.asyncio
async def test_a_failed_channel_post_leaves_one_private_copy(channel):
    channel.priorities({"CS 101": _listed("SSH")})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.priorities({"CS 101": _listed("SCAI")})

    channel.reporter.send_post.side_effect = RuntimeError("down")
    await channel.run()
    assert channel.private() == {}
    channel.reporter.send_post.side_effect = None
    await channel.run()

    assert channel.bot.due_update() is not None
    assert channel.private().keys() == {1}
    assert channel.private() == {}


@pytest.mark.asyncio
async def test_a_stopped_watch_drops_its_waiting_copy(channel):
    channel.priorities({"CS 101": _listed("SSH")})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.priorities({"CS 101": _listed("SCAI")})
    await channel.run()

    channel.bot.clear_subscriptions(1)

    assert channel.bot.due_update() is None


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["SCHEDULE CHANGES", "CLASSROOM CHANGES"])
async def test_class_times_and_rooms_are_posted_even_when_already_in_force(
    channel, kind
):
    await channel.run()
    channel.watch(1, "CS 101")
    channel.email(f"{TAG} {kind} - EFFECTIVE IMMEDIATELY", CAP_BODY)

    (html,) = await channel.run()

    assert "CS 101" in html
    assert channel.private().keys() == {1}


@pytest.mark.asyncio
async def test_a_forecast_copy_covers_only_the_readers_own_slot(channel):
    channel.forecast()
    channel.priorities(
        {"CS 101": _listed("3 year UG SCAI Computer Science", "2 year UG SSH")}
    )
    await channel.run()
    profiles = {
        1: BotProfile(3, "SCAI", "Computer Science"),  # P1 Y3, which moved
        2: BotProfile(2, "SSH", "History"),  # P2 Y2
        3: BotProfile(1, "SSH", "History"),  # not on the list
        4: BotProfile(3),  # no program: any Y3 slot
        5: BotProfile(2),
        6: None,  # any slot
    }
    for user, profile in profiles.items():
        channel.watch(user, "CS 101")
        if profile:
            channel.bot.set_profile(user, profile)

    channel.live(s1L=0.8)
    await channel.run()

    private = channel.private()
    assert private.keys() == {1, 4, 6}
    assert "/profile" not in private[1]
    assert "Set your program in /profile to get only your slot." in private[4]
    assert "Set /profile to get only your slot." in private[6]


SLOTS_AT = {
    "P1 Y4+": dt.datetime(2026, 12, 22, 9),
    "P1 Y3": dt.datetime(2026, 12, 22, 11),
    "P2 Y3": dt.datetime(2026, 12, 23, 11),
    "P2 Y4+": dt.datetime(2026, 12, 23, 9),
    "P3": dt.datetime(2026, 12, 24, 9),
}
Y3 = BotProfile(3, "SCAI", "Computer Science")


@pytest.mark.parametrize(
    ("day", "hour", "following", "text"),
    [
        (22, 10, "P1 Y3", "P1 Y3, <tg-time"),
        (22, 12, "P2 Y3", "P1 Y3, open now"),
        (23, 7, "P2 Y3", "P1 Y3, open now"),
        (23, 8, "P2 Y3", "P2 Y3, <tg-time"),  # the hour before the next round
        (23, 12, "P3", "P2 Y3, open now"),
        (24, 9, None, "P3, open now"),
        (30, 9, None, "P3, open now"),  # open for good
    ],
)
def test_a_readers_slot_moves_on_with_the_rounds(day, hour, following, text):
    now = dt.datetime(2026, 12, day, hour)
    rules = {"CS 101": _listed("3 year UG SCAI Computer Science")}
    slots = dict(sorted(SLOTS_AT.items(), key=lambda item: item[1]))

    reader = ReaderSlots(Y3, rules, slots, now)
    assert reader.next_openings("CS 101") == ([following] if following else [])
    worded = reader.text("CS 101")
    assert worded is not None
    assert worded.startswith(text)


@pytest.mark.asyncio
async def test_a_priority_copy_starts_with_the_readers_slot(channel):
    mine = "3 year UG SCAI Computer Science"
    channel.priorities({"CS 101": _listed("", mine), "A 1": _listed(mine)})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.watch(2, "A 1")
    channel.watch(3, "A 1")
    for user in (1, 2):
        channel.bot.set_profile(user, Y3)

    channel.priorities({"CS 101": _listed(mine), "A 1": _listed(f"{mine}, SSH")})
    await channel.run()

    updates = {}
    while update := channel.bot.due_update():
        updates[update.telegram_user_id] = update
        channel.bot.finish_update(update.update_id)
    # The test term has no P2 slot, so the reader had no opening before.
    assert "Your slot: P1 Y3, <tg-time" in updates[1].html
    assert not updates[1].silent
    assert "Your slot is still P1 Y3, <tg-time" in updates[2].html
    assert updates[2].silent
    assert "Your slot" not in updates[3].html


def test_the_slot_note_groups_courses_by_slot():
    mine = "3 year UG SCAI Computer Science"
    rules = {"A 1": _listed(mine), "B 1": _listed("", mine), "C 1": _listed("SSH")}
    slots = dict(sorted(SLOTS_AT.items(), key=lambda item: item[1]))
    reader = ReaderSlots(Y3, rules, slots, dt.datetime(2026, 12, 22, 12))

    assert reader.note(["A 1"]) == "<p>Your slot: P1 Y3, open now</p>"
    note = reader.note(["A 1", "B 1", "C 1", "NEW 1"])
    assert "Your slot for A 1: P1 Y3, open now<br>Your slot for B 1: P2 Y3, " in note
    assert "Your slot for C 1: not open to you" in note
    assert "NEW 1" not in note
    assert reader.note(["NEW 1"]) == ""


def test_dates_that_concern_a_reader():
    slots = {"P1 Y4+": NOW, "P1 Y3": NOW, "P1 Y2": NOW, "P2 Y4+": NOW, "P2 Y2": NOW}
    reader = ReaderSlots(Y3, {}, slots, NOW)

    # P1 closes when P2 begins, so its first slot matters to everyone.
    concerned = [name for name in slots if reader.concerns_date(name)]
    assert concerned == ["P1 Y4+", "P1 Y3", "P2 Y4+"]


def test_slots_shared_by_several_years():
    at = {
        "P1 Y3": dt.datetime(2026, 5, 12, 11),
        "P2 Y3+": dt.datetime(2026, 5, 13, 10),
        "P2 Y1+": dt.datetime(2026, 5, 13, 11),
        "P3": dt.datetime(2026, 5, 14, 10),
        "P4": dt.datetime(2026, 5, 15, 9),
    }
    rules = {"CS 101": _listed("3 year UG SCAI Computer Science")}

    def text(day: int, hour: int, minute: int = 0) -> str | None:
        now = dt.datetime(2026, 5, day, hour, minute)
        return ReaderSlots(Y3, rules, at, now).text("CS 101")

    assert text(12, 14) == "P1 Y3, open now"
    assert (text(13, 9, 30) or "").startswith("P2 Y3+, ")
    assert text(13, 10, 30) == "P2 Y3+, open now"  # not the later Y1+ opening
    assert (text(15, 8, 30) or "").startswith("P4, ")
    assert text(16, 9) == "P4, open now"
    second_year = ReaderSlots(BotProfile(2, None, None), {}, at, NOW)
    assert list(second_year.of_year()) == ["P2 Y1+", "P3", "P4"]


def test_a_moved_round_start_concerns_every_year(make_settings):
    """The old first slot of round 2 matters too: round 1 used to close before it."""

    def update(old: dict | None, y4_opens: str):
        priorities = {
            "2": [
                (f"2026-12-23T{y4_opens}:00", "Y4+"),
                ("2026-12-23T11:00:00", "Y3"),
                ("2026-12-23T13:00:00", "Y2"),
            ]
        }
        settings = make_settings(semesters={SEMESTER: {"priorities": priorities}})
        config = settings.semesters[SEMESTER]
        found = _dates_update(SEMESTER, config, old, settings, NOW)
        assert found is not None
        return found

    moved = update(update(None, "09:00").state, "12:00")
    assert moved.personal is not None
    post = moved.personal([], BotProfile(2, "SSH", "History"))
    assert post is not None
    assert "Y4+" in post.html


@pytest.mark.asyncio
async def test_a_professor_copy_says_when_the_reader_can_register(channel):
    channel.priorities({"CS 101": _listed("3 year UG SCAI Computer Science")})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.bot.set_profile(1, Y3)

    channel.professor = "Smith, Ann"
    (html,) = await channel.run()

    assert "Your slot" not in html
    assert "<p>Your slot: P1 Y3, <tg-time" in channel.private()[1]
    log = channel.root / "announced" / "spring-2027" / "posts.jsonl"
    (entry,) = map(json.loads, log.read_text().splitlines())
    assert (entry["topic"], entry["html"]) == ("professors", html)


@pytest.mark.asyncio
async def test_an_unreadable_priority_list_does_not_lose_professor_copies(channel):
    channel.priorities({"CS 101": _listed("3 year UG SCAI Computer Science")})
    await channel.run()
    channel.watch(1, "CS 101")
    channel.bot.set_profile(1, Y3)
    for path in (channel.root / "priorities").rglob("latest.json"):
        path.write_text("{")

    channel.professor = "Smith, Ann"
    await channel.run()

    html = channel.private()[1]
    assert "Smith" in html
    assert "Your slot" not in html
