"""Backtest verdicts use the probabilities and thresholds available to readers."""

import json
from argparse import Namespace
from datetime import datetime, timedelta
from hashlib import sha256
from pathlib import Path

import pytest

from seatwatch.config import get_settings, get_timezone
from seatwatch.data.database_manager import DatabaseManager
from seatwatch.forecast.build import run_command
from seatwatch.forecast.labels import OPENING, SLOTS, TARGETS, slot_times
from seatwatch.forecast.live import run_live
from seatwatch.forecast.live_training import historical_live_rows
from seatwatch.forecast.read import (
    apply_live_forecast,
    fills_by,
    fills_by_text,
    forecast_timestamp_text,
    load_forecast,
    load_live_forecast,
    reasons,
    validate_live_forecast,
    verdict,
)
from seatwatch.forecast.verdicts import (
    VerdictCounts,
    print_verdict_table,
    verdict_counts,
    verdict_groups,
    verdict_observations,
)
from seatwatch.models import Course, EnrollmentSnapshot, Section
from seatwatch.priorities.rules import (
    CourseRules,
    Profile,
    Rule,
    combined_course_rules,
    course_round,
    tiers_digest,
)
from seatwatch.services.website_service import WebsiteService
from seatwatch.website.checksums import get_semesters_needing_update


def test_verdict_boundaries_and_pooled_counts(capsys):
    np = pytest.importorskip("numpy")
    pd = pytest.importorskip("pandas")
    test = pd.DataFrame(
        {"course": ["CSCI 101", "CSCI 101", "MATH 201"], "sec": ["1L", "2L", "1L"]}
    )
    test[list(TARGETS)] = np.nan
    # P1 Y3 (round 1): 0.149 shows as 0.15 and is risky; no "likely full" in
    # round 1, so 0.95 is risky too.
    test[TARGETS[0]] = [1, 0, 1]
    # P2 Y4+ (round 2): 0.194 is likely open, 0.199 shows as 0.20 and is risky,
    # 0.70 is likely full.
    test[TARGETS[3]] = [1, 1, 0]
    estimates = np.zeros((len(test), len(SLOTS)))
    estimates[:, 0] = [0.149, 0.95, 0.10]
    estimates[:, 3] = [0.70, 0.194, 0.199]

    groups = verdict_groups(verdict_observations(test, estimates))
    assert "P1 Y4+" not in groups
    assert verdict_counts(groups["Round 1 pooled"]) == (
        VerdictCounts(1, 1, 1, 1),
        VerdictCounts(2, 2, 1, 1),
        VerdictCounts(0, 0, 0, 0),
    )
    assert verdict_counts(groups["Rounds 2–3 pooled"]) == (
        VerdictCounts(1, 1, 1, 1),
        VerdictCounts(1, 1, 1, 0),
        VerdictCounts(1, 1, 1, 1),
    )

    print_verdict_table(test, estimates)
    output = capsys.readouterr().out
    assert (
        "Verdict thresholds: round 1 A=0.15, no likely full; "
        "round 2 A=0.2, B=0.7; round 3 A=0.2, B=0.7; C=0.5"
    ) in output
    assert (
        "All slots pooled | 33.3% [2/2/2] | 50.0% [3/3/2] "
        "| 16.7% [1/1/1] | 100.0% | 100.0%"
    ) in output


FIXTURES = Path(__file__).parents[1] / "fixtures"
VECTORS = json.loads((FIXTURES / "forecast/verdict_cases.json").read_text())
PRIORITY_VECTORS = json.loads((FIXTURES / "priorities/round_cases.json").read_text())[
    "roundCases"
]
SEMESTER = "Spring 2027"


def _slot_result(case):
    slot = case["slot"]
    if slot is None and "status" not in case:
        return None
    return {
        "status": case.get("status", "round"),
        "round": int(slot[1]) if slot else None,
        "slot": slot,
    }


