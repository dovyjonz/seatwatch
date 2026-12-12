"""Compact, public registration rules and their original tier text."""

from typing import Any

from ..priorities.parse import PriorityDocument
from ..priorities.rules import PRIORITY_ALIASES, Rule

PRIORITIES_SCHEMA_VERSION = 1


def build_public_priorities(
    document: PriorityDocument, semester: str
) -> dict[str, Any]:
    if document["schemaVersion"] != 1 or document["semester"] != semester:
        raise ValueError(f"Invalid priorities document for {semester}")
    rules: list[Rule] = []
    indices: dict[tuple[str | None, str | None, int | None, bool], int] = {}

    def rule_index(rule: Rule) -> int:
        key = rule["school"], rule["major"], rule["year"], rule["undeclared"]
        index = indices.setdefault(key, len(rules))
        if index == len(rules):
            rules.append(rule)
        return index

    return {
        "schemaVersion": PRIORITIES_SCHEMA_VERSION,
        "semester": semester,
        "fetchedAt": document["fetchedAt"],
        "programs": document["programs"],
        "aliases": PRIORITY_ALIASES,
        "rules": rules,
        "courses": {
            code: {
                "tiers": [
                    [rule_index(rule) for rule in tier] for tier in course["tiers"]
                ],
                "rawTiers": course["rawTiers"],
                "permission": course["permission"],
            }
            for code, course in sorted(document["courses"].items())
        },
    }
