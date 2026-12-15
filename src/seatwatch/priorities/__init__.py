"""Registrar priority lists and registration eligibility."""

from __future__ import annotations

import argparse
import logging
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .parse import ParsedPriorities

logger = logging.getLogger(__name__)


def add_commands(parser: argparse.ArgumentParser) -> None:
    commands = parser.add_subparsers(dest="priorities_command", required=True)
    refresh = commands.add_parser("refresh", help="Download changed registrar lists")
    refresh.add_argument("--semester", help="Default: semesters in registration")

    parse = commands.add_parser("parse", help="Parse a registrar PDF offline")
    parse.add_argument("pdf", type=Path)
    parse.add_argument("--semester", required=True)
    parse.add_argument(
        "--archived",
        action="store_true",
        help="Import a PDF with an unknown fetch date",
    )

    show = commands.add_parser("show", help="Show eligibility for a student profile")
    show.add_argument("--semester", required=True)
    show.add_argument("--year", type=int, choices=range(1, 6), required=True)
    profile = show.add_mutually_exclusive_group(required=True)
    profile.add_argument("--major")
    profile.add_argument("--undeclared", action="store_true")
    show.add_argument("--school", help="Required when the school cannot be inferred")
    show.add_argument("--course", help="Show one course by its full catalog code")


def _print_counts(parsed: ParsedPriorities) -> None:
    from .rules import is_permission

    courses = parsed.courses.values()
    permission_cells = sum(
        is_permission(cell) for course in courses for cell in course["rawTiers"]
    )
    print(
        f"{len(courses)} courses, "
        f"{sum(bool(course['prereq']) for course in courses)} with prereqs, "
        f"{sum(bool(course['coreq']) for course in courses)} with coreqs, "
        f"{sum(bool(course['antireq']) for course in courses)} with antireqs, "
        f"{permission_cells} permission cells"
    )
    print(f"Unknown majors for review: {', '.join(parsed.unknown_majors) or 'none'}")


def _show(args: argparse.Namespace, semester: str, directory: Path) -> None:
    from ..registration import get_priority_milestones
    from .download import load_latest
    from .rules import Profile, course_round, majors_match

    if args.undeclared and not args.school:
        raise ValueError("--undeclared requires --school")

    document = load_latest(directory)
    courses = document["courses"] if document else {}
    if args.course:
        code = " ".join(args.course.upper().split())
        codes = [code]
    else:
        codes = sorted(courses)
    if not document or not any(code in courses for code in codes):
        if codes:
            print(f"{codes[0]}: unknown")
        else:
            print(f"{semester}: no priority list")
        return

    school = args.school
    if not school:
        schools = [
            code
            for code, majors in document["programs"].items()
            if any(majors_match(args.major, major) for major in majors)
        ]
        if len(schools) != 1:
            raise ValueError(
                f"cannot infer one school for {args.major!r}; supply --school"
            )
        school = schools[0]
    profile: Profile = {
        "year": args.year,
        "school": school,
        "major": args.major,
        "undeclared": args.undeclared,
    }
    all_rounds = {
        int(slot["priority"])
        for slot in get_priority_milestones(semester)
        if slot["label"] == "ALL"
    }
    for code in codes:
        answer = course_round(courses.get(code), profile, all_rounds=all_rounds)
        print(f"{code}: {answer['slot'] or answer['status']}")


def run_command(args: argparse.Namespace) -> int:
    from ..config import get_settings, get_timezone
    from ..website.config import semester_sort_key, semester_to_slug
    from .download import in_registration_window, refresh_semester, save_priorities
    from .parse import parse_pdf

    settings = get_settings()
    root = Path(settings.directories.data_storage) / "priorities"
    now = datetime.now(get_timezone(settings))
    semester = args.semester.strip() if args.semester is not None else None
    if semester is not None:
        semester_sort_key(semester)

    if args.priorities_command == "refresh":
        failed = False
        for label, config in settings.semesters.items():
            if semester is not None and label != semester:
                continue
            if not config.priorities_url or (
                semester is None and not in_registration_window(config, now)
            ):
                continue
            try:
                parsed, changed = refresh_semester(
                    root / semester_to_slug(label),
                    label,
                    config.priorities_url,
                    settings.data_source.ca_bundle,
                    now,
                )
            except Exception:
                logger.exception("Priority refresh failed for %s", label)
                failed = True
                continue
            print(f"{label}: {'updated' if changed else 'unchanged'}")
            _print_counts(parsed)
        return int(failed)

    if semester is None:
        raise ValueError("--semester is required")
    directory = root / semester_to_slug(semester)
    if args.priorities_command == "parse":
        parsed, created_at = parse_pdf(args.pdf)
        save_priorities(
            directory, semester, parsed, now, created_at, archived=args.archived
        )
        _print_counts(parsed)
    else:
        _show(args, semester, directory)
    return 0
