import json
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from seatwatch import priorities
from seatwatch.config import get_settings
from seatwatch.main import create_parser
from seatwatch.priorities import download
from seatwatch.priorities.parse import parse_rows

FIXTURE = Path(__file__).parents[1] / "fixtures" / "priorities" / "sp27_rows.json"
ALMATY = ZoneInfo("Asia/Almaty")
NOW = datetime(2026, 12, 8, 9, tzinfo=ALMATY)


def test_window_includes_both_boundaries():
    semester = get_settings().semesters["Spring 2027"]
    close = datetime(2027, 1, 22, 17, 30, tzinfo=ALMATY)
    second = timedelta(seconds=1)
    assert not download.in_registration_window(semester, NOW - second)
    assert download.in_registration_window(semester, NOW)
    assert download.in_registration_window(semester, close)
    assert not download.in_registration_window(semester, close + second)


def test_refresh_archives_text_changes_only(monkeypatch, tmp_path, capsys):
    class FixedClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW.astimezone(tz)

    requests = []
    responses = iter(
        [b"original", b"metadata changed", b"content changed", b"original"]
    )
    rows = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def fake_download(url, ca_bundle):
        requests.append((url, ca_bundle))
        return next(responses)

    def fake_parse_pdf(source):
        payload = source.read()
        data = parse_rows(rows)
        if payload == b"content changed":
            data.courses["CSCI 299"]["title"] = "Changed title"
        created_at = "2026-12-08T09:00:00+05:00"
        if payload == b"metadata changed":
            created_at = "2026-12-08T10:00:00+05:00"
        return data, created_at

    monkeypatch.setenv("DIRECTORIES__DATA_STORAGE", str(tmp_path))
    monkeypatch.setattr(priorities, "datetime", FixedClock)
    monkeypatch.setattr(download, "download_pdf", fake_download)
    monkeypatch.setattr(download, "parse_pdf", fake_parse_pdf)
    parser = create_parser()
    refresh = parser.parse_args(["priorities", "refresh"])
    directory = tmp_path / "priorities" / "spring-2027"

    assert priorities.run_command(refresh) == 0
    original = download.load_latest(directory)
    assert original is not None
    assert original["schemaVersion"] == 1
    assert original["fetchedAt"] == "2026-12-08T09:00:00+05:00"
    assert original["pdfCreatedAt"] == "2026-12-08T09:00:00+05:00"
    assert priorities.run_command(refresh) == 0
    assert "Spring 2027: unchanged" in capsys.readouterr().out
    assert download.load_latest(directory) == original
    assert sorted(path.name for path in directory.glob("*.pdf")) == [
        "20261208T090000.pdf"
    ]

    assert priorities.run_command(refresh) == 0
    assert "Spring 2027: updated" in capsys.readouterr().out
    assert sorted(path.name for path in directory.glob("*.pdf")) == [
        "20261208T090000.pdf",
        "20261208T090001.pdf",
    ]
    assert (directory / "20261208T090001.pdf").read_bytes() == b"content changed"
    assert (directory / "latest.json").read_bytes() == (
        directory / "20261208T090001.json"
    ).read_bytes()
    latest = download.load_latest(directory)
    assert latest is not None
    assert latest["courses"]["CSCI 299"]["title"] == "Changed title"

    fall = parser.parse_args(["priorities", "refresh", "--semester", "Fall 2026"])
    assert priorities.run_command(fall) == 0
    assert (tmp_path / "priorities" / "fall-2026" / "latest.json").exists()
    settings = get_settings()
    assert requests == [
        (settings.semesters[semester].priorities_url, settings.data_source.ca_bundle)
        for semester in ["Spring 2027"] * 3 + ["Fall 2026"]
    ]

    show = parser.parse_args(
        [
            "priorities",
            "show",
            "--semester",
            "Spring 2027",
            "--year",
            "3",
            "--major",
            "Computer Science",
            "--course",
            "CSCI 299",
        ]
    )
    capsys.readouterr()
    assert priorities.run_command(show) == 0
    assert capsys.readouterr().out == "CSCI 299: permission\n"
    show.course = "CSCI 000"
    assert priorities.run_command(show) == 0
    assert capsys.readouterr().out == "CSCI 000: unknown\n"
