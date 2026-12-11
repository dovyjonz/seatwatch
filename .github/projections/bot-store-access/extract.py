"""Which bot surface reaches which bot-store table, and through which operation.

Surfaces are the handlers and routes the bot registers plus its background work.
Calls are followed through the subscriptions package to SubscriptionStore. What
each operation reads and writes comes from SQLite's authorizer, including the
rows its foreign keys delete.
"""

import ast
import sqlite3
from pathlib import Path
from typing import TypeIs

# The Projections CLI puts this module on PYTHONPATH.
from projections import request, result  # ty: ignore[import-not-found]

# Background work that no handler or route registers: label -> method.
BACKGROUND = {
    "Channel report": "publish",
    "Pending batch recovery": "_recover_pending_batches",
    "Digest delivery": "dispatch_one",
}
ACTIONS = {
    sqlite3.SQLITE_INSERT: "writes",
    sqlite3.SQLITE_UPDATE: "writes",
    sqlite3.SQLITE_DELETE: "writes",
    sqlite3.SQLITE_READ: "reads",
}

entities = {}


type Method = ast.FunctionDef | ast.AsyncFunctionDef


def methods(tree: ast.Module) -> dict[str, Method]:
    return {
        item.name: item
        for node in tree.body
        if isinstance(node, ast.ClassDef)
        for item in node.body
        if isinstance(item, ast.FunctionDef | ast.AsyncFunctionDef)
    }


def strings(node: ast.AST) -> list[str]:
    return [
        n.value
        for n in ast.walk(node)
        if isinstance(n, ast.Constant) and isinstance(n.value, str)
    ]


class Store:
    """SubscriptionStore's operations and the tables each one touches."""

    def __init__(self, tree: ast.Module) -> None:
        self.methods = methods(tree)
        self.db = sqlite3.connect(":memory:")
        for ddl in strings(tree):
            if "CREATE TABLE" in ddl:
                self.db.executescript(ddl)
        rows = self.db.execute(
            "SELECT name FROM sqlite_schema"
            " WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
        )
        self.tables = {name for (name,) in rows}

    def access(self, name: str, seen: frozenset = frozenset()) -> set:
        """(``reads`` or ``writes``, table) pairs, through the methods it calls."""
        method = self.methods[name]
        found = set()
        for text in strings(method):
            sql = text.strip()
            if sql.split(" ")[0] in {"SELECT", "INSERT", "UPDATE", "DELETE"}:
                found |= self.authorized(sql)
        for node in ast.walk(method):
            if isinstance(node, ast.Attribute) and node.attr in self.methods:
                if node.attr not in seen | {name, "_initialize"}:
                    found |= self.access(node.attr, seen | {name})
        return found

    def authorized(self, sql: str) -> set:
        """Tables the statement names, and those its foreign keys delete from."""
        seen = set()

        def authorize(action, table, *_):
            if action in ACTIONS and table in self.tables:
                seen.add((ACTIONS[action], table))
            return sqlite3.SQLITE_OK

        def prepare(foreign_keys: str) -> set:
            seen.clear()
            self.db.set_authorizer(None)
            self.db.execute(f"PRAGMA foreign_keys = {foreign_keys}")
            self.db.set_authorizer(authorize)
            self.db.execute(f"EXPLAIN {sql}", [None] * sql.count("?")).fetchall()
            return set(seen)

        # Enforcing foreign keys also reads each parent table, which isn't access.
        cascades = {use for use in prepare("ON") if use[0] == "writes"}
        return prepare("OFF") | cascades


