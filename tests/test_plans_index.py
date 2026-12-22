"""docs/plans/README.md is the one list of active plans, so it must stay complete."""

import re
from pathlib import Path

DOCS = Path(__file__).parents[1] / "docs"
PLANS = DOCS / "plans"


def _broken_links(page: Path) -> list[str]:
    links = re.findall(r"\]\(([^)#:\s]+)(?:#[^)]*)?\)", page.read_text("utf-8"))
    return [
        f"{page.relative_to(DOCS)}: {link}"
        for link in links
        if not link.startswith(("/", "~")) and not (page.parent / link).exists()
    ]


def test_every_plan_is_a_folder_listed_in_the_index() -> None:
    index = (PLANS / "README.md").read_text("utf-8")
    listed = set(re.findall(r"\]\(([^)/]+)/spec\.md\)", index))
    plans = {
        path.name
        for path in PLANS.iterdir()
        if path.name not in {"README.md", ".DS_Store"}
        # Finder's .DS_Store keeps a removed plan's folder on disk.
        and (path.is_file() or any(path.rglob("*.md")))
    }

    assert plans == listed, "Put each plan in docs/plans/<plan>/spec.md and list it"


def test_links_between_docs_work() -> None:
    pages = [page for page in DOCS.rglob("*.md") if "evidence" not in page.parts]

    assert [link for page in pages for link in _broken_links(page)] == []
