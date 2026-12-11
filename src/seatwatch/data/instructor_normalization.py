"""Shared instructor normalization helpers."""

import html
import re
import unicodedata
from collections.abc import Iterable, Mapping
from typing import Any

TBA_INSTRUCTOR_VALUES = {"TBA", "TBA TBA", "TBA1 TBA1"}
_BR_TAG_RE = re.compile(r"<\s*br\s*/?\s*>", re.IGNORECASE)
_HTML_TAG_RE = re.compile(r"<[^>]*>")
_INSTRUCTOR_SEPARATOR_RE = re.compile(r"\s*(?:[,;&]|\band\b)\s*", re.IGNORECASE)
_NAME_TOKEN_RE = re.compile(r"[^\W_]+", re.UNICODE)

# Titles are presentation metadata, not part of an instructor's identity.
_NAME_PREFIXES = {
    "dr",
    "miss",
    "mr",
    "mrs",
    "ms",
    "prof",
}
_PLACEHOLDER_TOKENS = {"tba", "tba1"}


def clean_instructor_text(value: Any) -> str:
    """Remove presentation markup while retaining the instructor text."""
    if not isinstance(value, str):
        return ""

    cleaned = html.unescape(value)
    cleaned = _BR_TAG_RE.sub(",", cleaned)
    cleaned = _HTML_TAG_RE.sub(" ", cleaned)
    cleaned = html.unescape(cleaned).replace("\xa0", " ")
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"\s*,\s*", ", ", cleaned)
    return cleaned.strip(" ,")


def _name_tokens(value: str) -> tuple[str, ...]:
    """Return comparison tokens with typography and titles removed."""
    decomposed = unicodedata.normalize("NFKD", value).casefold()
    without_marks = "".join(
        character for character in decomposed if not unicodedata.combining(character)
    )
    return tuple(
        token
        for token in _NAME_TOKEN_RE.findall(without_marks)
        if token not in _NAME_PREFIXES
    )


def _split_instructor_parts(value: str) -> list[str]:
    """Split a display value into its comma-like instructor/name parts."""
    cleaned = clean_instructor_text(value)
    return [part.strip() for part in _INSTRUCTOR_SEPARATOR_RE.split(cleaned) if part]


def instructor_identity(value: str | None) -> str:
    """Return a comparison key insensitive to markup and name ordering.

    Registrar exports alternate between ``First Last, First Last`` and
    ``Last, First<br>Last, First`` forms. Multi-word surnames
    (``Rodriguez Guzman, Rayner``) make person boundaries ambiguous, so the
    key is the set of name words across all instructors. Order, punctuation,
    case, titles, placeholders and repeated fragments (``Ted Parent, Parent,
    Ted``) are presentation details; added or removed name words remain real
    changes. Two co-instructors swapping first names would compare equal,
    which is an accepted trade-off.
    """
    tokens = {
        token
        for part in _split_instructor_parts(value or "")
        for token in _name_tokens(part)
        if token not in _PLACEHOLDER_TOKENS
    }
    return " ".join(sorted(tokens))


def normalize_instructors(raw_instructors: Iterable[Any]) -> str:
    """Return a stable comma-separated instructor string for raw row values."""
    names: list[str] = []
    identities: set[str] = set()
    for raw in raw_instructors:
        if not isinstance(raw, str):
            continue
        for part in _split_instructor_parts(raw):
            name = part.strip()
            if not name or name.upper() in TBA_INSTRUCTOR_VALUES:
                continue
            identity = instructor_identity(name)
            if identity and identity not in identities:
                identities.add(identity)
                names.append(name)

    # The same duplicate-fragment pattern can be produced across separate
    # registrar rows: a full name in one row and ``Last, First`` in another.
    # Drop the fragment identities when a larger name identity is present.
    name_token_sets = [set(_name_tokens(clean_instructor_text(name))) for name in names]
    names = [
        name
        for index, name in enumerate(names)
        if not any(
            name_token_sets[index] < other_tokens
            for other_index, other_tokens in enumerate(name_token_sets)
            if other_index != index
        )
    ]
    return ", ".join(names)


def aggregate_instructors_by_section(
    rows: Iterable[Mapping[str, Any]],
) -> dict[tuple[str, str], str]:
    """Aggregate normalized instructors keyed by ``(course_code, section_code)``."""
    raw_by_section: dict[tuple[str, str], list[Any]] = {}
    for row in rows:
        course_code = str(row.get("Course Abbr") or "").strip()
        section_code = str(row.get("S/T") or "").strip()
        if not course_code or not section_code:
            continue
        raw_by_section.setdefault((course_code, section_code), []).append(
            row.get("Instructor")
        )
    return {
        key: normalize_instructors(raw_instructors)
        for key, raw_instructors in raw_by_section.items()
    }
