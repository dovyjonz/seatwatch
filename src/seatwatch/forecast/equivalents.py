"""Handbook and owner-established history keys for renamed courses."""

from __future__ import annotations

from seatwatch.website.config import semester_sort_key

# Course, earliest target, historical lower bound (inclusive), upper bound
# (exclusive), predecessor. None as a predecessor excludes that history.
EQUIVALENTS = (
    ("WCS 210/ASC 200", "Spring 2027", None, "Fall 2026", "WCS 150"),
    ("WCS 210/ASC 200", "Spring 2027", "Fall 2026", "Spring 2027", None),
    ("WCS 150/ASC 100", None, None, "Fall 2026", None),
    ("ASC 300", None, None, "Fall 2026", "WCS 300"),
    ("ASC 301", None, None, "Fall 2026", "WCS 301"),
    ("ASC 201", None, None, "Fall 2026", "WCS 200"),
    ("ASC 202", None, None, "Fall 2026", "WCS 240"),
)

_TYPES = dict.fromkeys(("PLB", "CHLB", "CLB"), "B")


def section_type(code: str) -> str:
    upper = code.upper()
    return _TYPES.get(upper, upper)


def history_codes(
    course: str, target: str, past: str
) -> tuple[tuple[str, ...], str | None]:
    """Return codes in lookup order and any explicit predecessor for the reason."""
    target_key = semester_sort_key(target)
    past_key = semester_sort_key(past)
    for code, earliest, start, end, predecessor in EQUIVALENTS:
        if code != course:
            continue
        if earliest is not None and target_key < semester_sort_key(earliest):
            continue
        if start is not None and past_key < semester_sort_key(start):
            continue
        if end is not None and past_key >= semester_sort_key(end):
            continue
        return ((predecessor,), predecessor) if predecessor is not None else ((), None)
    return tuple(part.strip() for part in course.split("/")), None
