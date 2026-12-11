"""Pre-registration features from section history, priority rules and census pools."""

from __future__ import annotations

import re
from datetime import date
from importlib import import_module
from math import nan
from typing import TYPE_CHECKING, Any

from seatwatch.priorities.rules import course_aliases, resolve_course_code
from seatwatch.website.config import semester_sort_key

from .equivalents import history_codes, section_type
from .labels import HISTORY_LABELS, OPENING, SLOTS, TARGETS, slot_times
from .pools import first_tier

if TYPE_CHECKING:
    from collections.abc import Collection, Mapping
    from pathlib import Path

    DataFrame = Any
    Series = Any

    from .priorities import CourseRules

PRIORITY_FEATURES = (
    "has_prereq",
    "n_prereq",
    "max_prereq_level",
    "has_coreq",
    "has_antireq",
    "permission",
    "p1_n",
    "p1_school_only",
    "tiers_open",
)
POOL_COLUMNS = [f"p{tier}_y{year}" for tier in (1, 2) for year in range(1, 5)]
AHEAD_COLUMNS = [
    *(f"p1_y{year}" for year in range(4, 0, -1)),
    *(f"p2_y{year}" for year in range(4, 0, -1)),
]
FILL_HISTORY = ("s_h_fill_", "s_c_fill_", "o_h_fill_", "s_proj_crs_")
EB_LABELS = {
    "R1Y3": "full_P1 Y3",
    "R1Y2": "full_P1 Y2",
    "R1Y1": "full_P1 Y1",
    "R2Y4": "full_P2 Y4+",
    "ALL": "full_P3",
}


def course_keys(courses: Collection[str]) -> dict[str, str]:
    keys = {
        course.split("/")[0].strip(): course.split("/")[0].strip() for course in courses
    }
    for course in courses:
        key, *aliases = (part.strip() for part in course.split("/"))
        for alias in aliases:
            keys.setdefault(alias, key)
    return keys


def history_keys(
    courses: Series, target: str, past: str, available: Collection[str]
) -> Series:
    keys = course_keys(available)
    result = {}
    for course in courses.unique():
        codes, _ = history_codes(course, target, past)
        result[course] = next((keys[code] for code in codes if code in keys), None)
    return courses.map(result)


def history(target: DataFrame, past: DataFrame, prefix: str) -> DataFrame:
    pd = import_module("pandas")

    target_term, past_term = target.term.iloc[0], past.term.iloc[0]
    keys = history_keys(target.course, target_term, past_term, past.course.unique())
    groups = dict(tuple(past.groupby(["key", "typ"])))
    records = []
    for (_, row), key in zip(target.iterrows(), keys, strict=True):
        group = groups.get((key, row.typ))
        matched = (
            group[group.prof == row.prof] if group is not None and row.prof else None
        )
        instructor = matched is not None and not matched.empty
        source = matched if instructor else group
        record = {
            f"{prefix}tier": 2 if instructor else int(group is not None),
            f"{prefix}cap": source.cap0.mean() if source is not None else nan,
            f"{prefix}course_cap": group.cap0.sum() if group is not None else nan,
        }
        for label in HISTORY_LABELS:
            record[f"{prefix}h_{label}"] = (
                source[label].mean() if source is not None else nan
            )
            record[f"{prefix}c_{label}"] = (
                group[label].mean() if group is not None else nan
            )
        for label in TARGETS:
            record[f"history_{prefix}{label}"] = record[f"{prefix}h_{label}"]
        if prefix != "s2_":
            for slot in SLOTS:
                fill = f"fill_{slot}"
                record[f"{prefix}h_{fill}"] = (
                    source[fill].mean() if source is not None else nan
                )
                if prefix == "s_":
                    record[f"s_c_{fill}"] = (
                        group[fill].mean() if group is not None else nan
                    )
                    record[f"s_proj_crs_{slot}"] = (
                        (group[fill] * group.cap0).sum(min_count=1)
                        if group is not None
                        else nan
                    )
        predecessor = history_codes(row.course, target_term, past_term)[1]
        record[f"history_{prefix}as"] = predecessor if source is not None else None
        record[f"history_{prefix}term"] = past_term
        records.append(record)
    return pd.DataFrame(records, index=target.index)


