"""Draw 1200 x 630 link previews from immutable publication states."""

from datetime import datetime
from functools import lru_cache
from html import escape
from math import ceil
from pathlib import Path

from PIL import ImageFont
from resvg_py import svg_to_bytes

from ..config import get_timezone
from .card_chart import chart, section_types

INK = "#151515"
MUTED = "#65645d"
RULE = "#e2e2de"
NOW = "#a08318"
FONTS = Path(__file__).with_name("fonts")


@lru_cache
def _font(size, weight):
    return ImageFont.truetype(str(FONTS / f"{weight}.ttf"), size)


def _width(value, size=24, weight=400):
    return _font(size, weight).getlength(value)


def _wrap(value, size, width, weight=400, indent=0):
    lines = [""]
    for word in value.split(" "):
        line = (lines[-1] + " " + word).strip(" ")
        if _width(line, size, weight) > width - indent and (indent or lines[-1]):
            lines.append(word)
            indent = 0
        else:
            lines[-1] = line
    return lines


def _fit(value, width, size, weight=400):
    if _width(value, size, weight) <= width:
        return value
    while value and _width(value + "…", size, weight) > width:
        value = value[:-1]
    return value.rstrip() + "…"


class _Canvas:
    def __init__(self):
        self.parts = [
            '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="IBM Plex Sans"><rect width="1200" height="630" fill="white"/>'
        ]

    def text(self, x, y, value, size=26, color=INK, weight=400, anchor="start"):
        self.parts.append(
            f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}">{escape(value)}</text>'
        )

    def rect(self, x, y, w, h, color):
        self.parts.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{color}"/>'
        )

    def paragraph(self, y, value, width, size=26, color=INK, weight=400, height=36):
        if value:
            for line in _wrap(value, size, width, weight):
                self.text(
                    60,
                    y + height / 2 + 0.375 * size,
                    _fit(line, width, size, weight),
                    size,
                    color,
                    weight,
                )
                y += height
        return y


def _list(items):
    return (
        ", ".join(items[:-1]) + " and " + items[-1]
        if len(items) > 1
        else "".join(items)
    )


def _time(value):
    if not value:
        return ""
    return (
        datetime.fromisoformat(value)
        .astimezone(get_timezone())
        .strftime("%a %-d %b %H:%M")
        .replace(" ", "\u00a0")
    )


def _slot(slot):
    if not slot.get("priority"):
        return slot["label"]
    return f"P{slot['priority']}" + (
        "" if slot["label"] == "ALL" else " " + slot["label"]
    )


def _timing(state):
    priority = state.get("priority") or {}
    current = priority.get("current")
    name = (
        _slot(current)
        if current
        else (priority.get("compact") or "").replace(" · ", " ").removesuffix(" ALL")
    )
    upcoming = priority.get("next") or {}
    time = _time(upcoming.get("time"))
    if state["status"] == "current" and not current and upcoming.get("priority"):
        return name, f"Opens {time}", f"{_slot(upcoming)} registers first."
    return name, "", f"Next: {_slot(upcoming)}, {time}." if time else ""


def _semester(c, state):
    c.text(60, 179, state["semester"], 64, INK, 600)
    name, opens, next_text = _timing(state)
    eligible = (state.get("priority") or {}).get("eligible", [])
    who = (
        "Open to all students."
        if "ALL" in eligible
        else f"Open to {', '.join(eligible)}."
        if eligible
        else ""
    )
    closed = state["archived"]
    status = (
        "Registration closed"
        if closed
        else opens or (f"{name} open now" if name else "Registration")
    )
    y = c.paragraph(201, status, 1080, 48, INK, 600, 60)
    if not closed:
        y = c.paragraph(y, next_text if opens else f"{who} {next_text}".strip(), 1080)
    y += 20
    for label, key in [
        ("Courses", "courseCount"),
        ("Sections", "sectionCount"),
        ("Full sections", "fullSectionCount"),
        ("Seats left", "openSeats"),
    ]:
        c.text(60, y + 32, label)
        c.text(1140, y + 32, f"{state[key]:,}", anchor="end")
        c.rect(60, y + 43, 1080, 1, RULE)
        y += 44
    c.text(
        60,
        577,
        ("Last update " if closed else "Updated ")
        + (_time(state.get("updated")) or "recently"),
        24,
        MUTED,
    )


