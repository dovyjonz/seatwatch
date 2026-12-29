"""Wording rules from docs/writing.md that a program can judge."""

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BANNED = re.compile(r"(?i)\b(snapshot|catalog|payload|sync|please|sorry|invalid)\b")
NOT_COPY = re.compile(r"log|warn|add_argument")


def test_no_middle_dots() -> None:
    found = [
        f"{path.relative_to(ROOT)}:{number}"
        for folder in ("src", "frontend/src")
        for path in (ROOT / folder).rglob("*")
        if path.suffix in {".py", ".ts", ".mjs", ".html", ".css"}
        for number, line in enumerate(path.read_text().splitlines(), 1)
        if "·" in line or "&middot;" in line
    ]
    assert not found, "Join details with a comma or a new line, not a middle dot"


def test_messages_avoid_system_words() -> None:
    found = []
    for package in ("subscriptions", "reporting", "website"):
        for path in (ROOT / "src/seatwatch" / package).rglob("*.py"):
            tree = ast.parse(path.read_text())
            skipped = {
                id(child)
                for node in ast.walk(tree)
                if isinstance(node, ast.Raise)
                or (isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant))
                or (
                    isinstance(node, ast.Call)
                    and NOT_COPY.search(ast.unparse(node.func))
                )
                for child in ast.walk(node)
            }
            found += [
                f"{path.relative_to(ROOT)}:{node.lineno}: {node.value[:60]}"
                for node in ast.walk(tree)
                if isinstance(node, ast.Constant)
                and isinstance(node.value, str)
                and id(node) not in skipped
                and re.match(r"[A-Z]\S* ", node.value)
                and BANNED.search(node.value)
            ]
    assert not found, "Say what it means for the student, see docs/writing.md"
