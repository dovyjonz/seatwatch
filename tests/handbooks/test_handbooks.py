import pytest

from seatwatch.forecast.equivalents import EQUIVALENTS
from seatwatch.handbooks.loader import (
    TABLES,
    Handbook,
    Program,
    Row,
    entry_year,
    load_handbook,
    load_study_plans,
)
from seatwatch.handbooks.resolve import resolve_program
from seatwatch.website.tags import build_public_tags

PROGRAM = "Example"
COURSES = (
    "CSCI 151",
    "CSCI 200",
    "CSCI 301/ROBT 301",
    "ROBT 302/CSCI 302",
    "PHYS 161",
    "CHEM 221",
    "BIOL 350",
    "GEOL 099",
    "GEOL 201",
    "HST 100",
    "HST 205",
    "PHIL 211",
)


def _handbook(*rows, shared=None, equivalents=None):
    return Handbook(
        {PROGRAM: Program("SSH", PROGRAM)},
        rows,
        shared or {},
        equivalents or {},
    )


def _row(kind, item, tag="Elective", program=PROGRAM):
    return Row(2026, program, "SSH", tag, tag, kind, item, 1)


@pytest.mark.parametrize(
    ("rule", "expected"),
    [
        (
            "dept:PHYS,CHEM,BIOL,GEOL level>=100",
            {"PHYS 161", "CHEM 221", "BIOL 350", "GEOL 201"},
        ),
        (
            "dept:CSCI level>=200 !required",
            {"CSCI 200", "ROBT 302/CSCI 302"},
        ),
        ("dept:HST !code:HST 100", {"HST 205"}),
        ("dept:CSCI level>=200 level<300", {"CSCI 200"}),
        (
            "!code:HST 100 !code:CSCI 301",
            set(COURSES) - {"HST 100", "CSCI 301/ROBT 301"},
        ),
        ("dept:ROBT !dept:CSCI", set()),
        ("dept:CHEM level>=300", set()),
        ("dept:CSCI level>=300 !code:ROBT 302", set()),
    ],
)
def test_resolves_rules_against_each_course_alias(rule, expected):
    handbook = _handbook(
        _row("list", "ROBT 301", "Major req"),
        _row("list", "CSCI 200", "Major req", "Other program"),
        _row("rule", rule),
    )

    result = resolve_program(handbook, PROGRAM, COURSES)

    assert result.categories["Elective", "Elective"] == expected
    assert bool(result.unmatched) == (not expected)


def test_invalid_rule_fails_instead_of_matching_everything():
    handbook = _handbook(_row("rule", "dept:CSCI semester=Spring"))

    with pytest.raises(ValueError, match="Invalid handbook rule token"):
        resolve_program(handbook, PROGRAM, COURSES)


def test_shared_aliases_and_unmatched_source_rows():
    empty = _row("list", "")
    absent = _row("list", "WLL 100")
    shared = _row("list", "WCS 300", program="writing")
    handbook = _handbook(
        _row("shared", "writing"),
        _row("list", "BIOL 341/CHEM 341"),
        empty,
        absent,
        shared={"writing": (shared,)},
        equivalents={"WCS 300": "ASC 300"},
    )

    result = resolve_program(handbook, PROGRAM, ["ASC300", "CHEM 341/BIOL 341"])

    assert result.tags == {
        "ASC300": {"Elective"},
        "CHEM 341/BIOL 341": {"Elective"},
    }
    assert result.unmatched == [empty, absent]
    assert resolve_program(handbook, PROGRAM, ["WCS 300"]).tags == {
        "WCS 300": {"Elective"},
    }


@pytest.mark.parametrize("term", ["Fall 2026", "Spring 2027", "Summer 2027"])
def test_academic_year_starts_in_fall(term):
    assert [entry_year(term, year) for year in range(1, 7)] == [
        2026,
        2025,
        2024,
        2023,
        2022,
        2021,
    ]
    assert entry_year("Summer 2026", 1) == 2025


