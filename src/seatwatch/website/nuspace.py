"""Links to course pages on Nuspace."""

from functools import cache
from pathlib import Path
from urllib.parse import urlencode

_COURSES_FILE = Path(__file__).with_name("nuspace_courses.txt")


@cache
def _known_courses() -> dict[str, str]:
    """Map uppercase codes to Nuspace's own spelling."""
    codes = _COURSES_FILE.read_text(encoding="utf-8").splitlines()
    return {code.upper(): code for code in codes}


def nuspace_course_url(course_code: str) -> str | None:
    """Return the Nuspace page of a course, or of its first listed cross-listing.

    Nuspace answers 200 for unknown courses, so only codes confirmed to have a
    page are linked.
    """
    known = _known_courses()
    for code in (course_code, *course_code.split("/")):
        if match := known.get(code.strip().upper()):
            return f"https://courses.nuspace.kz/stats?{urlencode({'course': match})}"
    return None