@pytest.mark.parametrize("case", VECTORS["verdicts"], ids=lambda case: case["name"])
def test_shared_verdict(case):
    slot_result = _slot_result(case)
    if case.get("noProfile"):
        assert slot_result is None
    else:
        inputs = PRIORITY_VECTORS[case["priorityCase"]]["input"]
        rules: CourseRules | None = inputs["courses"].get(inputs["courseCode"])
        profile: Profile = inputs["profile"].copy()
        if "profileYear" in case:
            profile["year"] = case["profileYear"]
        override = case.get("override")
        if override in ("permission", "notListed"):
            rules = {
                "permission": override == "permission",
                "tiers": [[], [], [], []],
                "rawTiers": ["Other", "", "", ""],
            }
        elif override:
            tiers: list[list[Rule]] = [[], [], [], []]
            tiers[int(override[1]) - 1] = [
                {"school": None, "major": None, "year": None, "undeclared": False}
            ]
            rules = {
                "permission": False,
                "tiers": tiers,
                "rawTiers": ["Listed", "", "", ""],
            }
        assert slot_result == course_round(
            rules, profile, all_rounds=case.get("allRounds", inputs["allRounds"])
        )
    course = (
        None
        if case.get("missingCourse")
        else {
            "sections": {}
            if case.get("missingSection")
            else {"1L": {"p": case["probabilities"]}}
        }
    )
    assert (
        verdict(
            slot_result,
            course,
            "1L",
            datetime.fromisoformat(VECTORS["now"]),
            case.get("liveFull", False),
            thresholds=VECTORS["thresholds"],
            opens_at=datetime.fromisoformat(case["opensAt"])
            if "opensAt" in case
            else None,
        )
        == case["expected"]
    )


@pytest.mark.parametrize(
    "case", VECTORS["courseVerdicts"], ids=lambda case: case["code"]
)
def test_shared_spring_course_verdict(case):
    assert case["semester"] == SEMESTER
    section = case["section"]
    assert (
        verdict(
            _slot_result(case),
            {"sections": {section: {"p": case["probabilities"]}}},
            section,
            datetime.fromisoformat(VECTORS["now"]),
            False,
            thresholds=VECTORS["thresholds"],
        )
        == case["expected"]
    )


@pytest.mark.parametrize("case", VECTORS["fillsBy"])
def test_shared_fills_by(case):
    full_by = fills_by({"p": case["probabilities"]}, VECTORS["thresholds"])
    assert full_by == case["fullBy"]
    assert fills_by_text(full_by, case["outcome"], case["slot"]) == case["expected"]


@pytest.mark.parametrize("case", VECTORS["reasons"], ids=lambda case: case["name"])
def test_shared_reasons(case):
    course = {
        "sections": {"1L": {"reasons": case["facts"]}},
        "p1": case.get("p1", [0] * 4),
        "p2": case.get("p2", [0] * 4),
        "changed": case.get("changed", False),
        "tiersChanged": case.get("tiersChanged", False),
    }
    assert (
        reasons(
            _slot_result(case),
            course,
            "1L",
            case.get("limit", 3),
            semester=SEMESTER,
            capacity=case.get("capacity"),
        )
        == case["expected"]
    )


@pytest.mark.parametrize("case", VECTORS["liveCases"], ids=lambda case: case["name"])
def test_shared_live_forecast(case):
    live = VECTORS["liveExample"]
    if case.get("stale"):
        live = {**live, "forecastBuiltAt": VECTORS["now"]}
    section = {
        "p": [0.1] * 8,
        "reasons": [
            {
                "code": "history",
                "term": "Spring 2026",
                "match": "course",
                "fullBy": "P2 Y4+",
            }
        ],
    }
    course = {
        "sections": {"1L": section},
        "p1": [0] * 4,
        "p2": [0] * 4,
        "changed": False,
    }
    forecast = apply_live_forecast(
        {
            "builtAt": VECTORS["liveExample"]["forecastBuiltAt"],
            "courses": {"CSCI 101": course},
        },
        validate_live_forecast(live, SEMESTER),
    )
    slot = _slot_result(case)
    assert (
        verdict(
            slot,
            course,
            "1L",
            datetime.fromisoformat(VECTORS["now"]),
            case.get("liveFull", False),
            thresholds=VECTORS["thresholds"],
            opens_at=datetime.fromisoformat(case["opensAt"])
            if "opensAt" in case
            else None,
        )
        == case["expected"]
    )
    if "reasons" in case:
        assert reasons(slot, course, "1L", semester=SEMESTER) == case["reasons"]
    assert forecast_timestamp_text(forecast) == case["timestamp"]


