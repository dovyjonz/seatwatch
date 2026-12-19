"""Channel posts: one rich message per comparison, important changes first."""

import re

import pytest

from seatwatch.data.snapshot_comparator import SnapshotComparator
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.reporting.channel_post import ChannelPost, render_channel_post
from seatwatch.reporting.telegram_rich import SUPPORTED_TAGS, rich_size

pytestmark = pytest.mark.unit


def _course(code: str, *sections: tuple[str, int, int], title: str = "") -> Course:
    return Course(
        code,
        code.split()[0],
        {
            sid: Section(sid, sid[-1], enrolled, cap, 0.0, instructor="Doe, Jane")
            for sid, enrolled, cap in sections
        },
        course_title=title or f"Title of {code}",
    )


def _snapshot(
    *courses: Course, when: str = "2026-08-14 16:56:00"
) -> EnrollmentSnapshot:
    return EnrollmentSnapshot(
        when, "Fall 2026", 0.0, {course.course_code: course for course in courses}
    )


def _post(current, previous, **kwargs) -> ChannelPost:
    comparison = SnapshotComparator().compare_snapshots(current, previous)
    return render_channel_post(comparison, current, **kwargs)


def _routine(count: int, enrolled: int) -> list[Course]:
    return [_course(f"ROUT {100 + n}", ("1L", enrolled, 50)) for n in range(count)]


def test_filled_section_among_many_courses_leads_the_heading_and_rows():
    previous = _snapshot(*_routine(12, 10), _course("CSCI 151", ("1L", 58, 60)))
    current = _snapshot(*_routine(12, 11), _course("CSCI 151", ("1L", 60, 60)))

    post = _post(current, previous)

    assert "<h4>CSCI 151 1L is full</h4>" in post.html
    rows = re.findall(r"<tr>(.*?)</tr>", post.html)
    assert "CSCI 151" in rows[1]
    assert rows[2] == (
        '<td>1L, Doe</td><td align="right">60/60 (+2)</td>'
        '<td align="right"><b>Full</b></td>'
    )
    # Twelve routine courses are folded under the important one.
    assert "<details><summary>Seat changes in 12 more courses</summary>" in post.html
    assert not post.silent
    assert "<footer>P3, all years. Seats as of <tg-time unix=" in post.html


def test_several_important_changes_are_counted_in_heading_order():
    previous = _snapshot(
        _course("A 1", ("1L", 10, 10)),
        _course("B 1", ("1L", 9, 10), ("2L", 9, 10)),
        _course("C 1", ("1L", 0, 0)),
    )
    current = _snapshot(
        _course("A 1", ("1L", 9, 10)),
        _course("B 1", ("1L", 10, 10), ("2L", 10, 10)),
        _course("C 1", ("1L", 0, 24)),
    )

    post = _post(current, previous)

    assert "<h4>1 section opened, 1 open again, 2 filled</h4>" in post.html
    order = [post.html.index(code) for code in ("C 1", "A 1", "B 1")]
    assert order == sorted(order)
    assert ">0/24, opened<" in post.html
    assert ">9/10 (-1)<" in post.html


def test_routine_changes_are_silent_and_capacity_changes_say_what_it_was():
    previous = _snapshot(_course("A 1", ("1L", 20, 20)), _course("B 1", ("1L", 3, 30)))
    current = _snapshot(_course("A 1", ("1L", 20, 30)), _course("B 1", ("1L", 4, 30)))

    post = _post(current, previous)

    assert "<h4>A 1 1L is open again</h4>" in post.html  # 20/20 -> 20/30
    assert ">20/30 (was 20)<" in post.html
    assert not post.silent

    quiet = _post(
        _snapshot(_course("A 1", ("1L", 20, 40)), _course("B 1", ("1L", 4, 30))),
        _snapshot(_course("A 1", ("1L", 20, 30)), _course("B 1", ("1L", 3, 30))),
    )
    assert "<h4>Seat count changed in A 1 1L</h4>" in quiet.html
    assert quiet.silent


