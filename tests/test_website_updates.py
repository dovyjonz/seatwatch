"""The channel updates page: what a sent post becomes on the site."""

import json

import pytest

from seatwatch.website import updates
from seatwatch.website.updates import read_updates

SEMESTER = "Spring 2027"


@pytest.fixture
def log(tmp_path, make_settings, monkeypatch):
    settings = make_settings(directories={"data_storage": str(tmp_path)})
    monkeypatch.setattr(updates, "get_settings", lambda: settings)
    path = tmp_path / "announced" / "spring-2027" / "posts.jsonl"
    path.parent.mkdir(parents=True)

    def write(*posts: str) -> None:
        lines = [
            json.dumps({"at": f"2026-12-22T0{hour}:00:00+00:00", "html": html})
            for hour, html in enumerate(posts, start=1)
        ]
        path.write_text("\n".join([*lines, "{cut off"]))

    return write


def test_updates_are_newest_first_and_a_broken_line_is_skipped(log):
    log("<h4>Old</h4><p>One</p>", "<h4>New &amp; big</h4><p>Two</p>")

    found = read_updates(SEMESTER)

    assert [(item.title, item.label) for item in found] == [
        ("New & big", "22 Dec 07:00"),
        ("Old", "22 Dec 06:00"),
    ]
    assert found[0].body == "<p>Two</p>"


def test_course_links_lead_to_the_course_page_or_nowhere(log):
    url = "https://t.me/seatwatch_bot?start=watch_x"
    log(f'<h4>T</h4><p><a href="{url}">CS 101</a> <a href="{url}">CS 9</a></p>')

    def course_url(code: str) -> str | None:
        return "/courses/spring-2027/cs-101/" if code == "CS 101" else None

    (item,) = read_updates(SEMESTER, course_url)
    assert (
        item.body
        == '<p><a class="hit" href="/courses/spring-2027/cs-101/">CS 101</a> CS 9</p>'
    )


def test_tables_and_times_become_page_markup(log):
    log(
        '<h4>T</h4><table compact><tr><th>Slot</th><th align="right">Now</th></tr>'
        '<tr><th colspan="2" align="left">CS 101</th></tr>'
        '<tr><td>1L</td><td align="right"><b>Full</b></td></tr></table>'
        '<footer>Found <tg-time unix="1797912000">22 Dec 09:00</tg-time></footer>'
    )
    (item,) = read_updates(SEMESTER)
    assert item.body == (
        '<table class="grid-table update-table"><thead><tr><th scope="col">Slot</th>'
        '<th scope="col" class="num">Now</th></tr></thead><tbody>'
        '<tr><th scope="rowgroup" colspan="2">CS 101</th></tr>'
        '<tr><td>1L</td><td class="num"><b>Full</b></td></tr></tbody></table>'
        '<p class="meta">Found <time datetime="2026-12-22T04:00:00+00:00">'
        "22 Dec 09:00</time></p>"
    )


def test_only_known_markup_reaches_the_page(log):
    log(
        '<h4>T</h4><p onclick="x()">&lt;script&gt;<img src=x onerror=x()>'
        '<a href="javascript:x()">a</a></p>'
    )
    (item,) = read_updates(SEMESTER)
    assert item.body == "<p>&lt;script&gt;a</p>"


def test_a_term_without_updates_has_none(tmp_path, make_settings, monkeypatch):
    settings = make_settings(directories={"data_storage": str(tmp_path)})
    monkeypatch.setattr(updates, "get_settings", lambda: settings)
    assert read_updates(SEMESTER) == []