@pytest.mark.parametrize("thresholds", VECTORS["invalidThresholds"])
def test_rejects_invalid_thresholds(tmp_path, thresholds):
    data = {
        "schemaVersion": 1,
        "semester": SEMESTER,
        "builtAt": VECTORS["now"],
        "model": "v8",
        "slots": VECTORS["slots"],
        "programs": {},
        "courses": {},
    }
    if thresholds is not None:
        data["thresholds"] = thresholds
    path = tmp_path / "forecast.json"
    path.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="thresholds"):
        load_forecast(path, SEMESTER)


@pytest.fixture
def forecast_inputs(tmp_path, monkeypatch):
    root = tmp_path / "inputs"
    monkeypatch.setattr(get_settings().directories, "data_storage", str(root))
    code = "CSCI 151/ROBT 151"
    rule: Rule = {
        "school": "SCAI",
        "major": "Computer Science",
        "year": None,
        "undeclared": False,
    }
    courses: dict[str, CourseRules] = {
        code: {
            "tiers": [[], [rule], [], []],
            "rawTiers": ["", "Listed", "", ""],
            "permission": False,
        },
        "ROBT 151": {
            "tiers": [[rule], [], [], []],
            "rawTiers": ["Listed", "", "", ""],
            "permission": False,
        },
    }
    priorities = root / "priorities/spring-2027/latest.json"
    priorities.parent.mkdir(parents=True)
    priorities.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "semester": SEMESTER,
                "fetchedAt": VECTORS["now"],
                "pdfCreatedAt": None,
                "programs": {"SCAI": ["Computer Science"]},
                "courses": {
                    course_code: {**rules, "rawTiers": ["", "", "", ""]}
                    for course_code, rules in courses.items()
                },
            }
        )
    )

    def course_prediction(rules):
        return {
            "permission": False,
            "changed": False,
            "p1": [0, 0, 10, 0],
            "p2": [0, 0, 0, 0],
            "tiersDigest": tiers_digest(rules),
            "sections": {
                "1L": {"p": [0.1, 0.3, 0.5, 0.6, 0.7, 0.8, 0.9, 1], "reasons": []},
                "2L": {"p": [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], "reasons": []},
            },
        }

    forecast = root / "forecasts/spring-2027.json"
    forecast.parent.mkdir()
    forecast.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "semester": SEMESTER,
                "builtAt": VECTORS["now"],
                "model": "v8",
                "slots": VECTORS["slots"],
                "thresholds": VECTORS["thresholds"],
                "programs": {},
                "courses": {
                    code: course_prediction(combined_course_rules(courses, code)),
                    "CSCI 999": course_prediction(combined_course_rules(courses, None)),
                },
            }
        )
    )
    database = DatabaseManager.create_for_semester(SEMESTER, str(root))
    live = Section("1L", "Lecture", 1, 20, 0.05, "Kim")
    courses_snapshot = {code: Course(code, "CSCI", {"1L": live})}
    database.store_enrollment_snapshot(
        EnrollmentSnapshot("2026-12-20 09:00:00", SEMESTER, 0.05, courses_snapshot)
    )
    return forecast, priorities, code, database