@pytest.mark.parametrize("year", [2025, 2026])
def test_transcribed_categories_have_provenance(year):
    book = load_handbook(year)
    assert {row.program for row in book.rows} == set(book.programs)
    for row in book.rows:
        assert row.school == book.programs[row.program].school
        assert row.handbook_year == year
        assert row.source_page > 0
        if row.kind == "shared":
            assert book.shared[row.item]
    assert all(row.source_page > 0 for rows in book.shared.values() for row in rows)
    assert book.program_for_major("Business Administration (UG)") == (
        "Business Administration"
    )
    assert book.program_for_major("Medical Program (Six-Year)") == (
        "Six-Year Undergraduate Medical Program"
    )
    assert book.program_for_major("Unknown") is None


def test_2026_corrected_requirements():
    """Codes the handbook misprints or only lists in the recommended schedule."""
    book = load_handbook(2026)
    chemistry = {"CHEM 331", "CHEM 331L", "CHEM 341", "CHEM 341L"}
    assert (
        resolve_program(book, "Chemistry", chemistry).categories[
            "Required chemistry", "Major req"
        ]
        == chemistry
    )
    physics = resolve_program(book, "Physics", {"PHYS 395"})
    assert "Major req" in physics.tags["PHYS 395"]


def test_2026_cs_and_core_spot_checks():
    book = load_handbook(2026)
    named = set(
        """MATH 322;MATH 351;MATH 407;MATH 417;PHYS 270;PHYS 421;ROBT 205;ROBT 305;
        ROBT 310;ROBT 407;ROBT 414;ELCE 202;ELCE 203;ELCE 307;ELCE 308;ELCE 461;
        ELCE 462;ELCE 465""".replace("\n", "").split(";")
    )
    named = {code.strip() for code in named}
    resolved = resolve_program(
        book, "Computer Science", named | {"CSCI 231", "CSCI 350", "SCAI 101"}
    )
    assert resolved.categories["Tech elective", "Tech elective"] == named | {"CSCI 350"}
    assert resolved.tags["SCAI 101"] == {"AI literacy"}
    assert resolved.tags["CSCI 231"] == {"Major req"}


@pytest.mark.parametrize("year", [2025, 2026])
@pytest.mark.parametrize("program", ["Computer Science", "Robotics Engineering"])
def test_required_physics_excludes_elective_matches(year, program):
    result = resolve_program(
        load_handbook(year), program, ["PHYS 161", "PHYS 162", "PHYS 270"]
    )

    assert result.tags["PHYS 161"] == result.tags["PHYS 162"] == {"Major req"}
    assert "NatSci elective" in result.tags["PHYS 270"]
    if program == "Computer Science":
        assert "Tech elective" in result.tags["PHYS 270"]


@pytest.mark.parametrize("year", [2025, 2026])
def test_ece_specialization_options_still_count_as_technical_electives(year):
    book = load_handbook(year)
    rows = [row for row in book.rows if row.item == "ELCE 302"]
    assert any(row.requirement_type == "choice" for row in rows)

    result = resolve_program(book, "Electrical and Computer Engineering", ["ELCE 302"])
    assert result.tags["ELCE 302"] == {"Major req", "Tech elective"}


def test_fixed_requirements_exclude_equivalent_courses_from_literal_and_shared_electives():
    shared = _row("list", "ASC 201", program="writing")
    book = _handbook(
        _row("list", "WCS 200", "Major req"),
        _row("list", "ASC 201", "Literal elective"),
        _row("shared", "writing", "Shared elective"),
        shared={"writing": (shared,)},
        equivalents={"WCS 200": "ASC 201"},
    )
    assert resolve_program(book, PROGRAM, ["ASC 201/WRIT 201"]).tags == {
        "ASC 201/WRIT 201": {"Major req"}
    }


def test_published_cs_tags_keep_source_cohort_and_conditional_core_labels():
    data = build_public_tags(
        "Spring 2027", {"WCS 150/ASC 100", "WCS 210/ASC 200", "ANT 140", "PHIL 210"}
    )
    earlier = data["programs"][2025]["Computer Science"]
    newer = data["programs"][2026]["Computer Science"]

    def tags_for(scope, code):
        return {scope["tags"][index]["id"] for index in scope["courses"].get(code, [])}

    assert tags_for(earlier, "ANT 140") == {"SocSci elective"}
    assert not tags_for(newer, "ANT 140")
    assert "SocSci elective" not in {tag["id"] for tag in newer["tags"]}
    assert tags_for(newer, "WCS 150/ASC 100") == {"English for Academic Purposes"}
    assert tags_for(newer, "WCS 210/ASC 200") == {"ASC 200"}
    assert {
        "id": "English for Academic Purposes",
        "label": "English for Academic Purposes (conditional on IELTS)",
        "group": "core",
    } in newer["tags"]
    assert {
        "id": "Ethics",
        "label": "Ethics",
        "group": "core",
    } in newer["tags"]


