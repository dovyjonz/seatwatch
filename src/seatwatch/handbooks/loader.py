"""Load the checked-in handbook tables and their source-page references."""

import csv
import tomllib
from dataclasses import dataclass
from pathlib import Path

TABLES = Path(__file__).parent


@dataclass(frozen=True)
class Row:
    handbook_year: int
    program: str
    school: str
    category: str
    tag: str
    kind: str
    item: str
    source_page: int


@dataclass(frozen=True)
class Program:
    school: str
    major: str


@dataclass(frozen=True)
class StudyPlanRow:
    handbook_year: int
    program: str
    study_year: int
    term: str
    course: str
    source_page: int


@dataclass(frozen=True)
class Handbook:
    programs: dict[str, Program]
    rows: tuple[Row, ...]
    shared: dict[str, tuple[Row, ...]]
    equivalents: dict[str, str]

    def program_for_major(self, major: str) -> str | None:
        return next(
            (name for name, program in self.programs.items() if program.major == major),
            None,
        )


def _csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


def _rows(path: Path, year: int) -> tuple[Row, ...]:
    return tuple(
        Row(
            year,
            row["program"],
            row["school"],
            row["category"],
            row["tag"],
            row["kind"],
            row["item"],
            int(row["source_page"]),
        )
        for row in _csv(path)
        if int(row["handbook_year"]) == year
    )


def load_handbook(year: int, directory: Path = TABLES) -> Handbook:
    with (directory / "programs.toml").open("rb") as file:
        data = tomllib.load(file)
    if str(year) not in data:
        msg = f"No handbook table for {year}"
        raise ValueError(msg)
    programs = {name: Program(**values) for name, values in data[str(year)].items()}
    shared: dict[str, list[Row]] = {}
    # Shared members use the same CSV schema, with a list ID in place of a program.
    for row in _rows(directory / "shared.csv", year):
        shared.setdefault(row.program, []).append(row)
    return Handbook(
        programs,
        _rows(directory / f"{year}.csv", year),
        {name: tuple(rows) for name, rows in shared.items()},
        {
            row["old_code"]: row["new_code"]
            for row in _csv(directory / "equivalents.csv")
        },
    )


def load_study_plans(year: int, directory: Path = TABLES) -> tuple[StudyPlanRow, ...]:
    path = directory / "plans" / f"{year}.csv"
    if not path.exists():
        return ()
    return tuple(
        StudyPlanRow(
            int(row["handbook_year"]),
            row["program"],
            int(row["study_year"]),
            row["term"],
            row["course"],
            int(row["source_page"]),
        )
        for row in _csv(path)
    )


def entry_year(semester: str, study_year: int) -> int:
    """Use the first year of the academic year, with profile year 5 for Y5+."""
    season, year = semester.split()
    return int(year) - (season != "Fall") - (study_year - 1)
