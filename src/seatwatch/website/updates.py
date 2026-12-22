"""Channel updates as a site page: the log of sent posts, newest first."""

import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

from markupsafe import Markup

from ..config import get_settings, get_timezone
from .config import semester_to_slug

logger = logging.getLogger(__name__)

SHOWN_UPDATES = 100
KEPT_TAGS = frozenset({"p", "b", "i", "tr", "th", "td", "details"})

CourseUrl = Callable[[str], str | None]


@dataclass(frozen=True)
class SiteUpdate:
    at: datetime  # Astana time
    title: str
    body: Markup

    @property
    def label(self) -> str:
        return f"{self.at.day} {self.at:%b %H:%M}"


class _PostParser(HTMLParser):
    """Rewrite a Telegram post as page HTML. Only known tags get through."""

    def __init__(self, course_url: CourseUrl) -> None:
        super().__init__()
        self.course_url = course_url
        self.title = ""
        self.parts: list[str] = []
        self._open: list[tuple[str, str]] = []  # known open tags and their end
        self._in_title = False
        self._link: tuple[str, list[str]] | None = None
        self._rows = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        start, end = "", ""
        if tag == "br":
            self.parts.append("<br>")
            return
        if tag == "h4":
            self._in_title = True
        elif tag == "a":
            self._link = (values.get("href") or "", [])
        elif tag == "table":
            self._rows = 0
            start, end = '<table class="grid-table update-table">', "</tbody></table>"
        elif tag == "tr":
            # The first row of every post table names its columns.
            start, end = ("<thead><tr>", "</tr></thead><tbody>")
            if self._rows:
                start, end = "<tr>", "</tr>"
            self._rows += 1
        elif tag in ("th", "td"):
            spans = (values.get("colspan") or "").isdecimal()
            span = f' colspan="{values["colspan"]}"' if spans else ""
            scope = ""
            if tag == "th":
                scope = f' scope="{"col" if self._rows == 1 else "rowgroup"}"'
            number = ' class="num"' if values.get("align") == "right" else ""
            start, end = f"<{tag}{scope}{span}{number}>", f"</{tag}>"
        elif tag == "tg-time":
            unix = values.get("unix") or ""
            if unix.isdecimal():
                moment = datetime.fromtimestamp(int(unix), UTC).isoformat()
                start, end = f'<time datetime="{moment}">', "</time>"
        elif tag == "summary":
            start = '<summary class="tbtn hit">'
            end = '<span class="chevron" aria-hidden="true"></span></summary>'
        elif tag == "footer":
            start, end = '<p class="meta">', "</p>"
        elif tag in KEPT_TAGS:
            start, end = f"<{tag}>", f"</{tag}>"
        else:
            return
        self.parts.append(start)
        self._open.append((tag, end))

    def handle_endtag(self, tag: str) -> None:
        if not self._open or self._open[-1][0] != tag:
            return  # a tag that was left out
        if tag == "h4":
            self._in_title = False
        elif tag == "a" and self._link:
            (href, words), self._link = self._link, None
            self.parts.append(self._anchor(href, "".join(words)))
        self.parts.append(self._open.pop()[1])

    def _anchor(self, href: str, text: str) -> str:
        """Course codes lead to the bot in Telegram, and to the course page here."""
        url = self.course_url(text)
        if url is None and urlsplit(href).scheme == "https":
            url = None if urlsplit(href).hostname == "t.me" else href
        if url is None:
            return escape(text)
        return f'<a class="hit" href="{escape(url)}">{escape(text)}</a>'

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data
        elif self._link:
            self._link[1].append(data)
        else:
            self.parts.append(escape(data))


def updates_log(data_root: Path, slug: str) -> Path:
    return data_root / "announced" / slug / "posts.jsonl"


def read_updates(
    semester: str, course_url: CourseUrl = lambda _code: None
) -> list[SiteUpdate]:
    """The newest channel updates of a term. An unreadable entry is left out."""
    settings = get_settings()
    data_root = Path(settings.directories.data_storage)
    try:
        text = updates_log(data_root, semester_to_slug(semester)).read_text("utf-8")
    except FileNotFoundError:
        return []
    updates = []
    for line in reversed(text.splitlines()):
        try:
            entry = json.loads(line)
            at = datetime.fromisoformat(entry["at"]).astimezone(get_timezone(settings))
            html = entry["html"]
        except (ValueError, KeyError, TypeError):
            logger.warning("Skipped an unreadable channel update semester=%s", semester)
            continue
        parser = _PostParser(course_url)
        parser.feed(html)
        parser.close()
        # Every part is escaped text or markup built above.
        updates.append(SiteUpdate(at, parser.title, Markup("".join(parser.parts))))  # noqa: S704
        if len(updates) == SHOWN_UPDATES:
            break
    return updates