def review_candidates(
    target: str,
    sections: Mapping[str, DataFrame],
    documents: Mapping[str, Mapping[str, CourseRules]],
) -> list[str]:
    from collections import defaultdict

    current = sections[target].loc[~sections[target].late_added]
    capacities = current.groupby("course").cap0.sum()
    comparisons = []
    types = defaultdict(set)
    missing = []
    indices = {
        term: course_keys(frame.course.unique())
        for term, frame in sections.items()
        if semester_sort_key(term) < semester_sort_key(target)
    }
    past_sections = {
        term: dict(tuple(sections[term].groupby("key"))) for term in indices
    }
    aliases = {term: course_aliases(doc.keys()) for term, doc in documents.items()}
    for course_key, offered in current.groupby("course"):
        course = str(course_key)
        seats = int(capacities[course])
        current_code = resolve_course_code(course, aliases[target])
        previous = (
            documents[target].get(current_code) if current_code is not None else None
        )
        historical_types = set()
        for term, index in indices.items():
            codes, _ = history_codes(course, target, term)
            key = next((index[code] for code in codes if code in index), None)
            if key is None:
                continue
            earlier = past_sections[term][key]
            historical_types.update(earlier.typ.map(section_type))
            old_seats = int(earlier.cap0.sum())
            if max(seats, old_seats) > 3 * min(seats, old_seats):
                comparisons.append(
                    f"{course} vs {term} {key}: seats {old_seats} -> {seats}"
                )
            old_code = priority_history_code(course, target, term, aliases[term])
            older = documents[term].get(old_code) if old_code is not None else None
            if previous is not None and older is not None:
                old_sig, new_sig = tier_kind(older), tier_kind(previous)
                if old_sig != new_sig:
                    comparisons.append(
                        f"{course} vs {term} {key}: first tier {old_sig} -> {new_sig}"
                    )
        if historical_types:
            for typ in offered.typ.unique():
                if section_type(typ) not in historical_types:
                    types[course].add(typ)
        else:
            missing.append((seats, course))
    return [
        *comparisons,
        *(
            f"{course}: no history for {', '.join(sorted(kinds))}"
            for course, kinds in sorted(types.items())
        ),
        *(
            f"{course}: no course history ({seats} seats)"
            for seats, course in sorted(missing, key=lambda row: (-row[0], row[1]))
        ),
    ]


def tier_kind(rule: CourseRules) -> tuple[list[int], list[str]]:
    return (
        sorted({item["year"] for item in rule.tiers[0] if item["year"] is not None}),
        sorted({"major" if item["major"] else "school" for item in rule.tiers[0]}),
    )


def priority_history_code(
    course: str, target: str, previous: str, aliases: Mapping[str, str]
) -> str | None:
    codes, _ = history_codes(course, target, previous)
    return resolve_course_code("/".join(codes), aliases) if codes else None


