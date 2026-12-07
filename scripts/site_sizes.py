"""Report the raw JSON sizes of the current blobs in a generated SeatWatch site."""

import argparse
from pathlib import Path
from typing import Any

from seatwatch.website.config import OUTPUT_DIR
from seatwatch.website.static_manifest import _read_json

_BYTES_PER_KB = 1024
SUMMARY_BUDGET_KB = 160
DEPARTMENT_BUDGET_KB = 175
COURSE_INDEX_BUDGET_KB = 110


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


def _size_cell(size: int | None, budget: int) -> tuple[str, bool]:
    if size is None:
        return "—", False
    over = size > budget * _BYTES_PER_KB
    mark = "OVER" if over else "OK"
    return f"{size / _BYTES_PER_KB:.1f} {mark}", over


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, default=OUTPUT_DIR)
    data_root = (parser.parse_args().site / "data").resolve()

    rows = [("Semester", "Summary KB", "Largest department KB", "Course index KB")]
    over_budget = False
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
        summary, summary_over = _size_cell(
            _blob_size(manifest_file, manifest.get("summary"), data_root),
            SUMMARY_BUDGET_KB,
        )
        department, department_over = _size_cell(department_size, DEPARTMENT_BUDGET_KB)
        course_index, course_index_over = _size_cell(
            _blob_size(manifest_file, manifest.get("courseIndex"), data_root),
            COURSE_INDEX_BUDGET_KB,
        )
        department_label = (
            f"{department_code} {department}" if department_code else department
        )
        rows.append((manifest["semester"], summary, department_label, course_index))
        over_budget |= summary_over or department_over or course_index_over

    widths = [max(map(len, column)) for column in zip(*rows, strict=True)]
    for row in rows:
        print(
            "  ".join(
                cell.ljust(width) for cell, width in zip(row, widths, strict=True)
            ).rstrip()
        )
    return int(over_budget)


if __name__ == "__main__":
    raise SystemExit(main())
