# 04: Rename the GitHub repository and push

Status: resolved
Blocked by: 03 merged; owner's explicit go-ahead for the push and for the rename (both outward-facing)
Size: mechanical
Touches: GitHub repository `dovyjonz/registrar_monitor`; local `origin` remote; optionally the local folder
Milestone: B

## Work

1. Push the renamed code to `main` the way the owner normally does (`jj git push`), so
   the VM can fetch it in 05 (`deploy_vm.sh sync` needs the revision on the remote).
2. Rename the repository: `gh repo rename seatwatch --repo dovyjonz/registrar_monitor`.
   GitHub redirects the old URL, but nothing should rely on that.
3. Local remote: `jj git remote set-url origin https://github.com/dovyjonz/seatwatch`
   (keep the URL scheme the remote uses today: `jj git remote list`). Check with
   `jj git fetch`.
4. Optional, owner's choice (Decision 7): rename the local folder
   `Summer2026RegistrarMonitor/registrar_monitor`. After moving it, run `uv sync` to
   recreate `.venv` (a uv venv does not survive a move) and `make bootstrap` if npm
   tooling misbehaves.

The VM's remote is updated in 05.

## Done when

- Spec criterion 9 holds.
- `jj git fetch` succeeds against the new URL.

## Comments
- 2026-11-27: pushed main to bfea20ef (fast-forward from fa6d89db), renamed the repository to `dovyjonz/seatwatch`, set local `origin` to `https://github.com/dovyjonz/seatwatch`; `jj git fetch` succeeds. Step 4 (local folder rename) left to the owner.