def features(
    target: str,
    sections: Mapping[str, DataFrame],
    documents: Mapping[str, Mapping[str, CourseRules]],
    demands: Mapping[str, DataFrame],
) -> DataFrame:
    np = import_module("numpy")
    pd = import_module("pandas")

    normalized = {
        term: section_frame.assign(typ=section_frame.typ.map(section_type))
        for term, section_frame in sections.items()
    }
    frame = normalized[target].copy()
    prior = [
        term for term in sections if semester_sort_key(term) < semester_sort_key(target)
    ]
    same = [term for term in prior if term.split()[0] == target.split()[0]]
    other = [term for term in prior if term not in same]
    if same:
        frame = frame.join(history(frame, normalized[same[-1]], "s_"))
    if len(same) > 1:
        older = history(frame, normalized[same[-2]], "s2_")
        frame = frame.join(
            older[
                [
                    "s2_tier",
                    "s2_h_full_P1 Y1",
                    "s2_h_full_P2 Y4+",
                    "s2_h_full_P3",
                    "history_s2_as",
                    "history_s2_term",
                    *(f"history_s2_{label}" for label in TARGETS),
                ]
            ]
        )
    if other:
        prior_season = history(frame, normalized[other[-1]], "o_")
        frame = frame.join(
            prior_season[
                [
                    "o_tier",
                    "history_o_as",
                    "history_o_term",
                    *(f"o_h_{label}" for label in TARGETS),
                    *(f"history_o_{label}" for label in TARGETS),
                    *(f"o_h_fill_{slot}" for slot in SLOTS),
                    "o_c_full_P2 Y4+",
                    "o_c_full_P3",
                ]
            ]
        )

    by_type = frame.loc[~frame.late_added].groupby(["key", "typ"])
    type_capacity = by_type.cap0.sum()
    frame = frame.join(type_capacity.rename("t_cap"), on=["key", "typ"])
    frame = frame.join(by_type.size().rename("t_n"), on=["key", "typ"])
    course_types = type_capacity.groupby(level="key").agg(
        course_min_type_cap="min", course_n_types="size"
    )
    frame = frame.join(course_types, on="key")
    frame["cap_share"] = frame.cap0 / frame.t_cap
    frame["is_tiny_cap"] = frame.cap0.le(5).astype(float)
    frame["cap_vs_limiting"] = frame.t_cap / frame.course_min_type_cap
    if same:
        frame["cap_ratio"] = frame.t_cap / frame.s_course_cap
        frame["sec_cap_ratio"] = frame.cap0 / frame.s_cap
        for slot in SLOTS:
            column = f"s_proj_crs_{slot}"
            frame[column] = (frame[column] / frame.t_cap).clip(upper=1.5)

    past = pd.concat([normalized[term] for term in prior], ignore_index=True)
    base_rates = past[list(EB_LABELS.values())].mean()
    past = past[past.prof != ""].copy()
    by_class = past.groupby(["term", "key", "typ"])
    for label in ("full_P1 Y1", "full_P2 Y4+", "full_P3"):
        past[f"rel_{label}"] = past[label] - by_class[label].transform("mean")
    popularity = past.groupby("prof").agg(
        p_R1Y1=("full_P1 Y1", "mean"),
        p_R2=("full_P2 Y4+", "mean"),
        p_ALL=("full_P3", "mean"),
        p_rel_R1Y1=("rel_full_P1 Y1", "mean"),
        p_rel_ALL=("rel_full_P3", "mean"),
        p_grew=("cap_grew", "mean"),
        p_n=("sec", "size"),
        p_courses=("key", "nunique"),
    )
    frame = frame.join(popularity, on="prof")
    by_prof = past.groupby("prof")
    for name, label in EB_LABELS.items():
        prior_rate = base_rates[label]
        totals = by_prof[label].sum()
        counts = by_prof[label].count()
        smoothed = (totals + 5 * prior_rate) / (counts + 5)
        column = f"eb_p_{name}"
        frame[column] = frame.prof.map(smoothed).fillna(prior_rate)
        if name in ("R1Y1", "R2Y4", "ALL"):
            mean = frame.loc[~frame.late_added].groupby("key")[column].mean()
            frame[f"rel_cur_{column}"] = frame[column] - frame.key.map(mean)
    frame["p_new_course"] = True
    for term in prior:
        keys = history_keys(frame.course, target, term, sections[term].course.unique())
        known = past[past.term == term].set_index(["prof", "key"]).index
        frame["p_new_course"] &= ~pd.MultiIndex.from_arrays([frame.prof, keys]).isin(
            known
        )

    reference_term = (same or prior)[-1]
    ref = normalized[reference_term]
    precedent = history_keys(frame.course, target, reference_term, ref.course.unique())
    precedent = precedent.fillna(
        frame.course.map(
            lambda course: next(
                iter(history_codes(course, target, reference_term)[0]), course
            )
        )
    )
    frame["history_dept"] = precedent.str.split().str[0]
    frame["history_level"] = pd.to_numeric(
        precedent.str.extract(r"(\d)")[0], errors="coerce"
    )
    frame = frame.join(
        ref.groupby(["dept", "level"]).agg(
            dl_R1Y1=("full_P1 Y1", "mean"),
            dl_R2=("full_P2 Y4+", "mean"),
            dl_ALL=("full_P3", "mean"),
            dl_grew=("cap_grew", "mean"),
        ),
        on=["history_dept", "history_level"],
    )
    frame = frame.join(
        ref.groupby("dept").agg(d_ALL=("full_P3", "mean")), on="history_dept"
    )

    rules = documents[target]
    aliases = course_aliases(rules.keys())
    resolved = {
        code: resolve_course_code(code, aliases) for code in frame.course.unique()
    }
    frame["priority_code"] = frame.course.map(resolved)
    for col in PRIORITY_FEATURES:
        frame[col] = frame.priority_code.map(
            {key: getattr(rule, col) for key, rule in rules.items()}
        ).astype(float)
    frame["in_prio"] = frame.priority_code.notna().astype(float)
    frame["is_L"] = frame.typ.eq("L").astype(float)
    frame["season_fall"] = float(target.startswith("Fall "))
    frame = frame.join(demands[target].drop(columns="term"), on="priority_code")
    frame["pool1_per_seat"] = frame.pool1 / frame.t_cap
    if same:
        previous = same[-1]
        previous_rules = documents[previous]
        previous_aliases = course_aliases(previous_rules.keys())
        old_codes = {
            code: priority_history_code(code, target, previous, previous_aliases)
            for code in resolved
        }
        keys = frame.course.map(old_codes)
        previous_pools = demands[previous][["pool1", "pool12"]].add_prefix("prev_")
        frame = frame.join(previous_pools.reindex(keys).set_axis(frame.index))
        fingerprints = {key: first_tier(rule) for key, rule in rules.items()}
        old_fingerprints = {
            key: first_tier(rule) for key, rule in previous_rules.items()
        }
        frame["list_changed"] = [
            float(fingerprints[key] != old_fingerprints[old_key])
            if key in fingerprints and old_key in old_fingerprints
            else nan
            for key, old_key in zip(frame.priority_code, keys, strict=True)
        ]
        frame["g_pool1"] = np.log((frame.pool1 + 10) / (frame.prev_pool1 + 10))
        frame["g_pool12"] = np.log((frame.pool12 + 10) / (frame.prev_pool12 + 10))
        frame["g_cap"] = np.log(frame.t_cap / frame.s_course_cap)
        frame["mismatch1"] = frame.g_pool1 - frame.g_cap
        frame["mismatch12"] = frame.g_pool12 - frame.g_cap
    for count, slot in enumerate(SLOTS, start=1):
        frame[f"pool_step_{slot}"] = frame[AHEAD_COLUMNS[count - 1]]
        frame[f"pool_ahead_{slot}"] = (
            frame[AHEAD_COLUMNS[:count]].sum(axis=1, min_count=count) / frame.t_cap
        )
    return frame