class Package:
    """The methods of the subscriptions package that lead to the store."""

    def __init__(self, trees: list[ast.Module], store: Store) -> None:
        self.store = store
        self.methods = {}
        self.aliases = {}
        for tree in trees:
            self.methods |= methods(tree)
        # `diagnostics=self.diagnostics.snapshot` hands a method on by keyword.
        for tree in trees:
            for node in ast.walk(tree):
                if isinstance(node, ast.keyword) and isinstance(
                    node.value, ast.Attribute
                ):
                    if node.value.attr in self.methods:
                        self.aliases[node.arg] = node.value.attr

    def operations(self, nodes, bound=None, seen=frozenset()) -> set[str]:
        """Store operations reachable from ``nodes``.

        ``bound`` holds boolean parameters the caller passed as constants, so a
        shared method such as ``_change_subscription`` follows only one branch.
        """
        bound = bound or {}
        found = set()
        for node in nodes:
            if (
                isinstance(node, ast.IfExp | ast.If)
                and isinstance(node.test, ast.Name)
                and node.test.id in bound
            ):
                taken = node.body if bound[node.test.id] else node.orelse
                taken = taken if isinstance(taken, list) else [taken]
                found |= self.operations(taken, bound, seen)
                continue
            if isinstance(node, ast.Attribute):
                owner = node.value
                owner_name = getattr(owner, "attr", getattr(owner, "id", None))
                if (
                    owner_name in {"store", "_store"}
                    and node.attr in self.store.methods
                ):
                    found.add(node.attr)
                    continue
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                found |= self.follow(node.func.attr, node.args, seen)
            found |= self.operations(ast.iter_child_nodes(node), bound, seen)
        return found

    def follow(self, name: str, args=(), seen=frozenset()) -> set[str]:
        name = self.aliases.get(name, name)
        method = self.methods.get(name)
        if method is None or name in seen:
            return set()
        params = [a.arg for a in method.args.args if a.arg != "self"]
        bound = {
            param: arg.value
            for param, arg in zip(params, args, strict=False)
            if isinstance(arg, ast.Constant) and isinstance(arg.value, bool)
        }
        return self.operations(method.body, bound, seen | {name})


def buttons(callback: Method):
    """Each callback-data branch, with the statements every button runs first."""
    shared = [s for s in callback.body if not is_dispatch(s)]
    for statement in callback.body:
        branch = statement if is_dispatch(statement) else None
        while branch is not None:
            yield strings(branch.test)[0], [*shared, *branch.body]
            following = branch.orelse[0] if len(branch.orelse) == 1 else None
            branch = following if is_dispatch(following) else None


def is_dispatch(node: ast.stmt | None) -> TypeIs[ast.If]:
    return isinstance(node, ast.If) and any(
        isinstance(n, ast.Name) and n.id == "data" for n in ast.walk(node.test)
    )


def surfaces(trees: list[ast.Module], package: Package):
    """(kind, label, store operations) for everything that can start work."""
    for tree in trees:
        for node in ast.walk(tree):
            if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)):
                continue
            handler = node.func.id
            target = next(
                (
                    a.attr
                    for a in node.args
                    if isinstance(a, ast.Attribute) and a.attr in package.methods
                ),
                None,
            )
            if target is None:
                continue
            name = next(iter(strings(node.args[0])), "")
            if handler == "CommandHandler":
                yield "command", f"/{name}", package.follow(target)
            elif handler == "MessageHandler":
                yield "message", "Text message", package.follow(target)
            elif handler == "ChatMemberHandler":
                yield "message", "Bot blocked", package.follow(target)
            elif handler == "Route":
                verb = strings(node.keywords[0].value)[0]
                yield "route", f"{verb} {name}", package.follow(target)
            elif handler == "CallbackQueryHandler":
                for data, body in buttons(package.methods[target]):
                    yield "button", f"button {data}", package.operations(body)
    for label, method in BACKGROUND.items():
        if method in package.methods:
            yield "background", label, package.follow(method)
    loop = package.methods.get("_delivery_loop")
    if loop and "cleanup" in package.store.methods:
        yield "background", "Retention cleanup", {"cleanup"}


root = Path(request.root)
if request.subject_matches("src/*/subscriptions/store.py"):
    files = [
        f
        for f in request.files()
        if f.startswith("src/") and "/subscriptions/" in f and f.endswith(".py")
    ]
    parsed = {f: ast.parse((root / f).read_text()) for f in files}
    store_file = next(f for f in files if f.endswith("/store.py"))
    store = Store(parsed.pop(store_file))
    package = Package(list(parsed.values()), store)
    for kind, label, operations in surfaces(list(parsed.values()), package):
        used = {use for name in operations for use in store.access(name)}
        # Finding the rows to change reads the table too; say only "writes".
        access = {table: "reads" for verb, table in used if verb == "reads"}
        access |= {table: "writes" for verb, table in used if verb == "writes"}
        entities[f"surface:{label}"] = {
            "kind": kind,
            "label": label,
            "data": {"through": sorted(operations), "access": access},
            "evidence": [{"kind": "file", "source": store_file}],
        }

result(entities=entities)