def _seats(a, closed):
    if not a or a["status"] == "empty":
        return "No seats listed", MUTED, ""
    if a["status"] == "no-seats":
        return "No seats", MUTED, "The registrar lists this course without seats."
    rows = a["types"]
    n = a["available"]
    limiting = min(
        rows,
        key=lambda r: (
            r.get("available", max(r["capacity"] - r["enrollment"], 0)),
            r["type"],
        ),
        default={},
    )
    if n <= 0:
        status, color = "Full", "#b2261d"
    elif n <= max(5, ceil(limiting.get("capacity", 0) * 0.1)):
        status, color = "Few left", "#885109"
    else:
        status, color = "Open", "#257134"
    limits = a.get("limitingTypes", [])
    limit = (
        ""
        if len(rows) > 1 and len(limits) == len(rows)
        else _list([t.lower() for t in limits])
    )
    close = " at close" if closed else ""
    capacity = sum(r["capacity"] for r in rows)
    plural = "" if n == 1 else "s"
    if a["status"] == "required-type-full":
        sentence = (
            f"No places left: every {limit} section is full."
            if limit
            else "No places left."
        )
    elif a.get("kind") == "registration-places":
        sentence = (
            f"{n} place{plural} left{close}"
            + (f", limited by {limit}" if limit else "")
            + "."
        )
    elif capacity:
        sentence = f"{n} of {capacity} seats left{close}."
    else:
        sentence = f"{n} seat{plural} left{close}."
    return status, color, sentence


def _table(c, y, width, rows):
    if not rows:
        return
    dense = len(rows) > 2
    headers = ["Type", "Sections", "Seats taken"]
    widths = [_width(v) for v in headers]
    cells = []
    for row in rows:
        count = row.get("sectionCount")
        opened = row.get("openSections")
        sections = (
            ""
            if count is None or opened is None
            else ("Open" if opened else "Full")
            if count == 1
            else f"{opened} of {count} open"
        )
        values = [row["type"], sections, f"{row['enrollment']}/{row['capacity']}"]
        cells.append(values)
        for i, value in enumerate(values):
            widths[i] = max(widths[i], _width(value, 26, 400 if i else 600))
    widths[2] = max(120, widths[2])
    # Use the gutter for unusually wide labels such as Independent Study.
    if width == 464:
        width = min(508, max(width, sum(widths) + 12))
    x = 60 + width * widths[0] / sum(widths)
    end = 60 + width
    h = 36 if dense else 40
    for i, left in enumerate([60, x, end]):
        c.text(
            left,
            y + h / 2 + 9,
            headers[i],
            24,
            MUTED,
            400,
            "end" if i == 2 else "start",
        )
    y += h
    c.rect(60, y - 1, width, 1, RULE)
    h = min(42 if dense else 50, (586 - y) / len(rows))
    for row, (kind, sections, seats) in zip(rows, cells, strict=True):
        mid = y + h / 2
        c.text(60, mid + 10, _fit(kind, x - 65, 26, 600), 26, INK, 600)
        c.text(x, mid + 10, sections)
        bar = mid - (16.5 if dense else 14)
        c.rect(end - 120, bar, 120, 5, "#dfdfdf")
        if row["capacity"]:
            c.rect(
                end - 120,
                bar,
                1.2 * min(100, int(row["enrollment"] / row["capacity"] * 100 + 0.5)),
                5,
                "#515151",
            )
        c.text(end, bar + 30, seats, anchor="end")
        y += h
        c.rect(60, y - 1, width, 1, RULE)


