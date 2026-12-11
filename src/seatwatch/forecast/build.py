"""Load local training inputs and run the forecast commands."""

from __future__ import annotations

import hashlib
import io
import json
import sqlite3
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from importlib import import_module
from itertools import pairwise
from math import isfinite
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TYPE_CHECKING

from seatwatch.config import get_timezone
from seatwatch.priorities.rules import normalize_major
from seatwatch.website.config import semester_sort_key, semester_to_slug

from .features import POOL_COLUMNS, features, review_candidates, with_grades
from .labels import SLOTS, TARGETS, term_sections
from .model import (
    HGB_SETTINGS,
    MODEL_VERSION,
    SEEDS,
    calibration_diagnostics,
    copy_history,
    predict_all,
    scores,
)
from .pools import cohorts, pools
from .priorities import CourseRules, catalog_id_groups, parse_priorities
from .verdicts import print_verdict_table

if TYPE_CHECKING:
    from argparse import ArgumentParser, Namespace
    from collections.abc import Collection, Sequence
    from typing import Any

    ndarray = Any

    from .model import Predictions

    DataFrame = Any

DATA = Path("data")
DEFAULT_PRIORITIES = DATA / "estimator" / "priorities"
BACKTEST_TERMS = ("Fall 2025", "Spring 2026", "Fall 2026")
BUILD_TERM = "Spring 2027"
SPLITS = (
    (("Spring 2026", "Fall 2025"), "Fall 2026"),
    (("Fall 2026", "Fall 2025"), "Spring 2026"),
)
CHRONOLOGICAL_SPLIT = (("Fall 2025",), "Spring 2026")


def database_path(term: str, data: Path = DATA) -> Path:
    return data / f"enrollment_{semester_to_slug(term).replace('-', '_')}.db"


@dataclass
class Inputs:
    sections: dict[str, DataFrame]
    documents: dict[str, dict[str, CourseRules]]
    cells: dict[str, DataFrame]
    demands: dict[str, DataFrame]
    grades: Path

    def frame(self, term: str, *, exclude_history: Collection[str] = ()) -> DataFrame:
        sections = {
            name: frame
            for name, frame in self.sections.items()
            if name not in exclude_history
        }
        return with_grades(
            features(term, sections, self.documents, self.demands),
            term,
            self.grades,
        )


def load_inputs(
    terms: list[str],
    priorities_dir: Path = DEFAULT_PRIORITIES,
    *,
    data: Path = DATA,
    current: str | None = None,
) -> Inputs:
    sections, documents, cells, demands = {}, {}, {}, {}
    estimator = data / "estimator"
    for term in terms:
        slug = semester_to_slug(term)
        print(f"Reading {term}", flush=True)
        sections[term] = term_sections(
            database_path(term, data),
            term,
            current=term == current,
            xls_index=estimator / "xls" / slug / "index.csv"
            if term == "Spring 2025"
            else None,
        )
        cells[term] = cohorts(term, estimator / "cohorts.csv")
        documents[term] = parse_priorities(
            priorities_dir / f"{slug}.pdf",
            term=term
            if priorities_dir.resolve() == (estimator / "priorities").resolve()
            else None,
            known_majors=set(cells[term].major),
        )
        same = [
            prior
            for prior in documents
            if prior != term and prior.split()[0] == term.split()[0]
        ]
        demands[term] = pools(
            term,
            documents[term],
            cells[term],
            previous=documents[same[-1]] if same else None,
        ).set_index("key")
    return Inputs(sections, documents, cells, demands, estimator / "grades.csv")


# Decision 17 reference measured with these point-in-time inputs. See ticket 02.
POINT_IN_TIME_V5 = {
    "Fall 2026": (
        (0.9848, 0.9667, 0.8958, 0.8372, 0.8337, 0.8368, 0.8419, 0.7783),
        (0.0272, 0.0566, 0.1172, 0.1559, 0.1626, 0.1626, 0.1632, 0.1975),
    ),
    "Spring 2026": (
        (0.9399, 0.9285, 0.8828, 0.8462, 0.8336, 0.8355, 0.8335, 0.8097),
        (0.0422, 0.0777, 0.1219, 0.1579, 0.1655, 0.1642, 0.1666, 0.1793),
    ),
}
BINS = (0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1)


