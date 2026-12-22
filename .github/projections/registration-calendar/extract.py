"""Registration gates and deadlines per semester, and the polling they drive.

Gates and deadlines come from settings.toml, the single source of truth for the
schedule. Polling modes come from the constants in automation/scheduler.py.
"""

import ast
import tomllib
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

# The Projections CLI puts this module on PYTHONPATH.
from projections import request, result  # ty: ignore[import-not-found]

SETTINGS = "settings.toml"


def duration(seconds: float) -> str:
    for size, unit in ((3600, "h"), (60, "min")):
        if seconds >= size and seconds % size == 0:
            return f"{seconds // size:g} {unit}"
    return f"{seconds:g} s"


def constants(tree: ast.Module) -> dict:
    """Module-level literals, with ``timedelta(minutes=n)`` read as seconds."""

    def value(node):
        if isinstance(node, ast.Tuple):
            return tuple(value(item) for item in node.elts)
        if isinstance(node, ast.Call) and [k.arg for k in node.keywords] == ["minutes"]:
            return ast.literal_eval(node.keywords[0].value) * 60
        return ast.literal_eval(node)

    found = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            try:
                found[node.targets[0].id] = value(node.value)
            except ValueError:
                continue  # not a literal, so not a tuning constant
    return found


def polling(path: str) -> dict:
    tree = ast.parse((root / path).read_text())
    if not any(isinstance(n, ast.ClassDef) and n.name == "Cadence" for n in tree.body):
        return {}  # the scheduler before the quiet/burst state machine
    c = constants(tree)

    def tiers(name):
        return {
            f"Change score {minimum:g}+": f"every {duration(seconds)}"
            for minimum, seconds in c[name]
        }

    before, _ = c["HOT_WINDOW"]
    if "HOT_CAPS" not in c:
        return {}  # the scheduler before the limits varied around a gate
    modes = {
        "Around every gate and deadline": {
            "From": f"{duration(-before)} before",
            **{
                f"Until {duration(end * 60)} after" if end else "Until the gate": (
                    f"at least every {duration(seconds)}"
                )
                for end, seconds in c["HOT_CAPS"]
            },
        },
        "Quiet": {
            **tiers("QUIET_BASE_INTERVALS"),
            "Backoff per idle poll": f"×{c['QUIET_BACKOFF']:g}",
            "Longest wait by day": duration(c["DAY_CAP_SECONDS"]),
            "Longest wait by night": duration(c["NIGHT_CAP_SECONDS"]),
        },
        "Burst": {
            "Starts at": f"change score {c['BURST_ENTRY_SCORE']:g}",
            **tiers("BURST_INTERVALS"),
            "Ends after": f"{c['BURST_EXIT_COUNT']} polls "
            f"below {c['BURST_LOW_SCORE']:g}",
        },
    }
    return {
        f"polling:{label}": {
            "kind": "polling",
            "label": label,
            "data": {"rules": [[name, rule] for name, rule in rules.items()]},
            "evidence": [{"kind": "file", "source": path}],
        }
        for label, rules in modes.items()
    }


root = Path(request.root)
entities, relationships = {}, []


def add(semester: str, item: str, entity: dict) -> None:
    if item in entities:
        raise SystemExit(f"{SETTINGS} lists {item} twice")
    entities[item] = entity | {"evidence": [{"kind": "file", "source": SETTINGS}]}
    if semester != item:
        relationships.append(
            {
                "id": f"contains:{item}",
                "kind": "contains",
                "from": semester,
                "to": item,
            }
        )


if request.subject_exists(SETTINGS):
    settings = tomllib.loads((root / SETTINGS).read_text())
    for name, config in settings.get("semesters", {}).items():
        semester = f"semester:{name}"
        term = parse_qs(urlsplit(config.get("registrar_url", "")).query).get("termid")
        data = {"termid": term[0]} if term else {}
        add(semester, semester, {"kind": "semester", "label": name, "data": data})
        for priority, gates in config.get("priorities", {}).items():
            for when, cohort in gates:
                data = {"at": when[:16], "priority": priority}
                item = f"gate:{name}/P{priority}/{cohort}"
                add(semester, item, {"kind": "gate", "label": cohort, "data": data})
        for when, label in config.get("deadlines", []):
            item = f"deadline:{name}/{label}"
            data = {"at": when[:16]}
            add(semester, item, {"kind": "deadline", "label": label, "data": data})
    for file in request.files():
        if file.startswith("src/") and file.endswith("/automation/scheduler.py"):
            entities |= polling(file)

result(entities=entities, relationships=relationships)
