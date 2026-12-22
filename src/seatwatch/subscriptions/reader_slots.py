"""When one reader can register for a course, from their profile.

Priorities are cumulative: a student listed in one round may register in every later
one too. A slot stays open until about an hour before the next round begins, and the
last round stays open for good.
"""

import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from ..config import Settings, get_timezone
from ..forecast.live import registration_slots
from ..forecast.read import priority_directory
from ..priorities.download import load_latest
from ..priorities.rules import (
    RoundResult,
    combined_course_rules,
    course_aliases,
    course_round,
    resolve_course_code,
)
from ..website.config import semester_to_slug
from .formatting import tg_time
from .models import BotProfile

logger = logging.getLogger(__name__)

ROUND_BREAK = timedelta(hours=1)
COURSES_SHOWN = 5

SlotNote = Callable[[list[str]], str]


@dataclass(frozen=True)
class ReaderSlots:
    """``slots`` maps slot names to registrar wall times, in time order."""

    profile: BotProfile
    rules: Mapping[str, Any]
    slots: Mapping[str, datetime]
    now: datetime

    def _round(self, code: str) -> RoundResult | None:
        """The first round for a course; None when the profile or list can't tell."""
        profile = self.profile
        rule_code = resolve_course_code(code, course_aliases(self.rules.keys()))
        if not (profile.school and profile.major) or rule_code is None:
            return None
        return course_round(
            combined_course_rules(self.rules, rule_code),
            {
                "year": profile.year,
                "school": profile.school,
                "major": profile.major,
                "undeclared": profile.undeclared,
            },
        )

    def of_year(self, first_round: int = 1) -> dict[str, datetime]:
        """The reader's opening in each round, from one round on.

        A group is one year ("Y3") or a year and above ("Y3+"); no group is everyone.
        """
        openings: dict[str, tuple[str, datetime]] = {}
        for slot, opens in self.slots.items():
            number, _, group = slot.partition(" ")
            first = int(group.strip("Y+") or 1)
            matches = (
                self.profile.year >= first
                if group.endswith("+") or not group
                else self.profile.year == first
            )
            if matches and int(number[1:]) >= first_round:
                openings.setdefault(number, (slot, opens))
        return dict(openings.values())

    def next_openings(self, code: str) -> list[str]:
        """The reader's next opening, or any of their year when the round is unknown."""
        result = self._round(code)
        if result is None:
            return list(self.of_year())
        if result["round"] is None:
            return []
        openings = self.of_year(result["round"])
        return [slot for slot, opens in openings.items() if opens > self.now][:1]

    def text(self, code: str) -> str | None:
        """The slot open now, otherwise the next one, as HTML; None if unknown."""
        result = self._round(code)
        if result is None:
            return None
        if result["round"] is None:
            permission = result["status"] == "permission"
            return "permission only" if permission else "not open to you"
        for slot, opens in self.of_year(result["round"]).items():
            if opens > self.now:
                return f"{slot}, {tg_time(opens)}"
            later = [at for s, at in self.slots.items() if int(s[1]) > int(slot[1])]
            if not later or self.now < min(later) - ROUND_BREAK:
                return f"{slot}, open now"
        return None

    def note(self, codes: list[str]) -> str:
        """The reader's slot for the courses in a message, as a paragraph or ""."""
        groups: dict[str, list[str]] = {}
        for code in codes:
            if (text := self.text(code)) is not None:
                groups.setdefault(text, []).append(code)
        if not groups:
            return ""
        if len(groups) == 1 and len(next(iter(groups.values()))) == len(codes):
            return f"<p>Your slot: {next(iter(groups))}</p>"
        lines = []
        for text, courses in groups.items():
            names = ", ".join(courses[:COURSES_SHOWN])
            if len(courses) > COURSES_SHOWN:
                names += f" and {len(courses) - COURSES_SHOWN} more"
            lines.append(f"Your slot for {names}: {text}")
        return f"<p>{'<br>'.join(lines)}</p>"

    def concerns_date(self, name: str) -> bool:
        """Whether a slot affects the reader.

        Their own openings do, and so does the start of a round, because the round
        before it closes then.
        """
        start = next((slot for slot in self.slots if slot[1] == name[1]), None)
        return name == start or name in self.of_year()


def semester_slot_note(
    settings: Settings, semester: str, profile: BotProfile | None, now: datetime
) -> SlotNote | None:
    """The note for one reader's digest. ``now`` is aware.

    The digest matters more than the note, so any failure only leaves the note out.
    """
    if profile is None or not (profile.school and profile.major):
        return None

    def note(codes: list[str]) -> str:
        try:
            root = Path(settings.directories.data_storage)
            document = load_latest(priority_directory(root, semester_to_slug(semester)))
            if document is None:
                return ""
            slots = registration_slots(semester, settings)
            local = now.astimezone(get_timezone(settings)).replace(tzinfo=None)
            return ReaderSlots(profile, document["courses"], slots, local).note(codes)
        except Exception:
            logger.warning("Could not work out a reader's slot", exc_info=True)
            return ""

    return note
