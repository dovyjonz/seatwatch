#!/usr/bin/env bash
# Install Node dependencies for a workspace subdirectory, cloning the main
# checkout's node_modules via APFS copy-on-write when inside a Git worktree
# with an identical package-lock.json (0 extra physical disk bytes).
set -euo pipefail

subdir="${1:?usage: bootstrap_node.sh <subdir>}"
root=$(git rev-parse --show-toplevel)
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")

if [ "$root" != "$main" ] \
    && [ -d "$main/$subdir/node_modules" ] \
    && [ -f "$main/$subdir/package-lock.json" ] \
    && [ -f "$root/$subdir/package-lock.json" ] \
    && cmp -s "$main/$subdir/package-lock.json" "$root/$subdir/package-lock.json"; then
    rm -rf "$root/$subdir/node_modules"
    if cp -cR "$main/$subdir/node_modules" "$root/$subdir/node_modules" 2>/dev/null; then
        echo "Cloned $subdir/node_modules from main checkout (APFS CoW)"
        exit 0
    fi
    rm -rf "$root/$subdir/node_modules"
fi

npm ci --prefix "$subdir"
