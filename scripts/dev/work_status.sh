#!/usr/bin/env bash
# Show work that is not on origin/main yet, in every worktree and local branch.
# Read-only apart from `git fetch`. Run it with `make work-status`.
set -euo pipefail

BASE=origin/main
git fetch --quiet --prune origin || echo "warning: fetch failed; comparing with the last known $BASE"

summary() { # <revision> <uncommitted file count>
    local ahead notes=()
    ahead=$(git rev-list --count "$BASE..$1")
    if [ "$2" -gt 0 ]; then notes+=("$2 uncommitted files"); fi
    if [ "$ahead" -gt 0 ]; then
        notes+=("$ahead commits not on main")
        if [ -z "$(git branch -r --contains "$1")" ]; then notes+=("NOT PUSHED"); fi
    fi
    if [ ${#notes[@]} -eq 0 ]; then echo "nothing to land"; return; fi
    local IFS=';'
    local joined="${notes[*]}"
    echo "${joined//;/, }"
}

echo "Worktrees"
checked_out=" "
while IFS= read -r path; do
    if [ ! -d "$path" ]; then
        echo "  $path: folder is gone, run: git worktree prune"
        continue
    fi
    branch=$(git -C "$path" branch --show-current)
    checked_out+="$branch "
    dirty=$(git -C "$path" status --porcelain | wc -l | tr -d ' ')
    echo "  ${branch:-(no branch)}: $(summary "$(git -C "$path" rev-parse HEAD)" "$dirty")"
    echo "      $path"
done < <(git worktree list --porcelain | sed -n 's/^worktree //p')

echo "Branches without a worktree"
while IFS= read -r branch; do
    case "$checked_out" in *" $branch "*) continue ;; esac
    [ "$branch" = main ] || echo "  $branch: $(summary "refs/heads/$branch" 0)"
done < <(git for-each-ref --format='%(refname:short)' refs/heads)
