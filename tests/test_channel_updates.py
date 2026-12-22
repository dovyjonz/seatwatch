"""Channel posts about the priority list, the forecast and the registration dates."""

import datetime as dt
import json
from unittest.mock import AsyncMock

import pytest

from seatwatch.forecast import SLOTS
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.priorities.rules import normalize_rule, split_items
from seatwatch.reporting.telegram_rich import SUPPORTED_TAGS, rich_size
from seatwatch.reporting.update_posts import render_priority_post
from seatwatch.services.channel_updates import announce_updates
from seatwatch.subscriptions.formatting import too_big

pytestmark = pytest.mark.unit

SEMESTER = "Spring 2027"
NOW = dt.datetime(2026, 12, 22, 9, 35)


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
    post = render_priority_post(old, new, semester=SEMESTER, found_at=None)
    assert post is not None
    return post.html


def test_priority_post_names_the_cohorts_added_and_removed_by_round():
    html = _priority_html(
        {"GEOL 103": _listed("3 year UG SSH, 4 year UG SSH")},
        {
            "GEOL 103": _listed(
                "4 year UG SSH", "3 year UG SSH", "SSH", "Undeclared SSH", prereq="X"
            )
        },
    )

    assert "Priority list changed for GEOL 103" in html
    assert "P1 removed: Y3 SSH<br>P2 added: Y3 SSH<br>" in html
    # The fourth tier shares round three.
    assert "P3 added: SSH, undeclared SSH<br>Prerequisites added" in html


def test_years_with_the_same_cohorts_are_listed_together():
    html = _priority_html(
        {"A 1": _listed()}, {"A 1": _listed("3 year UG SSH, 4 year UG SSH")}
    )
    assert "P1 added: Y3, Y4 SSH<" in html


def test_a_parser_only_difference_is_not_a_change():
    old = _listed("SSH")
    new = {**old, "tiers": [[], [], [], []]}
    assert (
        render_priority_post(
            {"A 1": old}, {"A 1": new}, semester=SEMESTER, found_at=None
        )
        is None
    )


def test_an_oversized_priority_post_leaves_out_the_smallest_changes():
    new = {f"C {n}": _listed("SSH", title="T" * 200) for n in range(400)}
    new["BIG 1"] = _listed("SSH", "SCAI, SOE")

    post = render_priority_post({}, new, semester=SEMESTER, found_at=None)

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

    def write(self, name: str, value: dict) -> None:
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value))

    def priorities(self, courses: dict) -> None:
        self.write(
            "priorities/spring-2027/latest.json",
            {"courses": courses, "fetchedAt": "2026-12-22T09:30:00+05:00"},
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
            directories={"data_storage": str(self.root)},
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
    assert "P1 added: SCAI<br>P1 removed: SSH" in html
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
        '<td>1L, Doe</td><td>P1 Y3</td><td align="right">30%</td>'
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
    assert "P1 Y3" in html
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