def print_review(inputs: Inputs, term: str) -> None:
    print(f"\n{term} candidate review", flush=True)
    for line in review_candidates(term, inputs.sections, inputs.documents):
        print(line)
    groups = catalog_id_groups(
        inputs.documents.values(), offered=set(inputs.sections[term].course)
    )
    for catalog_id, codes in groups.items():
        print(f"Catalog ID {catalog_id}: {', '.join(codes)}")
    print("End candidate review", flush=True)


def print_scores(
    rows: dict[str, tuple[Sequence[float] | ndarray, Sequence[float] | ndarray]],
) -> None:
    pd = import_module("pandas")

    for metric, index in (("AUC", 0), ("Brier", 1)):
        print(metric)
        values = {
            name: [*stats[index], sum(stats[index]) / len(stats[index])]
            for name, stats in rows.items()
        }
        table = pd.DataFrame.from_dict(values, orient="index", columns=[*SLOTS, "Mean"])
        print(table.to_string(float_format=lambda value: f"{value:.4f}"))


def print_diagnostics(test: DataFrame, predictions: ndarray) -> None:
    pd = import_module("pandas")

    print(
        "Reliability bins (count:mean predicted:full rate), then no eligible demand ahead"
    )
    print(
        "Slot | "
        + " | ".join(f"{lo:g}–{hi:g}" for lo, hi in pairwise(BINS))
        + " | no demand"
    )
    for index, slot in enumerate(SLOTS):
        rows = pd.DataFrame(
            {"predicted": predictions[:, index], "full": test[TARGETS[index]]}
        )
        rows["bin"] = pd.cut(rows.predicted, BINS, include_lowest=True)
        known = rows.dropna(subset=["full"])
        grouped = known.groupby("bin", observed=False).agg(
            count=("full", "size"),
            predicted=("predicted", "mean"),
            full=("full", "mean"),
        )
        no_demand = known[
            test[f"pool_ahead_{slot}"].eq(0).loc[known.index]
            & test.in_prio.eq(1).loc[known.index]
        ]
        parts = [
            f"{count}:{predicted:.3f}:{full:.3f}" if count else "0:—:—"
            for count, predicted, full in grouped.itertuples(index=False, name=None)
        ]
        parts.append(
            f"{len(no_demand)}:{no_demand.predicted.mean():.3f}:{no_demand.full.mean():.3f}"
            if len(no_demand)
            else "0:—:—"
        )
        print(f"{slot} | " + " | ".join(parts))
    print("Calibration by slot (intercept, slope)")
    for slot, (intercept, slope) in zip(
        SLOTS, calibration_diagnostics(test, predictions), strict=True
    ):
        print(f"{slot} | {intercept:.4f} | {slope:.4f}")


def backtest_frames(
    inputs: Inputs, training: Sequence[str], target: str
) -> tuple[DataFrame, DataFrame]:
    pd = import_module("pandas")

    # Reverse-direction training includes a later term. Rebuild its history
    # features without the outcome snapshots of the term being scored.
    train = pd.concat(
        [inputs.frame(term, exclude_history=(target,)) for term in training],
        ignore_index=True,
    )
    return train, inputs.frame(target)


def backtest(priorities_dir: Path) -> None:
    review_available = (
        database_path(BUILD_TERM).is_file()
        and (priorities_dir / f"{semester_to_slug(BUILD_TERM)}.pdf").is_file()
    )
    print(
        f"{MODEL_VERSION}: monotone smoothing, course-grouped per-slot logistic "
        "calibration, then variance-weighted monotone smoothing",
        flush=True,
    )
    print(f"HGB {HGB_SETTINGS}, seeds {SEEDS}", flush=True)
    terms = ["Spring 2025", *BACKTEST_TERMS]
    if review_available:
        terms.append(BUILD_TERM)
    inputs = load_inputs(
        terms, priorities_dir, current=BUILD_TERM if review_available else None
    )
    if review_available:
        print_review(inputs, BUILD_TERM)
    for training, target in (*SPLITS, CHRONOLOGICAL_SPLIT):
        print(f"\n{' + '.join(training)} -> {target}", flush=True)
        train, test = backtest_frames(inputs, training, target)
        rows = {"Copy history": scores(test, copy_history(train, test))}
        if (
            len(training) != 1
            and priorities_dir.resolve() == DEFAULT_PRIORITIES.resolve()
        ):
            rows["v5 point-in-time (before history masking)"] = POINT_IN_TIME_V5[target]
        predictions = predict_all(train, test).final
        rows[MODEL_VERSION] = scores(test, predictions)
        print_scores(rows)
        print_diagnostics(test, predictions)
        print_verdict_table(test, predictions)


