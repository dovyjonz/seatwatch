"""Review cohort-specific handbook categories against the enrollment catalog."""

from argparse import ArgumentParser, Namespace
from collections import Counter

from seatwatch.data.database_manager import DatabaseManager

from .loader import load_handbook, load_study_plans
from .resolve import resolve_program

REVIEW_TERM = "Spring 2027"


def add_commands(parser: ArgumentParser) -> None:
    subparsers = parser.add_subparsers(dest="handbooks_command", required=True)
    review = subparsers.add_parser(
        "review", help="Review category matches and study plans"
    )
    review.add_argument("--year", type=int, required=True)


def run_command(args: Namespace) -> int:
    handbook = load_handbook(args.year)
    database = DatabaseManager.create_read_only_for_semester(REVIEW_TERM)
    snapshot_id = database.get_latest_snapshot_id()
    snapshot = (
        database.get_snapshot_data(snapshot_id) if snapshot_id is not None else None
    )
    if snapshot is None or not snapshot.courses:
        msg = f"No enrollment snapshot with courses for {REVIEW_TERM}"
        raise ValueError(msg)

    plans = Counter(
        (row.program, row.study_year, row.term) for row in load_study_plans(args.year)
    )
    print(
        f"{args.year} handbook against {REVIEW_TERM} ({len(snapshot.courses)} courses)"
    )
    for program, details in handbook.programs.items():
        print(f"\n{program} ({details.school})")
        resolution = resolve_program(handbook, program, snapshot.courses)
        for (category, tag), codes in resolution.categories.items():
            print(f"  {category} [{tag}]: {len(codes)}")
        for row in resolution.unmatched:
            print(
                f"  Unmatched p.{row.source_page} {row.category}: {row.item or '<empty>'}"
            )
        for (name, year, term), count in sorted(plans.items()):
            if name == program:
                print(f"  Study plan Y{year} {term}: {count}")
        if not any(name == program for name, _, _ in plans):
            print("  Study plan: 0 rows")
    return 0