def test_added_and_removed_rows_and_no_seats():
    previous = _snapshot(
        _course("OLD 1", ("1L", 0, 10)),
        _course("K 1", ("1L", 0, 10), ("2L", 0, 10)),
    )
    current = _snapshot(
        _course("NEW 1", ("1L", 0, 25), ("2L", 0, 25), ("3L", 0, 0)),
        _course("K 1", ("1L", 0, 10), ("3L", 0, 0)),
    )

    html = _post(current, previous).html

    assert (
        '<td></td><td align="right">New, 3 sections</td><td align="right"></td>' in html
    )
    assert '<td></td><td align="right">Removed</td><td align="right"></td>' in html
    assert '<td>2L, Doe</td><td align="right">Removed</td>' in html
    assert '<td align="right">0/0, new</td><td align="right">No seats</td>' in html
    assert "OLD 1</th>" in html  # never linked


def test_only_routine_changes_name_the_course_count():
    previous = _snapshot(*_routine(3, 10))
    current = _snapshot(*_routine(3, 12))

    post = _post(current, previous)

    assert "<h4>Seat changes in 3 courses</h4>" in post.html
    assert "<details>" not in post.html  # five or fewer stay open
    assert post.silent


def test_course_codes_link_to_watches_but_removed_courses_do_not():
    previous = _snapshot(_course("A 1", ("1L", 1, 10)), _course("GONE 1", ("1L", 0, 5)))
    current = _snapshot(_course("A 1", ("1L", 2, 10)))

    post = _post(
        current, previous, course_link=lambda code: f"https://t.me/b?start={code}&x=1"
    )

    assert (
        '<a href="https://t.me/b?start=A 1&amp;x=1">A 1</a> Title of A 1' in post.html
    )
    assert '<th colspan="3" align="left">GONE 1 Title of GONE 1</th>' in post.html


def test_registrar_text_is_escaped():
    previous = _snapshot(_course("A 1", ("1L", 1, 10), title="R&D <intro>"))
    current = _snapshot(_course("A 1", ("1L", 2, 10), title="R&D <intro>"))

    assert "R&amp;D &lt;intro&gt;" in _post(current, previous).html


def test_huge_reports_stay_one_message_and_say_what_was_left_out():
    sections = [(f"{n}L", 10, 50) for n in range(1, 31)]
    previous = _snapshot(
        *(_course(f"BIG {n:03d}", *sections) for n in range(40)),
        _course("CSCI 151", ("1L", 58, 60)),
    )
    bumped = [(sid, 11, cap) for sid, _, cap in sections]
    current = _snapshot(
        *(_course(f"BIG {n:03d}", *bumped) for n in range(40)),
        _course("CSCI 151", ("1L", 60, 60)),
    )

    post = _post(current, previous)
    size = rich_size(post.html)

    assert post.left_out > 0
    assert size.blocks <= 450
    assert size.chars <= 30_000
    assert size.depth <= 16
    assert size.tags <= SUPPORTED_TAGS
    assert "CSCI 151" in post.html  # the important course is kept
    assert (
        f"<p>Seat changes in {post.left_out} more courses are on the site.</p>"
        in post.html
    )


def test_professor_only_changes_are_left_out():
    previous = _snapshot(_course("A 1", ("1L", 5, 10)), _course("B 1", ("1L", 5, 10)))
    changed = _course("A 1", ("1L", 5, 10))
    changed.sections["1L"].instructor = "Hopper, Grace"
    current = _snapshot(changed, _course("B 1", ("1L", 6, 10)))

    html = _post(current, previous).html

    assert "A 1" not in html
    assert "Hopper" not in html
    assert "<h4>Seat changes in B 1</h4>" in html


def test_footer_names_the_active_priority_once():
    previous = _snapshot(_course("A 1", ("1L", 5, 10)), when="2026-08-13 10:00:00")
    current = _snapshot(_course("A 1", ("1L", 6, 10)), when="2026-08-13 12:00:00")

    html = _post(current, previous).html

    assert html.count("P2, Y3. Seats as of <tg-time") == 1
    assert "·" not in html
