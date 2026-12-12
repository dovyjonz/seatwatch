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
from seatwatch.priorities.rules import (
    combined_course_rules,
    normalize_major,
    tiers_digest,
)
from seatwatch.website.config import semester_sort_key, semester_to_slug

from .features import POOL_COLUMNS, features, review_candidates, with_grades
from .labels import SLOTS, TARGETS, term_sections
from .live_training import (
    OFFSETS,
    SHIPPING_OFFSET,
    compare_offsets,
    compare_research_hgb,
    evaluate_live,
    fit_live_models,
    historical_live_rows,
    print_live_table,
)
from .model import (
    HGB_SETTINGS,
    MODEL_VERSION,
    SEEDS,
    bootstrap_improvements,
    calibration_diagnostics,
    copy_history,
    fills_by_hits,
    predict_all,
    scores,
)
from .pools import cohorts, pools
from .priorities import CourseRules, catalog_id_groups, parse_priorities
from .read import forecast_path
from .verdicts import (
    USUALLY_FILLS_BY,
    VERDICT_THRESHOLDS,
    percentage,
    print_verdict_table,
)

if TYPE_CHECKING:
    from argparse import ArgumentParser, Namespace
    from collections.abc import Collection, Sequence
    from typing import Any

    ndarray = Any

    from .live_training import Coefficients, PairResult, SlotPair
    from .model import Predictions

    DataFrame = Any

DATA = Path("data")
DEFAULT_PRIORITIES = DATA / "estimator" / "priorities"
DEFAULT_V7_BASELINE = DATA / "estimator" / "v7-backtest.csv"
UNLISTED_TIERS_DIGEST = tiers_digest(combined_course_rules({}, None))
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

    def frame(
        self,
        term: str,
        *,
        exclude_history: Collection[str] = (),
        training: bool = False,
    ) -> DataFrame:
        sections = {
            name: frame
            for name, frame in self.sections.items()
            if name not in exclude_history
        }
        frame = features(term, sections, self.documents, self.demands)
        if not training:
            frame = frame.loc[~frame.late_added]
        return with_grades(frame, term, self.grades, exclude_history=exclude_history)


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
        [
            inputs.frame(term, exclude_history=(target,), training=True)
            for term in training
        ],
        ignore_index=True,
    )
    return train, inputs.frame(target)


def reference_predictions(reference: DataFrame, split: str, test: DataFrame) -> ndarray:
    np = import_module("numpy")

    identity = ["course", "sec"]
    baseline = reference.loc[reference.split.eq(split)].set_index(identity)
    actual = test.set_index(identity)
    if (
        not baseline.index.is_unique
        or not actual.index.is_unique
        or len(actual) != len(baseline)
        or not actual.index.isin(baseline.index).all()
    ):
        raise ValueError(
            f"{split}: v7 baseline does not match the clean section population"
        )
    baseline = baseline.reindex(actual.index)
    if not np.array_equal(
        baseline[list(TARGETS)].to_numpy(),
        actual[list(TARGETS)].to_numpy(),
        equal_nan=True,
    ):
        raise ValueError(f"{split}: v7 baseline does not match the clean labels")
    probabilities = baseline[[f"p_{slot}" for slot in SLOTS]].to_numpy(float)
    if not np.all((probabilities >= 0) & (probabilities <= 1)):
        raise ValueError(f"{split}: invalid v7 baseline probabilities")
    return probabilities


def print_reference_comparison(
    test: DataFrame,
    baseline: ndarray,
    forecast: ndarray,
    baseline_scores: tuple[ndarray, ndarray],
    forecast_scores: tuple[ndarray, ndarray],
) -> None:
    (brier_low, brier_high), (auc_low, auc_high) = bootstrap_improvements(
        test, baseline, forecast
    )
    old_auc, old_brier = baseline_scores
    new_auc, new_brier = forecast_scores
    print("Paired course bootstrap (2,000 draws, 5%–95%, positive favors v8)")
    print(
        f"Brier improvement {old_brier.mean() - new_brier.mean():+.4f} [{brier_low:+.4f}, {brier_high:+.4f}]"
    )
    print(
        f"AUC improvement {new_auc.mean() - old_auc.mean():+.4f} [{auc_low:+.4f}, {auc_high:+.4f}]"
    )
    print(
        f"Usually fills by at {USUALLY_FILLS_BY:g} | Predicted fills | Full at slot | Exact first full slot"
    )
    for name, probabilities in (
        ("Grade-masked v7", baseline),
        (MODEL_VERSION, forecast),
    ):
        total, full, exact = fills_by_hits(test, probabilities, USUALLY_FILLS_BY)
        print(
            f"{name} | {total} | {full}/{total} ({percentage(full, total)}) | {exact}/{total} ({percentage(exact, total)})"
        )


