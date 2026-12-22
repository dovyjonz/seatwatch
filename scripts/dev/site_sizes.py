"""Report the raw JSON sizes of the current blobs in a generated SeatWatch site."""

import argparse
import sys
from pathlib import Path
from typing import Any

from seatwatch.website.config import OUTPUT_DIR
from seatwatch.website.static_manifest import _read_json

_BYTES_PER_KB = 1024
SUMMARY_BUDGET_KB = 160
DEPARTMENT_BUDGET_KB = 175
COURSE_INDEX_BUDGET_KB = 110
PRIORITIES_BUDGET_KB = 150
TAGS_BUDGET_KB = 200


def _resolve_reference(source: Path, reference: str, data_root: Path) -> Path:
    target = (source.parent / reference).resolve()
    if not target.is_relative_to(data_root):
        raise ValueError(f"{source}: reference escapes the data directory: {reference}")
    return target


def _blob_size(
    manifest: Path, reference: dict[str, Any] | None, data_root: Path
) -> int | None:
    if reference is None:
        return None
    return _resolve_reference(manifest, reference["url"], data_root).stat().st_size


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, default=OUTPUT_DIR)
    data_root = (parser.parse_args().site / "data").resolve()

    rows: list[tuple[str, ...]] = [
        (
            "Semester",
            "Summary KB",
            "Largest department KB",
            "Course index KB",
            "Priorities KB",
            "Tags KB",
        )
    ]
    failures = []
    for pointer_file in sorted(data_root.glob("*/manifest.json")):
        pointer = _read_json(pointer_file)
        manifest_file = _resolve_reference(pointer_file, pointer["current"], data_root)
        manifest = _read_json(manifest_file)
        departments = {
            code: _blob_size(manifest_file, reference, data_root)
            for code, reference in manifest.get("departments", {}).items()
        }
        department_size, department_code = max(
            ((size, code) for code, size in departments.items() if size is not None),
            default=(None, None),
        )
        semester = manifest["semester"]
        summary_size = _blob_size(manifest_file, manifest.get("summary"), data_root)
        course_index_size = _blob_size(
            manifest_file, manifest.get("courseIndex"), data_root
        )
        priorities_size = _blob_size(
            manifest_file, manifest.get("priorities"), data_root
        )
        cells = []
        for label, size, budget, code in (
            ("summary", summary_size, SUMMARY_BUDGET_KB, None),
            ("department", department_size, DEPARTMENT_BUDGET_KB, department_code),
            ("course index", course_index_size, COURSE_INDEX_BUDGET_KB, None),
            ("priorities", priorities_size, PRIORITIES_BUDGET_KB, None),
            (
                "tags",
                _blob_size(manifest_file, manifest.get("tags"), data_root),
                TAGS_BUDGET_KB,
                None,
            ),
        ):
            if size is None:
                cells.append("—")
                continue
            limit = budget * _BYTES_PER_KB
            over = size > limit
            mark = "OVER" if over else "OK"
            prefix = f"{code} " if code else ""
            cells.append(f"{prefix}{size / _BYTES_PER_KB:.1f} {mark}")
            if over:
                name = f"{label} {code}" if code else label
                failures.append(f"{semester} {name}: {size:,} bytes exceeds {limit:,}")
        rows.append((semester, *cells))

    widths = [max(map(len, column)) for column in zip(*rows, strict=True)]
    for row in rows:
        print(
            "  ".join(
                cell.ljust(width) for cell, width in zip(row, widths, strict=True)
            ).rstrip()
        )
    for failure in failures:
        print(failure, file=sys.stderr)
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
