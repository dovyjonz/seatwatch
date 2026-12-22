"""Size budget checks follow the current publication's blob files."""

import json
import subprocess
import sys
from pathlib import Path


def test_site_sizes_reports_largest_department_and_over_budget_blob(tmp_path):
    data = tmp_path / "site" / "data"
    semester = data / "spring-2027"
    manifests = semester / "manifests"
    blobs = data / "blobs"
    manifests.mkdir(parents=True)
    blobs.mkdir()
    pointer = {"current": "manifests/current.json", "previous": "manifests/old.json"}
    (semester / "manifest.json").write_text(json.dumps(pointer), encoding="utf-8")

    def blob(name, size):
        # A JSON string with the requested raw file length.
        (blobs / f"{name}.json").write_text(
            '"' + "x" * (size - 2) + '"', encoding="utf-8"
        )
        return {"url": f"../../blobs/{name}.json", "bytes": size}

    manifest = {
        "semester": "Spring 2027",
        "summary": blob("summary", 1024),
        "departments": {"MATH": blob("math", 2048), "PHIL": blob("phil", 1024)},
    }
    manifest_path = manifests / "current.json"
    command = [
        sys.executable,
        str(Path("scripts/dev/site_sizes.py").resolve()),
        "--site",
        str(data.parent),
    ]

    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    result = subprocess.run(command, capture_output=True, text=True, check=True)
    header, row = result.stdout.splitlines()
    assert header.split("  ")[0] == "Semester"
    assert header.endswith("Tags KB")
    assert row.split() == [
        "Spring",
        "2027",
        "1.0",
        "OK",
        "MATH",
        "2.0",
        "OK",
        "—",
        "—",
        "—",
    ]
    assert result.stderr == ""

    manifest["departments"]["MATH"] = blob("large-math", 176 * 1024)
    manifest["courseIndex"] = blob("course-index", 110 * 1024 + 1)
    manifest["priorities"] = blob("priorities", 150 * 1024 + 1)
    manifest["tags"] = blob("tags", 200 * 1024 + 1)
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    assert result.returncode == 1
    assert result.stdout.strip().endswith("200.0 OVER")
    assert result.stderr.splitlines() == [
        "Spring 2027 department MATH: 180,224 bytes exceeds 179,200",
        "Spring 2027 course index: 112,641 bytes exceeds 112,640",
        "Spring 2027 priorities: 153,601 bytes exceeds 153,600",
        "Spring 2027 tags: 204,801 bytes exceeds 204,800",
    ]
