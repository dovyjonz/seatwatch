"""Pre-registration features from section history, priority rules and census pools."""

from __future__ import annotations

from importlib import import_module
from math import nan
from typing import TYPE_CHECKING, Any

from seatwatch.website.config import semester_sort_key

from .equivalents import history_codes, section_type
from .labels import HISTORY_LABELS, SLOTS, TARGETS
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

    current = sections[target]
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
    rules = {term: rules_by_key(doc) for term, doc in documents.items()}
    for course_key, offered in current.groupby("course"):
        course = str(course_key)
        seats = int(capacities[course])
        previous = rules[target].get(course.split("/")[0])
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
            older = rules[term].get(key)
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


def rules_by_key(rules: Mapping[str, CourseRules]) -> dict[str, CourseRules]:
    by_key: dict[str, CourseRules] = {}
    for code, rule in rules.items():
        by_key.setdefault(code.split("/")[0].strip(), rule)
    return by_key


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
                    *(f"o_h_{label}" for label in TARGETS),
                    "o_c_full_P2 Y4+",
                    "o_c_full_P3",
                ]
            ]
        )

    by_type = frame.groupby(["key", "typ"])
    frame["t_n"] = by_type.sec.transform("size")
    frame["t_cap"] = by_type.cap0.transform("sum")
    if same:
        frame["cap_ratio"] = frame.t_cap / frame.s_course_cap
        frame["sec_cap_ratio"] = frame.cap0 / frame.s_cap

    past = pd.concat([normalized[term] for term in prior], ignore_index=True)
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

    rules = rules_by_key(documents[target])
    for col in PRIORITY_FEATURES:
        frame[col] = frame.key.map(
            {key: getattr(rule, col) for key, rule in rules.items()}
        ).astype(float)
    frame["in_prio"] = frame.key.isin(rules).astype(float)
    frame["is_L"] = frame.typ.eq("L").astype(float)
    frame["season_fall"] = float(target.startswith("Fall "))
    frame = frame.join(demands[target].drop(columns="term"), on="key")
    frame["p1_pool_per_seat"] = frame.p1_pool / frame.t_cap
    frame["pool1_per_seat"] = frame.pool1 / frame.t_cap
    if same:
        previous = same[-1]
        keys = history_keys(frame.course, target, previous, list(documents[previous]))
        previous_pools = demands[previous][["pool1", "pool12"]].add_prefix("prev_")
        frame = frame.join(previous_pools.reindex(keys).set_axis(frame.index))
        previous_rules = rules_by_key(documents[previous])
        fingerprints = {key: first_tier(rule) for key, rule in rules.items()}
        old_fingerprints = {
            key: first_tier(rule) for key, rule in previous_rules.items()
        }
        frame["list_changed"] = [
            float(fingerprints[key] != old_fingerprints[old_key])
            if key in fingerprints and old_key in old_fingerprints
            else nan
            for key, old_key in zip(frame.key, keys, strict=True)
        ]
        frame["g_pool1"] = np.log((frame.pool1 + 10) / (frame.prev_pool1 + 10))
        frame["g_pool12"] = np.log((frame.pool12 + 10) / (frame.prev_pool12 + 10))
        frame["g_cap"] = np.log(frame.t_cap / frame.s_course_cap)
        frame["mismatch1"] = frame.g_pool1 - frame.g_cap
        frame["mismatch12"] = frame.g_pool12 - frame.g_cap
    for count, slot in enumerate(SLOTS, start=1):
        frame[f"pool_ahead_{slot}"] = (
            frame[AHEAD_COLUMNS[:count]].sum(axis=1) / frame.t_cap
        )
    return frame


def model_columns(columns: list[str]) -> list[str]:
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
    )
    extra = {
        *PRIORITY_FEATURES,
        "cap_ratio",
        "sec_cap_ratio",
        "cap0",
        "t_n",
        "t_cap",
        "pre_cap_change",
        "late_added",
        "days_listed",
        "level",
        "p1_pool",
        "p1_pool_per_seat",
        "in_prio",
        "is_L",
        "season_fall",
    }
    return sorted(col for col in columns if col.startswith(prefixes) or col in extra)


GRADE_PUBLICATION = {
    "FA2023": "2024-02-10",
    "SP2024": "2024-07-30",
    "FA2024": "2025-02-10",
    "SP2025": "2025-07-30",
    "FA2025": "2026-02-10",
    "SP2026": "2026-07-30",
}


def with_grades(frame: DataFrame, term: str, grades_path: Path) -> DataFrame:
    from datetime import date

    pd = import_module("pandas")

    from seatwatch.data.instructor_normalization import instructor_identity

    from .labels import OPENING, slot_times

    def grade_identity(name: str) -> str:
        return "".join(sorted(name.replace(" ", "")))

    opening = slot_times(term)[OPENING].date()
    available = [
        term
        for term, published in GRADE_PUBLICATION.items()
        if date.fromisoformat(published) < opening
    ]
    grades = pd.read_csv(grades_path)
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
