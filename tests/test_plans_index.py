"""docs/plans/README.md is the one list of active plans, so it must stay complete."""

import re
from pathlib import Path

PLANS = Path(__file__).parents[1] / "docs" / "plans"


def test_every_plan_is_indexed_and_every_link_works() -> None:
    links = re.findall(r"\]\(([^)#:]+)\)", (PLANS / "README.md").read_text("utf-8"))
    plans = {
        path.name
        for path in PLANS.iterdir()
        if path.name != "README.md" and not path.name.startswith(".")
    }

    assert {link.split("/")[0] for link in links} == plans
    assert [link for link in links if not (PLANS / link).exists()] == []