def test_2025_writing_core():
    book = load_handbook(2025)

    result = resolve_program(
        book, "Business Administration", ["WCS 220", "ASC 201", "SCAI 101"]
    )

    assert result.categories["Writing core", "Writing core"] == {"WCS 220", "ASC 201"}
    assert "SCAI 101" not in result.tags


@pytest.mark.parametrize("year", [2021, 2024])
def test_older_named_cs_technical_electives(year):
    book = load_handbook(year)
    named = {"MATH 351", "MATH 407", "MATH 417", "PHYS 270", "ROBT 310", "ROBT 407"}
    if year == 2024:
        named |= {"MATH 322", "ROBT 205", "ROBT 305", "ROBT 414"}

    assert {
        row.item
        for row in book.rows
        if row.program == "Computer Science"
        and row.kind == "list"
        and row.tag == "Tech elective"
    } == named


@pytest.mark.parametrize("year", [2021, 2022, 2023, 2024])
def test_older_handbooks_have_mapped_programs_and_source_pages(year):
    book = load_handbook(year)

    assert {row.program for row in book.rows} == set(book.programs)
    for row in book.rows:
        assert row.handbook_year == year
        assert row.source_page > 0
        if row.kind == "shared":
            assert book.shared[row.item]
    assert all(row.source_page > 0 for rows in book.shared.values() for row in rows)
    assert book.program_for_major("World Languages, Literature and Culture") == (
        "World Languages, Literature and Culture"
    )
    assert {row.school for row in book.rows if row.program == "Computer Science"} == {
        "SEDS" if year <= 2022 else "SCAI"
    }
    assert {row.school for row in book.rows if row.program == "Mining Engineering"} == {
        "SMG" if year <= 2022 else "SOE"
    }


def test_2023_writing_core_and_required_cs_physics():
    book = load_handbook(2023)
    result = resolve_program(
        book,
        "Computer Science",
        ["WCS 150/ASC 100", "WCS 210/ASC 200", "PHYS 161", "PHYS 162", "PHYS 221"],
    )

    assert result.categories["Writing core", "Writing core"] == {"WCS 150/ASC 100"}
    assert result.categories["Writing core choice", "Writing core"] == {
        "WCS 210/ASC 200"
    }
    assert result.categories["NatSci elective", "NatSci elective"] == {"PHYS 221"}
    assert result.tags["PHYS 161"] == {"Major req"}
    assert result.tags["PHYS 162"] == {"Major req"}


@pytest.mark.parametrize(("year", "page"), [(2021, 56), (2022, 59), (2024, 68)])
def test_older_study_plans_load_and_map_to_programs(year, page):
    book = load_handbook(year)
    plans = load_study_plans(year)

    assert {row.program for row in plans} == set(book.programs)
    assert all(
        row.handbook_year == year
        and 1 <= row.study_year <= 6
        and row.term in {"Fall", "Spring"}
        and row.course
        and row.source_page > 0
        for row in plans
    )
    assert any(
        row.program == "Computer Science"
        and row.study_year == 1
        and row.term == "Fall"
        and row.course == "CSCI 151"
        and row.source_page == page
        for row in plans
    )


@pytest.mark.parametrize(
    ("year", "page"), [(2021, 33), (2022, 32), (2023, 27), (2024, 36)]
)
def test_structural_spectroscopy_is_a_chemistry_elective(year, page):
    book = load_handbook(year)

    assert any(
        row.program == "Chemistry"
        and row.tag == "Major elective"
        and row.item == "CHEM 410"
        and row.source_page == page
        for row in book.rows
    )