def model_columns(columns: list[str], slot: str) -> list[str]:
    prefixes = (
        "s_",
        "s2_",
        "o_",
        "p_",
        "dl_",
        "d_",
        "g_",
        "pool",
        "prev_pool",
        "mismatch",
        "list_changed",
        "eb_p_",
        "rel_cur_eb_p_",
    )
    extra = {
        *(set(PRIORITY_FEATURES) - {"n_prereq", "max_prereq_level"}),
        "cap_ratio",
        "sec_cap_ratio",
        "cap0",
        "t_n",
        "t_cap",
        "pre_cap_change",
        "level",
        "cap_share",
        "is_tiny_cap",
        "course_min_type_cap",
        "cap_vs_limiting",
        "course_n_types",
        "in_prio",
        "is_L",
        "season_fall",
    }
    slot_history = {f"{prefix}{slot}" for prefix in FILL_HISTORY}
    return sorted(
        col
        for col in columns
        if col in extra
        or col in slot_history
        or (col.startswith(prefixes) and not col.startswith(FILL_HISTORY))
    )


def grade_publication(term: str) -> date | None:
    match = re.fullmatch(r"(FA|SP)([0-9]{4})", term)
    if match is None:
        return None
    season, year = match.groups()
    return date(int(year) + 1, 2, 10) if season == "FA" else date(int(year), 7, 30)


def with_grades(
    frame: DataFrame,
    term: str,
    grades_path: Path,
    *,
    exclude_history: Collection[str] = (),
) -> DataFrame:

    pd = import_module("pandas")

    from seatwatch.data.instructor_normalization import instructor_identity

    def grade_identity(name: str) -> str:
        return "".join(sorted(name.replace(" ", "")))

    opening = slot_times(term)[OPENING].date()
    excluded = {name[:2].upper() + name[-4:] for name in exclude_history}
    grades = pd.read_csv(grades_path)
    available = [
        code
        for code in grades.term.dropna().unique()
        if code not in excluded
        and (published := grade_publication(code)) is not None
        and published < opening
    ]
    grades = grades[grades.term.isin(available)].copy()
    grades["pk"] = (
        grades.faculty.fillna("").map(instructor_identity).map(grade_identity)
    )
    grades["key"] = grades.course_code.str.split("/").str[0].str.strip()
    grades["fw"] = (grades.pct_F.fillna(0) + grades.pct_W_AW.fillna(0)) / 100
    by_offering = grades.groupby(["term", "key"]).avg_gpa
    grades["gpa_rel"] = grades.avg_gpa - by_offering.transform("mean")
    multiple = by_offering.transform("size") >= 2
    instructor_grades = (
        grades[multiple & grades.pk.ne("")]
        .groupby("pk")
        .agg(g_rel=("gpa_rel", "mean"), g_n=("section", "size"))
    )
    course_grades = grades.groupby("key").agg(
        g_course_gpa=("avg_gpa", "mean"), g_course_fw=("fw", "mean")
    )
    return frame.join(
        instructor_grades.reindex(frame.prof.map(grade_identity)).set_axis(frame.index)
    ).join(course_grades, on="key")
