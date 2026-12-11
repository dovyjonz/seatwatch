"""One SQLite store, as SQLite itself describes it.

The DDL embedded in the module that ``inputs.module`` names runs in an in-memory
database, and the tables, keys and indexes are read back through SQLite's pragmas.
"""

import ast
import sqlite3
from pathlib import Path

# The Projections CLI puts this module on PYTHONPATH.
from projections import request, result  # ty: ignore[import-not-found]

entities, relationships = {}, []


def link(kind: str, source: str, target: str, **data) -> None:
    item = {
        "id": f"{kind}:{source}->{target}",
        "kind": kind,
        "from": source,
        "to": target,
    }
    relationships.append(item | ({"data": data} if data else {}))


def load(path: str) -> sqlite3.Connection:
    db = sqlite3.connect(":memory:")
    for node in ast.walk(ast.parse((Path(request.root) / path).read_text())):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            if "CREATE TABLE" in node.value:
                db.executescript(node.value)
    return db


def describe(path: str) -> None:
    evidence = [{"kind": "file", "source": path}]
    db = load(path)
    tables = db.execute(
        "SELECT name, sql FROM sqlite_schema"
        " WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).fetchall()
    if not tables:
        raise SystemExit(f"{path} defines no tables")

    def add(owner: str, item: str, kind: str, label: str, data: dict) -> None:
        entities[item] = {
            "kind": kind,
            "label": label,
            "data": data,
            "evidence": evidence,
        }
        link("contains", owner, item)

    for table, _sql in tables:
        owner = f"table:{table}"
        entities[owner] = {
            "kind": "table",
            "label": table,
            "evidence": evidence,
        }
        columns = db.execute(f"PRAGMA table_info({table})").fetchall()
        key = [name for _, name, *_, pk in sorted(columns, key=lambda c: c[5]) if pk]
        for _, name, kind, not_null, default, pk in columns:
            data = {
                "type": kind,
                "nullable": not (not_null or pk),
                "primaryKey": bool(pk),
            }
            if default is not None:
                data["default"] = default
            add(owner, f"column:{table}.{name}", "column", name, data)
        if len(key) > 1:
            data = {"table": table, "columns": key}
            add(owner, f"primary-key:{table}", "primary-key", "PRIMARY KEY", data)
        for _, name, unique, origin, _partial in db.execute(
            f"PRAGMA index_list({table})"
        ).fetchall():
            if origin == "pk":
                continue
            names = [
                r[2] for r in db.execute(f"PRAGMA index_info({name})") if r[2] != ""
            ]
            # SQLite numbers the indexes behind UNIQUE constraints by position.
            label = name if origin == "c" else ", ".join(names)
            data = {
                "table": table,
                "columns": names,
                "type": "unique" if unique else "index",
            }
            add(owner, f"constraint:{table}/{label}", "constraint", label, data)
        for (
            _,
            _,
            target,
            column,
            principal,
            _on_update,
            on_delete,
            _,
        ) in db.execute(f"PRAGMA foreign_key_list({table})").fetchall():
            link(
                "foreign-key",
                f"column:{table}.{column}",
                f"column:{target}.{principal or column}",
                onDelete=on_delete,
            )


module = request.inputs["module"]
if request.subject_matches(f"src/*/{module}"):
    for file in request.files():
        if file.startswith("src/") and file.endswith(f"/{module}"):
            describe(file)

result(schema="database/v0", entities=entities, relationships=relationships)