def test_cli_uses_current_priorities_and_sorts_by_risk(
    forecast_inputs, capsys, monkeypatch
):
    class BeforeRegistration(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 12, 21, 12, tzinfo=tz)

    monkeypatch.setattr("seatwatch.forecast.show.datetime", BeforeRegistration)
    _, priorities, code, _ = forecast_inputs
    args = Namespace(
        forecast_command="show",
        semester=SEMESTER,
        year=3,
        school="SCAI",
        major="Computer Science",
        course="ROBT 151",
    )
    assert run_command(args) == 0
    _, _, higher_risk, lower_risk = capsys.readouterr().out.splitlines()
    assert higher_risk.startswith(code)
    assert "2L" in higher_risk
    assert "P1 Y3" in higher_risk
    assert all(text in lower_risk for text in ("1L", "Kim", "20", "P1 Y3"))
    assert "Often full by P1 Y1" in lower_risk
    priorities.unlink()
    assert run_command(args) == 0
    result = capsys.readouterr().out
    assert "unknown" in result
    assert "Often full by P1 Y1" in result


def test_site_publishes_optional_forecast_and_refreshes_for_priority_edits(
    forecast_inputs, tmp_path
):
    forecast, priorities, code, database = forecast_inputs
    saved = forecast.read_bytes()
    forecast.unlink()
    output = tmp_path / "site"
    service = WebsiteService(output_dir=output)
    semester_root = output / "data/spring-2027"

    def generate():
        service.generate_semester_page(
            SEMESTER,
            database=database,
            publication_semesters=[SEMESTER],
        )
        pointer = json.loads((semester_root / "manifest.json").read_text())
        manifest = json.loads((semester_root / pointer["current"]).read_text())
        assert manifest["manifestVersion"] == 3
        return manifest

    def assert_needs_update():
        assert get_semesters_needing_update(
            checksums_file=service.checksums_file, semesters=[SEMESTER]
        ) == [SEMESTER]

    without_forecast = generate()
    assert "forecast" not in without_forecast
    assert "priorities" in without_forecast
    forecast.write_bytes(saved)
    assert_needs_update()
    first_manifest = generate()
    reference = first_manifest["forecast"]
    blob_path = semester_root / "manifests" / reference["url"]
    raw = blob_path.read_bytes()
    assert sha256(raw).hexdigest() == reference["sha256"]
    assert len(raw) == reference["bytes"]
    courses = json.loads(raw)["courses"]
    assert "tiersDigest" not in courses[code]
    assert all("tiersChanged" not in course for course in courses.values())

    rules = json.loads(priorities.read_text())
    del rules["courses"]["ROBT 151"]
    priorities.write_text(json.dumps(rules))
    assert_needs_update()
    modified_manifest = generate()
    assert modified_manifest["buildId"] != first_manifest["buildId"]
    assert (
        modified_manifest["priorities"]["sha256"]
        != first_manifest["priorities"]["sha256"]
    )
    modified_blob = semester_root / "manifests" / modified_manifest["forecast"]["url"]
    changed = json.loads(modified_blob.read_bytes())["courses"]
    assert changed[code]["tiersChanged"] is True
    assert "tiersChanged" not in changed["CSCI 999"]

    forecast.unlink()
    assert_needs_update()
    assert "forecast" not in generate()
    service._prune_unreferenced_publication_files()
    assert modified_blob.is_file()
    assert not blob_path.is_file()