def training_terms(target: str) -> list[str]:
    from seatwatch.config import get_settings

    target_key = semester_sort_key(target)
    return sorted(
        {
            term
            for term in ("Spring 2025", *get_settings().semesters)
            if not term.startswith("Summer ")
            and semester_sort_key("Spring 2025") <= semester_sort_key(term) < target_key
        },
        key=semester_sort_key,
    )


def _programs(
    cells: DataFrame, documents: dict[str, CourseRules]
) -> dict[str, list[str]]:
    programs = defaultdict(set)
    for school, major in cells[["school", "major"]].itertuples(index=False, name=None):
        programs[school].add(normalize_major(major))
    for course in documents.values():
        for tier in course.tiers:
            for rule in tier:
                if major := rule["major"]:
                    programs[rule["school"] or "Other"].add(major)
    return {
        school: sorted(majors, key=str.casefold) for school, majors in programs.items()
    }


def _facts(row: Any) -> tuple[list[dict], str, float | None]:
    reasons = []
    history = "new"
    cap_change = None
    for prefix in ("s_", "s2_", "o_"):
        tier = row.get(f"{prefix}tier", 0)
        if not tier:
            continue
        match = "instructor" if tier == 2 else "course"
        predecessor = row[f"history_{prefix}as"]
        precedent = predecessor if isinstance(predecessor, str) else None
        # The diagnostics distinguish same-season instructor matches from the
        # other-season course fallback. The model still uses o_h instructor data.
        history = "equivalent" if precedent else ("course" if prefix == "o_" else match)
        if prefix == "o_":
            break
        full_by = next(
            (
                slot
                for slot in SLOTS
                if row.get(f"history_{prefix}full_{slot}", float("nan")) >= 0.5
            ),
            None,
        )
        history_fact = {
            "code": "history",
            "term": row[f"history_{prefix}term"],
            "match": match,
            "prof": row.instructor if match == "instructor" else "",
            "fullBy": full_by,
        }
        if precedent:
            history_fact["as"] = precedent
        reasons.append(history_fact)
        if prefix == "s_":
            cap_change = float(row.sec_cap_ratio - 1)
            if abs(cap_change) >= 0.1 - 1e-12:
                previous_capacity = round(float(row.s_cap), 2)
                reasons.append(
                    {
                        "code": "seats",
                        "cap": int(row.cap0),
                        "prevCap": int(previous_capacity)
                        if previous_capacity.is_integer()
                        else previous_capacity,
                    }
                )
        break
    else:
        reasons.append(
            {
                "code": "new",
                "dept": row.history_dept,
                "level": int(row.history_level) * 100
                if isfinite(row.history_level)
                else None,
            }
        )
    if row.p_R2 >= 0.5:
        reasons.append(
            {"code": "popular", "prof": row.instructor, "share": round(row.p_R2, 2)}
        )
    compact_reasons = [
        {
            key: value
            for key, value in reason.items()
            if value is not None and value != ""
        }
        for reason in reasons
    ]
    return compact_reasons, history, cap_change


def forecast_paths(data: Path, term: str) -> tuple[Path, Path]:
    slug = semester_to_slug(term)
    directory = data / "forecasts"
    return directory / f"{slug}.json", directory / f"{slug}.diagnostics.csv"


def require_new_output(paths: tuple[Path, Path], *, replace: bool) -> None:
    if not replace and (
        existing := next((path for path in paths if path.exists()), None)
    ):
        raise FileExistsError(f"{existing} already exists. Use --replace to rebuild.")