def backtest(priorities_dir: Path, baseline_path: Path | None = None) -> None:
    pd = import_module("pandas")
    if baseline_path is None and DEFAULT_V7_BASELINE.is_file():
        baseline_path = DEFAULT_V7_BASELINE
    reference = (
        pd.read_csv(baseline_path, dtype={"sec": str}) if baseline_path else None
    )
    if reference is None:
        print(
            f"Paired v7 comparison requires {DEFAULT_V7_BASELINE} or --v7-baseline.",
            flush=True,
        )
    review_available = (
        database_path(BUILD_TERM).is_file()
        and (priorities_dir / f"{semester_to_slug(BUILD_TERM)}.pdf").is_file()
    )
    print(
        f"{MODEL_VERSION}: monotone smoothing, course-grouped per-slot logistic "
        "calibration, variance-weighted monotone smoothing, then empty-step damping",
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
    live_rows = historical_live_rows(
        {term: database_path(term) for term in BACKTEST_TERMS}, OFFSETS
    )
    live_directions: dict[str, dict[SlotPair, PairResult]] = {}
    for training, target in (*SPLITS, CHRONOLOGICAL_SPLIT):
        split = "+".join(training) + " -> " + target
        print(f"\n{split}", flush=True)
        train, test = backtest_frames(inputs, training, target)
        rows = {"Copy history": scores(test, copy_history(train, test))}
        baseline = (
            reference_predictions(reference, split, test)
            if reference is not None
            else None
        )
        if baseline is not None:
            rows["Grade-masked v7"] = scores(test, baseline)
        independent = (training, target) in SPLITS
        estimates = predict_all(train, test, include_training_oof=independent)
        predictions = estimates.final
        rows[MODEL_VERSION] = scores(test, predictions)
        print_scores(rows)
        if baseline is not None:
            print_reference_comparison(
                test,
                baseline,
                predictions,
                rows["Grade-masked v7"],
                rows[MODEL_VERSION],
            )
        print_diagnostics(test, predictions)
        print_verdict_table(test, predictions)
        if independent:
            live_directions[target] = evaluate_live(
                train, test, estimates, live_rows[SHIPPING_OFFSET]
            )
            compare_offsets(train, test, estimates, live_rows)
            compare_research_hgb(train, test, estimates, live_rows[0])
    print_live_table(live_directions)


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
    if row.p_n >= 2 and row.p_R2 >= 0.5:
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
    path = forecast_path(data, semester_to_slug(term))
    return path, path.with_suffix(".diagnostics.csv")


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
    live: Coefficients | None = None,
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
            "pre_damped",
        )
    )
    for index, (_, row) in enumerate(test.iterrows()):
        final = predictions.final[index]
        if not all(isfinite(value) for value in final):
            continue
        code = row.course
        rule = documents.get(row.priority_code)
        changed = bool(row.list_changed) if isfinite(row.list_changed) else False
        if code not in courses:
            counts = [
                round(row[col]) if isfinite(row[col]) else 0 for col in POOL_COLUMNS
            ]
            courses[code] = {
                "permission": rule.permission if rule else False,
                "tiersDigest": rule.tiers_digest if rule else UNLISTED_TIERS_DIGEST,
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
                    f"{predictions.pre_damped[index, column]:.8f}",
                )
            )
    payload = {
        "schemaVersion": 1,
        "semester": term,
        "builtAt": datetime.now(get_timezone()).isoformat(timespec="seconds"),
        "model": MODEL_VERSION,
        "thresholds": {
            **{
                str(number): thresholds
                for number, thresholds in VERDICT_THRESHOLDS.items()
            },
            "fillsBy": USUALLY_FILLS_BY,
        },
        "slots": SLOTS,
        "programs": _programs(cells, documents),
        "courses": courses,
        "live": live or {},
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
    frames = [inputs.frame(earlier, training=True) for earlier in prior[1:]]
    complete = [frame for frame in frames if frame[list(TARGETS)].notna().all().all()]
    if not complete:
        raise ValueError(f"{term}: no complete training terms")
    test = inputs.frame(term)
    train = pd.concat(complete, ignore_index=True)
    complete_terms = set(train.term)
    live = {}
    if complete_terms.issuperset(BACKTEST_TERMS):
        rows = historical_live_rows(
            {earlier: database_path(earlier, data) for earlier in complete_terms},
            (SHIPPING_OFFSET,),
        )[SHIPPING_OFFSET]
        directions = {}
        for training, target in SPLITS:
            split_train, split_test = backtest_frames(inputs, training, target)
            split = predict_all(split_train, split_test, include_training_oof=True)
            directions[target] = evaluate_live(split_train, split_test, split, rows)
        approved = print_live_table(directions)
        predictions = predict_all(train, test, include_training_oof=bool(approved))
        live = fit_live_models(train, predictions.training_oof, rows, approved)
    else:
        predictions = predict_all(train, test)
    write_forecast(
        term,
        test,
        predictions,
        inputs.documents[term],
        inputs.cells[term],
        paths,
        replace=replace,
        live=live,
    )


def add_commands(parser: ArgumentParser) -> None:
    commands = parser.add_subparsers(dest="forecast_command", required=True)
    test_parser = commands.add_parser("backtest", help="Evaluate historical forecasts")
    test_parser.add_argument(
        "--v7-baseline",
        type=Path,
        help=f"Grade-masked v7 prediction CSV (default if present: {DEFAULT_V7_BASELINE})",
    )
    build_parser = commands.add_parser(
        "build", help="Build the pre-registration forecast"
    )
    build_parser.add_argument("--semester", required=True)
    build_parser.add_argument(
        "--replace", action="store_true", help="Replace existing forecast files"
    )
    live_parser = commands.add_parser(
        "live", help="Update forecasts during registration"
    )
    live_parser.add_argument("--semester", required=True)
    show_parser = commands.add_parser(
        "show", help="Show section forecasts for a student"
    )
    show_parser.add_argument("--semester", required=True)
    show_parser.add_argument("--year", type=int, choices=range(1, 7), required=True)
    show_parser.add_argument("--school")
    show_parser.add_argument("--major")
    show_parser.add_argument("--course")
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
            backtest(args.priorities_dir, args.v7_baseline)
        elif args.forecast_command == "live":
            from .live import run_live

            run_live(args.semester.strip())
        elif args.forecast_command == "show":
            from .show import show

            show(args)
        else:
            build(args.semester, args.priorities_dir, replace=args.replace)
    except ModuleNotFoundError as error:
        print(f"Missing {error.name}; run with uv run --group forecast")
        return 1
    except (OSError, ValueError, sqlite3.Error) as error:
        print(error)
        return 1
    return 0