def test_live_cli_uses_latest_snapshot_archives_and_republishes(
    forecast_inputs, tmp_path, monkeypatch, capsys
):
    frozen, _, code, database = forecast_inputs
    slots = slot_times(SEMESTER)
    opening = slots[OPENING].replace(tzinfo=get_timezone())
    payload = json.loads(frozen.read_bytes())
    payload["live"] = {OPENING: {"P1 Y3": [0, 0, 1, 0, 0, 0, 0, 0]}}
    frozen.write_text(json.dumps(payload))

    def snapshot(minutes, enrolled):
        at = (opening + timedelta(minutes=minutes)).replace(tzinfo=None)
        sections = {
            "1L": Section("1L", "Lecture", enrolled, 20, enrolled / 20, "Kim"),
            "3L": Section("3L", "Lecture", 20, 20, 1, "Lee"),
            "4L": Section("4L", "Lecture", 20, 20, 1, "Lee"),
        }
        database.store_enrollment_snapshot(
            EnrollmentSnapshot(
                at.isoformat(sep=" "),
                SEMESTER,
                1.0,
                {code: Course(code, "CSCI", sections)},
            )
        )

    snapshot(28, 10)
    snapshot(29, 17)
    output = tmp_path / "site"
    service = WebsiteService(output_dir=output)
    semester_root = output / "data/spring-2027"

    def generate():
        service.generate_semester_page(
            SEMESTER, database=database, publication_semesters=[SEMESTER]
        )
        return json.loads((semester_root / "manifest.json").read_text())[
            "currentManifest"
        ]

    before = generate()
    assert "forecastLive" not in before
    with pytest.raises(ValueError, match="wait until 30 minutes"):
        run_live(SEMESTER, now=opening + timedelta(minutes=29))

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return (opening + timedelta(minutes=30)).astimezone(tz)

    monkeypatch.setattr("seatwatch.forecast.live.datetime", Clock)
    assert run_command(Namespace(forecast_command="live", semester=SEMESTER)) == 0
    assert "used P1 Y4+" in capsys.readouterr().out
    path = frozen.with_suffix(".live.json")
    live = load_live_forecast(path, SEMESTER)
    assert live is not None
    assert live["asOf"]["snapshotAt"] == (opening + timedelta(minutes=29)).isoformat()
    assert live["courses"][code] == {
        "1L": {"p": {"P1 Y3": 0.70}, "fill": 0.85, "sibFull": 2, "siblings": 3}
    }
    (archive,) = (frozen.parent / "live/spring-2027").glob("*.json")
    assert archive.read_bytes() == path.read_bytes()
    assert (
        archive.with_suffix(".sha256").read_text().split()[0]
        == sha256(path.read_bytes()).hexdigest()
    )
    assert get_semesters_needing_update(
        checksums_file=service.checksums_file, semesters=[SEMESTER]
    ) == [SEMESTER]
    after = generate()
    assert before["currentSnapshot"] == after["currentSnapshot"]
    assert before["forecast"] == after["forecast"]
    assert before["buildId"] != after["buildId"]
    service._prune_unreferenced_publication_files()
    reference = after["forecastLive"]
    blob = (semester_root / "manifests" / reference["url"]).read_bytes()
    assert len(blob) == reference["bytes"]
    assert sha256(blob).hexdigest() == reference["sha256"]
    assert json.loads(blob) == live
    with pytest.raises(ValueError, match="last registration slot"):
        run_live(SEMESTER, now=slots["P3"].replace(tzinfo=get_timezone()))


def test_training_uses_slot_observations_and_drops_a_first_poll_at_31_minutes(
    forecast_inputs,
):
    _, _, code, database = forecast_inputs
    slots = slot_times(SEMESTER)

    def store(slot, minutes, enrolled, seminar=None):
        timestamp = slots[slot] + timedelta(minutes=minutes)
        sections = {"1L": Section("1L", "Lecture", enrolled, 20, enrolled / 20)}
        if seminar:
            sections["5S"] = seminar
        database.store_enrollment_snapshot(
            EnrollmentSnapshot(
                timestamp.isoformat(sep=" "),
                SEMESTER,
                0.0,
                {code: Course(code, "CSCI", sections)},
            )
        )

    store(OPENING, -5, 1, Section("5S", "Seminar", 2, 10, 0.2))
    store(OPENING, -2, 1)
    store(OPENING, 28, 17, Section("5S", "Seminar", 12, 15, 0.8))
    store("P1 Y3", 31, 18)
    rows = historical_live_rows({SEMESTER: Path(database.db_path)}, (0, 30, 60))
    assert rows[30][SEMESTER, OPENING, code, "1L"].values == (0.85, 0.8, 0, 0, 0, 0.85)
    returned = rows[30][SEMESTER, OPENING, code, "5S"]
    assert returned.values == (0.8, 10 / 15, 0.5, 0, 0, 0.8)
    assert (SEMESTER, "P1 Y3", code, "1L") not in rows[30]
    assert rows[60][SEMESTER, "P1 Y3", code, "1L"].values[0] == 0.9