def write_forecast(
    term: str,
    test: DataFrame,
    predictions: Predictions,
    documents: dict[str, CourseRules],
    cells: DataFrame,
    paths: tuple[Path, Path],
    *,
    replace: bool,
) -> None:
    import csv

    require_new_output(paths, replace=replace)
    courses: dict[str, dict] = {}
    diagnostics = io.StringIO()
    writer = csv.writer(diagnostics)
    writer.writerow(
        (
            "course",
            "section",
            "slot",
            "raw",
            "calibrated",
            "p_full",
            "history",
            "cap_change",
            "list_changed",
        )
    )
    for index, (_, row) in enumerate(test.iterrows()):
        final = predictions.final[index]
        if not all(isfinite(value) for value in final):
            continue
        code = row.course
        rule = documents.get(code) or documents.get(row.key)
        changed = bool(row.list_changed) if isfinite(row.list_changed) else False
        if code not in courses:
            counts = [
                round(row[col]) if isfinite(row[col]) else 0 for col in POOL_COLUMNS
            ]
            courses[code] = {
                "permission": rule.permission if rule else False,
                "p1": counts[:4],
                "p2": counts[4:],
                "changed": changed,
                "sections": {},
            }
        reasons, history, cap_change = _facts(row)
        courses[code]["sections"][row.sec] = {
            "p": [round(float(value), 2) for value in final],
            "reasons": reasons,
        }
        for column, slot in enumerate(SLOTS):
            writer.writerow(
                (
                    code,
                    row.sec,
                    slot,
                    f"{predictions.raw[index, column]:.8f}",
                    f"{predictions.calibrated[index, column]:.8f}",
                    f"{final[column]:.8f}",
                    history,
                    f"{cap_change:.8f}" if cap_change is not None else "",
                    int(changed),
                )
            )
    payload = {
        "schemaVersion": 1,
        "semester": term,
        "builtAt": datetime.now(get_timezone()).isoformat(timespec="seconds"),
        "model": MODEL_VERSION,
        "slots": SLOTS,
        "programs": _programs(cells, documents),
        "courses": courses,
    }
    encoded = json.dumps(
        payload,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
        allow_nan=False,
    ).encode()
    json_path, csv_path = paths
    json_path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=json_path.parent) as directory:
        staged_json = Path(directory) / json_path.name
        staged_csv = Path(directory) / csv_path.name
        staged_json.write_bytes(encoded)
        staged_csv.write_text(diagnostics.getvalue(), encoding="utf-8")
        if replace:
            staged_csv.replace(csv_path)
            staged_json.replace(json_path)
        else:
            csv_path.hardlink_to(staged_csv)
            try:
                json_path.hardlink_to(staged_json)
            except OSError:
                csv_path.unlink()
                raise
    for path in paths:
        print(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path}")


def build(term: str, priorities_dir: Path, *, replace: bool, data: Path = DATA) -> None:
    pd = import_module("pandas")

    prior = training_terms(term)
    if len(prior) < 2 or term.startswith("Summer "):
        raise ValueError(
            f"{term}: need a regular semester with at least two earlier regular terms"
        )
    paths = forecast_paths(data, term)
    require_new_output(paths, replace=replace)
    inputs = load_inputs([*prior, term], priorities_dir, data=data, current=term)
    print_review(inputs, term)
    frames = [inputs.frame(earlier) for earlier in prior[1:]]
    complete = [frame for frame in frames if frame[list(TARGETS)].notna().all().all()]
    if not complete:
        raise ValueError(f"{term}: no complete training terms")
    test = inputs.frame(term)
    predictions = predict_all(pd.concat(complete, ignore_index=True), test)
    write_forecast(
        term,
        test,
        predictions,
        inputs.documents[term],
        inputs.cells[term],
        paths,
        replace=replace,
    )


def add_commands(parser: ArgumentParser) -> None:
    commands = parser.add_subparsers(dest="forecast_command", required=True)
    test_parser = commands.add_parser("backtest", help="Evaluate historical forecasts")
    build_parser = commands.add_parser(
        "build", help="Build the pre-registration forecast"
    )
    build_parser.add_argument("--semester", required=True)
    build_parser.add_argument(
        "--replace", action="store_true", help="Replace existing forecast files"
    )
    for subparser in (test_parser, build_parser):
        subparser.add_argument(
            "--priorities-dir",
            type=Path,
            default=DEFAULT_PRIORITIES,
            help="Directory of <semester-slug>.pdf files (default: data/estimator/priorities)",
        )


def run_command(args: Namespace) -> int:
    try:
        if args.forecast_command == "backtest":
            backtest(args.priorities_dir)
        else:
            build(args.semester, args.priorities_dir, replace=args.replace)
    except ModuleNotFoundError as error:
        print(f"Missing {error.name}; run with uv run --group forecast")
        return 1
    except (OSError, ValueError, sqlite3.Error) as error:
        print(error)
        return 1
    return 0
