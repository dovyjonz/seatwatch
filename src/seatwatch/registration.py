"""Shared public registration-priority semantics."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, NamedTuple

if TYPE_CHECKING:
    from .config import Settings


ROUND_BREAK = timedelta(hours=1)  # a round closes about this long before the next


class Opening(NamedTuple):
    slot: str
    opens_at: datetime
    is_open: bool


def year_slots(
    slots: Mapping[str, datetime], year: int, first_round: int = 1
) -> dict[str, datetime]:
    """One year's opening in each round, from one round on.

    ``slots`` maps names such as "P1 Y3" to times, in time order. A group is one year
    ("Y3") or a year and above ("Y3+"); a name without a group is for everyone.
    """
    openings: dict[str, tuple[str, datetime]] = {}
    for slot, opens in slots.items():
        number, _, group = slot.partition(" ")
        first = int(group.strip("Y+") or 1)
        if group.endswith("+") or not group:
            matches = year >= first
        else:
            matches = year == first
        if matches and int(number[1:]) >= first_round:
            openings.setdefault(number, (slot, opens))
    return dict(openings.values())


def reader_opening(
    slots: Mapping[str, datetime], year: int, first_round: int, now: datetime
) -> Opening | None:
    """The slot open now for a reader, otherwise their next one.

    Priorities are cumulative: a student listed in one round may register in every
    later one. The last round stays open.
    """
    for slot, opens in year_slots(slots, year, first_round).items():
        if opens > now:
            return Opening(slot, opens, is_open=False)
        later = [at for name, at in slots.items() if int(name[1]) > int(slot[1])]
        if not later or now < min(later) - ROUND_BREAK:
            return Opening(slot, opens, is_open=True)
    return None


def _expand_cohort(label: str) -> str:
    if label == "ALL":
        return "All students"
    if label.startswith("Y") and len(label) > 1:
        return f"Year {label[1:]}"
    return label


def format_priority_compact(priority: object, label: object) -> str:
    """Return the sole compact priority form used on public surfaces."""
    return f"P{priority} · {label}"


def format_priority_full(priority: object, label: object) -> str:
    """Return the sole expanded, accessible priority form."""
    return f"Priority {priority} - {_expand_cohort(str(label))}"


def get_priority_milestones(
    semester: str, *, settings: Settings | None = None
) -> list[dict[str, str]]:
    """Load configured registration gates without presentation metadata."""
    from .config import get_settings, get_timezone

    settings = settings if settings is not None else get_settings()
    timezone = get_timezone(settings)
    semester_config = settings.semesters.get(semester)
    priorities = semester_config.priorities if semester_config else {}
    milestones = []
    for priority in sorted(priorities, key=int):
        for time_text, label in priorities[priority]:
            value = datetime.fromisoformat(time_text)
            if value.tzinfo is None:
                value = value.replace(tzinfo=timezone)
            milestones.append(
                {
                    "time": value.isoformat(),
                    "label": label,
                    "priority": str(priority),
                }
            )
    return milestones


def derive_priority_state(
    milestones: list[dict[str, str]], *, at: str | None
) -> dict[str, Any] | None:
    """Derive the latest visible registration gate and who may register in its round."""
    if not at:
        return None
    now = datetime.fromisoformat(at)

    def milestone_time(item: dict[str, str]) -> datetime:
        value = datetime.fromisoformat(item["time"])
        if value.tzinfo is None and now.tzinfo is not None:
            return value.replace(tzinfo=now.tzinfo)
        if value.tzinfo is not None and now.tzinfo is None:
            return value.replace(tzinfo=None)
        return value

    visible = [
        item
        for item in milestones
        if item.get("label") and not item["label"].startswith("_")
    ]
    ordered = sorted(visible, key=milestone_time)
    priority_gates = [item for item in ordered if item.get("priority")]
    reached = [item for item in priority_gates if milestone_time(item) <= now]
    upcoming = [item for item in priority_gates if milestone_time(item) > now]
    if not reached and not upcoming:
        return None

    current = reached[-1] if reached else None

    def public_gate(item: dict[str, str] | None) -> dict[str, str] | None:
        if item is None:
            return None
        gate = {key: item[key] for key in ("label", "time", "priority") if key in item}
        if item.get("priority"):
            gate["compact"] = format_priority_compact(item["priority"], item["label"])
            gate["full"] = format_priority_full(item["priority"], item["label"])
        return gate

    next_item = next((item for item in ordered if milestone_time(item) > now), None)
    return {
        "compact": (
            format_priority_compact(current["priority"], current["label"])
            if current
            else None
        ),
        "full": (
            format_priority_full(current["priority"], current["label"])
            if current
            else None
        ),
        "current": public_gate(current),
        "eligible": list(
            dict.fromkeys(
                item["label"]
                for item in reached
                if current and item["priority"] == current["priority"]
            )
        ),
        "next": public_gate(next_item),
    }