@pytest.mark.parametrize("year", [2022, 2023, 2024])
def test_kazakh_placement_candidates_differ_between_ba_and_bsc(year):
    book = load_handbook(year)
    courses = ["KAZ 201", "KAZ 211", "KAZ 212", "KFL 202"]

    ba = resolve_program(book, "History", courses)
    bsc = resolve_program(book, "Computer Science", courses)

    assert ba.categories["Kazakh", "Kazakh"] == {"KAZ 201", "KFL 202"}
    assert bsc.categories["Kazakh", "Kazakh"] == {"KAZ 201", "KAZ 211", "KAZ 212"}


def test_writing_equivalents_agree_with_forecast():
    book = load_handbook(2025)

    assert book.equivalents == {
        old: new
        for new, _, _, _, old in EQUIVALENTS
        if old in {"WCS 300", "WCS 301", "WCS 200", "WCS 240"}
    }


def test_study_plans_load_when_present(tmp_path):
    book = load_handbook(2026)
    plans = load_study_plans(2026)

    assert plans
    assert all(
        row.program in book.programs
        and row.handbook_year == 2026
        and 1 <= row.study_year <= 6
        and row.term in {"Fall", "Spring"}
        and row.course
        and row.source_page > 0
        for row in plans
    )
    assert any(
        row.program == "Computer Science"
        and row.study_year == 1
        and row.term == "Fall"
        and row.course == "CSCI 151"
        and row.source_page == 40
        for row in plans
    )
    assert load_study_plans(2025, tmp_path) == ()


def test_published_profiles_use_current_schools_for_every_handbook():
    current_schools = {}
    for year in (2025, 2026):
        for program in load_handbook(year).programs.values():
            assert (
                current_schools.setdefault(program.major, program.school)
                == program.school
            )
    # These older School of Medicine programmes have no 2025 or 2026 table.
    current_schools.update({"Medical Sciences": "SOM", "Nursing": "SOM"})

    profile_map = build_public_tags("Spring 2027", ())["profileMap"]
    years = {int(path.stem) for path in TABLES.glob("*.csv") if path.stem.isdecimal()}
    assert set(profile_map) == years
    for year in years:
        programs = load_handbook(year).programs
        assert {
            name for majors in profile_map[year].values() for name in majors.values()
        } == set(programs)
        for name, program in programs.items():
            assert (
                profile_map[year][current_schools[program.major]][program.major] == name
            )


@pytest.mark.parametrize("year", [2021, 2022, 2023, 2024])
def test_medical_sciences_electives_include_eligible_core_biology(year):
    book = load_handbook(year)
    result = resolve_program(
        book, "Medical Sciences", ["BIOL 120", "BIOL 355", "PHYS 151"]
    )

    expected_biology = {"BIOL 355"} if year >= 2023 else {"BIOL 120", "BIOL 355"}
    assert result.categories["Biology elective", "Major elective"] == expected_biology
    assert result.categories.get(("Physics elective", "NatSci elective")) == (
        {"PHYS 151"} if year == 2021 else None
    )


@pytest.mark.parametrize(
    ("year", "program", "page", "category"),
    [
        (2021, "Medical Sciences", 70, "Ethics Core Curriculum Course"),
        (2022, "Medical Sciences", 77, "Ethics Core Curriculum Course"),
        (2023, "Medical Sciences", 72, "Ethics Core Curriculum Course"),
        (2024, "Medical Sciences", 82, "Ethics Core Curriculum Course"),
        (2021, "Physics", 39, "School applied ethics course"),
        (2022, "Physics", 42, "School applied ethics course"),
        (2023, "Physics", 32, "School applied ethics course"),
        (2024, "Physics", 41, "School applied ethics course"),
    ],
)
def test_older_handbook_ethics_choices(year, program, page, category):
    book = load_handbook(year)
    choices = {"PHIL 210", "PHIL 211", "PHIL 212"}
    result = resolve_program(book, program, sorted(choices | {"PHIL 215"}))

    assert result.categories[category, "Ethics"] == choices
    assert {
        (row.item, row.requirement_type, row.source_page)
        for row in book.rows
        if row.program == program and row.tag == "Ethics"
    } == {(code, "choice", page) for code in choices}