def _graph(c, top, state, data):
    types = section_types(state["course"])
    names = _list(list(dict.fromkeys(types.values())))
    caption = (
        f"{names} section {next(iter(types))}"
        if len(types) == 1
        else f"{names}, {len(types)} sections together"
        if types
        else "All sections together"
    )
    for line in _wrap(caption, 24, 560):
        c.text(580, top + 27, line, 24, MUTED)
        top += 36
    top += 8
    points = data["points"]
    current = state["status"] == "current"
    keys = [("Seats taken", INK), ("Capacity", MUTED)]
    if current:
        keys.append(("Now", NOW))
    changes = [v for p in points for v in p["capacityChanges"]]
    if changes:
        change = changes[-1]
        keys.append(
            (
                f"{change['sectionCode']} capacity {change['capacity']}, was {change['previousCapacity']}",
                "",
            )
        )
    legend = []
    left = row = 0
    for label, color in keys:
        width = _width(label) + (36 if color else 0)
        if left + width > 560:
            row += 1
            left = 0
        legend.append((580 + left, row, label, color))
        left += width + 20
    height = min(272, 586 - top - 36 * (row + 1))
    for left, row, label, color in legend:
        y = top + height + 36 * row + 27
        if color:
            c.rect(left, y - 8, 28, 2 if color == MUTED else 4, color)
            left += 36
        c.text(left, y, label, 24, MUTED)
    scale = height / 272
    c.parts.append(
        f'<g transform="translate({580 + 280 * (1 - scale)} {top}) scale({scale})">'
    )

    def x(v):
        return 1 + 558 * (v - data["xMin"]) / max(1, data["xMax"] - data["xMin"])

    slots = data["slots"]
    groups = []
    for i, m in enumerate(state.get("milestones", [])):
        priority = m.get("priority")
        label = f"P{priority}" if priority else m["label"]
        start = x(slots[i])
        end = x(slots[i + 1] if i + 1 < len(slots) else data["xMax"])
        same = i and priority == state["milestones"][i - 1].get("priority")
        c.rect(start - 0.5, 8, 1, 196, RULE if same else MUTED)
        if same:
            previous, first, _, _ = groups.pop()
            if not priority:
                label = f"{previous}, {label}"
            start = first
        groups.append((label, start, end, priority))
    for label, start, end, priority in groups:
        middle = (start + end) / 2 if priority else 560
        c.text(
            middle,
            232 if priority else 262,
            label,
            24,
            MUTED,
            400,
            "start" if middle < 30 else "end" if middle > 530 else "middle",
        )
    c.rect(0, 203.5, 560, 1, INK)
    for key, color, width in [("capacity", MUTED, 2), ("taken", INK, 4)]:
        for span in data["intervals"] or [
            {"start": 0, "end": len(state["timestamps"])}
        ]:
            path = []
            for p in points:
                if span["start"] <= p["snapshotIdx"] < span["end"]:
                    px = x(p["x"])
                    py = 204 - 196 * p[key] / data["yMax"]
                    path.append(
                        f"H{px:.1f} V{py:.1f}" if path else f"M{px:.1f} {py:.1f}"
                    )
            if path:
                c.parts.append(
                    f'<path d="{" ".join(path)}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"/>'
                )
    if current:
        c.rect(x(points[-1]["x"]) - 2, 8, 4, 196, NOW)
    c.parts.append("</g>")


def _course(c, state):
    closed = state["status"] == "archived"
    removed = state["status"] == "removed"
    c.text(
        1140,
        72,
        state["semester"] + (", registration closed" if closed else ""),
        26,
        MUTED,
        400,
        "end",
    )
    a = state.get("availability") or {}
    rows = [] if removed else a.get("types", [])
    code = state["code"]
    indent = _width(code, 48, 600) + _width(" ", 48)
    c.text(60, 163, code, 48, INK, 600)
    lines = _wrap(state["title"], 48, 1080, indent=indent)
    count = min(len(lines), 1 if len(rows) > 2 else 2)
    for i in range(count):
        offset = 0 if i else indent
        value = lines[i] + ("…" if i == count - 1 and len(lines) > count else "")
        c.text(60 + offset, 163 + 56 * i, _fit(value, 1080 - offset, 48), 48, MUTED)
    top = 137 + 56 * count
    data = None if removed else chart(state)
    width = 464 if data else 1080
    name, opens, next_text = _timing(state)
    status, color, sentence = _seats(a, closed)
    if removed:
        status, color, sentence = (
            "Gone",
            MUTED,
            "No longer in the registrar’s schedule.",
        )
    if closed or removed:
        time = _time(state.get("lastChanged") or state.get("updated"))
        timing = [f"Last update {time}." if time else ""]
    elif opens:
        status, color = opens, INK
        timing = [next_text]
    else:
        timing = [f"{name} open now." if name else "", next_text]
    y = c.paragraph(top, status, width, 48, color, 600, 60)
    for line in [sentence, *timing]:
        y = c.paragraph(y, line, width)
    _table(c, y + 16, width, rows)
    if data:
        _graph(c, top, state, data)


def render_card(state: dict) -> bytes:
    c = _Canvas()
    c.text(60, 72, "SeatWatch", 26, INK, 600)
    c.rect(60, 92, 1080, 1, INK)
    if state["kind"] == "semester":
        _semester(c, state)
    else:
        _course(c, state)
    return svg_to_bytes(
        svg_string="".join(c.parts) + "</svg>",
        skip_system_fonts=True,
        font_files=[str(FONTS / f"{w}.ttf") for w in (400, 600)],
    )
