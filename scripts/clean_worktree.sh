#!/usr/bin/env bash
# Strip heavy regenerable artifacts from a Git worktree (for example on T3 thread settle).
# Refuses to modify the main checkout.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")

if [ "$root" = "$main" ]; then
    echo "Refusing to run worktree-clean in the main checkout ($main)." >&2
    exit 0
fi

rm -rf \
    "$root/.venv" \
    "$root/frontend/node_modules" \
    "$root/workers/site/node_modules" \
    "$root/output" \
    "$root/.pytest_cache" \
    "$root/.ruff_cache" \
    "$root/frontend/public/.vite"

# Remove duplicated registrar_archive copies only when the canonical archive exists in main.
if [ -e "$root/data/registrar_archive" ] && [ -d "$main/data/registrar_archive" ]; then
    rm -rf "$root/data/registrar_archive"
fi
