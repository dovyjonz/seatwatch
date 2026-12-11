#!/usr/bin/env bash
# Every worktree shares the main checkout's PROGRESS.md, so a run has one state file.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
[ "$root" = "$main" ] && exit 0

link="$root/PROGRESS.md"
if [ -e "$link" ] && [ ! -L "$link" ]; then
    echo "error: $link is a separate copy; merge it into $main/PROGRESS.md and delete it" >&2
    exit 1
fi
ln -sfn "$main/PROGRESS.md" "$link"