@pytest.mark.parametrize("year", [2021, 2022, 2023, 2024])
def test_medical_sciences_ssh_elective_and_computing_choices(year):
    book = load_handbook(year)
    older_ssh = {"BIOL 399", "ECON 101", "MATH 300"}
    ssh = {"ANT 250", "CHEM 312", "PHYS 351", "TUR 231"}
    result = resolve_program(
        book,
        "Medical Sciences",
        sorted(older_ssh | ssh | {"CHEM 211", "CSCI 151", "ENG 101", "ELCE 305"}),
    )

    assert result.categories["SSH elective", "Major elective"] == (
        ssh | older_ssh if year <= 2022 else ssh
    )
    assert result.categories["Computing core", "Computing core"] == {
        "CSCI 151",
        "ENG 101",
    }


@pytest.mark.parametrize("year", [2022, 2023, 2024])
def test_chemical_engineering_research_practice_is_required(year):
    book = load_handbook(year)
    result = resolve_program(book, "Chemical and Materials Engineering", ["CHME 352"])

    assert "Major req" in result.tags["CHME 352"]
    assert "Major choice" not in result.tags["CHME 352"]


@pytest.mark.parametrize(
    ("year", "chemistry_page", "robotics_page", "ece_page"),
    [(2023, 27, 63, 45), (2024, 36, 72, 54)],
)
def test_older_engineering_choices_and_page_citations(
    year, chemistry_page, robotics_page, ece_page
):
    book = load_handbook(year)
    mechanical = resolve_program(
        book, "Mechanical and Aerospace Engineering", ["MAE 300", "MAE 305", "MAE 454"]
    )
    petroleum = resolve_program(book, "Petroleum Engineering", ["CEE 200", "SMG 210"])

    assert "Major req" in mechanical.tags["MAE 300"]
    assert "Major choice" not in mechanical.tags["MAE 300"]
    assert "Major choice" in mechanical.tags["MAE 305"]
    assert "Major req" not in mechanical.tags["MAE 305"]
    assert "Major choice" in mechanical.tags["MAE 454"]
    assert petroleum.tags == {"CEE 200": {"Major choice"}, "SMG 210": {"Major choice"}}

    for program, page in [
        ("Chemistry", chemistry_page),
        ("Robotics Engineering", robotics_page),
    ]:
        assert [
            row.source_page
            for row in book.rows
            if (row.program, row.tag) == (program, "Kazakh")
        ] == [page]
    assert [
        row.category
        for row in book.rows
        if row.program == "Electrical and Computer Engineering"
        and row.source_page == ece_page
        and "Machine Learning with Python" in row.category
    ] == ["Computer engineering — Machine Learning with Python"]


@pytest.mark.parametrize(
    ("year", "program", "course", "page"),
    [
        (2023, "Geology", "GEOL 406", 50),
        (2023, "Petroleum Engineering", "PETE 407", 56),
        (2023, "History", "HST 498", 16),
        (2024, "History", "HST 498", 24),
    ],
)
def test_older_missing_required_courses(year, program, course, page):
    book = load_handbook(year)
    result = resolve_program(book, program, [course])
    assert result.tags[course] == {"Major req"}
    assert any(
        row.program == program and row.item == course and row.source_page == page
        for row in book.rows
    )


def test_2023_psir_electives_exclude_pls_495():
    result = resolve_program(
        load_handbook(2023),
        "Political Science and International Relations",
        ["PLS 421", "PLS 495"],
    )

    assert result.tags == {"PLS 421": {"Major elective"}}


@pytest.mark.parametrize(("year", "page"), [(2022, 78), (2023, 73)])
def test_nursing_business_is_one_choice_tag(year, page):
    book = load_handbook(year)
    rows = [
        row for row in book.rows if row.program == "Nursing" and row.item == "BUS 101"
    ]

    assert [(row.requirement_type, row.source_page) for row in rows] == [
        ("choice", page)
    ]


def test_older_handbook_unprinted_codes_and_geology_duplicate():
    book_2021 = load_handbook(2021)
    book_2022 = load_handbook(2022)

    assert all(row.item != "ELCE 399" for row in book_2021.rows)
    assert all(row.item != "WCS 270" for row in book_2022.shared["writing-core-choice"])
    assert any(
        row.category == "Geology of Ore Deposits (duplicate printed GEOL 401)"
        and row.program == "Geology"
        and row.source_page == 67
        and not row.item
        for row in book_2022.rows
    )
