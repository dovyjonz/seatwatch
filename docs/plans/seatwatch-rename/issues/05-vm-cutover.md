# 05: Run the VM under the new names

Status: resolved
Blocked by: 04; owner's explicit authorization for each production mutation (service state, checkout move, code sync, `/etc` changes, group rename, deletions)
Size: subtle
Touches: production VM: systemd units, `/etc` drop-ins, Linux group, checkout path, `.venv`, `~/.local/share/`, logs, git remote; local `.env` (`VM_PATH`); `docs/plans/repository-restructure.md` (delete the done health-unit bullet)
Milestone: B

## Work

Production. Read `docs/operations.md` (old version, as on the VM today) and the
production skill first; use their SSH and deploy commands. The SSH operator is `spook`,
the runtime user `dmitry_s_ivanenko`; the checkout is under the runtime user's home, so
moves and `/etc` changes need `sudo`. Never print `.env`, tokens or whole journals.
Confirm in `settings.toml` that no milestone window is near. The scheduler is stopped;
keep it stopped. Record what you find and anything that differs from these steps in
Comments.

1. **Inventory (read only).** `systemctl list-units 'registrarmonitor*' --all`,
   `systemctl list-unit-files 'registrarmonitor*'`, `sudo find /etc -name '*registrarmonitor*'`
   (files and `*.service.d`/`*.timer.d` directories), `getent group registrarmonitor`,
   `ls -d /home/*/.local/share/registrar-monitor 2>/dev/null`, the logs directory, and
   `git -C /home/dmitry_s_ivanenko/registrar_monitor remote -v`.
2. **Stop old units.** Stop and disable every `registrarmonitor*` unit (bot, tunnel,
   Litestream, network-watchdog timer and service, scheduler if loaded). The bot is
   offline until step 9.
3. **Group (Decision 12).** `sudo groupmod -n seatwatch registrarmonitor`. The GID is
   unchanged, so ownership and default ACLs stay valid; check `getent group seatwatch`
   lists both accounts. Running sessions see the new name after re-login.
4. **Move the checkout (Decision 6).** `sudo mv /home/dmitry_s_ivanenko/registrar_monitor
   /home/dmitry_s_ivanenko/seatwatch`; keep owners and modes (a `mv` within one
   filesystem does). Remove `seatwatch/.venv` (it holds old absolute paths). Update
   `VM_PATH` in the local `.env` to the new path without printing the file. Set the
   VM's remote: `git -C /home/dmitry_s_ivanenko/seatwatch remote set-url origin
   https://github.com/dovyjonz/seatwatch` (same scheme as step 1 showed).
5. **Sync code.** `make deploy-vm REV=<pushed rev>` (sync only, no `UNIT`). It fetches,
   checks out, runs `uv sync --locked` and `npm ci` when needed, as the operator. Check
   `.venv/bin/seatwatch --help` works and `.venv/bin/monitor` does not exist.
6. **Node runtime.** For each `~/.local/share/registrar-monitor` step 1 found, move it to
   `~/.local/share/seatwatch` in the same home (the Makefile's `RUNTIME_PATHS` looks
   there). Check `node --version` through that path.
7. **Remove old `/etc` files (Decision 5).** Remove every file and directory step 1's
   `find` listed: the `registrarmonitor*.service`/`.timer` unit files, the
   `registrarmonitor*.service.d/` directories, `90-registrarmonitor*` drop-ins (sysctl,
   tmpfiles, journald, timer drop-ins, `user@.service.d/90-registrarmonitor-delegate.conf`),
   the udev rule. Rename `/etc/default/zramswap.registrarmonitor.bak` to
   `/etc/default/zramswap.seatwatch.bak` (do not delete it: it holds the package
   default). `sudo systemctl daemon-reload`.
8. **Install new units, then tune.** In `/home/dmitry_s_ivanenko/seatwatch`, run
   `RUNTIME_USER=dmitry_s_ivanenko scripts/setup_vps.sh` as the operator (it runs
   `uv sync --locked` and checks lingering). Copy the six `scripts/seatwatch*` files to
   `/etc/systemd/system/` as it prints, `daemon-reload`, enable (do not start yet)
   `seatwatch-tunnel`, `seatwatch-bot`, `seatwatch-litestream`,
   `seatwatch-network-watchdog.timer`; leave `seatwatch.service` installed but stopped,
   as the scheduler was. Then run `scripts/tune_vm.sh` (dry run, review, apply): it
   reads the installed units and writes per-unit drop-ins that only apply to units
   started afterwards.
9. **Start** the four units above. Check `systemctl show seatwatch-bot.service -p
   MemoryMax -p OOMScoreAdjust` matches what operations expects.
10. **Clean up.** Delete `registrar_monitor.log*` in the logs directory (Decision 9).
    Remove the stale `scripts/registrarmonitor-health.service` from the VM's git index
    as the restructure plan describes, then delete that bullet from
    `docs/plans/repository-restructure.md` (that plan deletes steps when done).
11. **Check** spec criterion 10.

**Rollback** (if the bot, tunnel or Litestream will not start and the cause is not
quick to fix): stop the `seatwatch*` units and remove their files; move the checkout
back to `registrar_monitor`; check out the parent revision of the rename on the VM;
`uv sync --locked`; `groupmod -n registrarmonitor seatwatch`; restore the old units with
that revision's `setup_vps.sh` and `tune_vm.sh`; start them; reset `VM_PATH` and the VM
remote. Databases and `.env` are not touched by this ticket.

## Done when

- Spec criterion 10 holds.
- The restructure plan no longer mentions `registrarmonitor-health.service`.

## Comments

- 2026-11-27: review fixed the run order (tune before start), the operator vs runtime
  user, `RUNTIME_USER`, `.service.d` directories, the group, the VM remote, and the
  rollback after a moved checkout; removed a `make worker-check` on the VM, which
  operations forbids.
- 2026-11-27: done, owner-authorized as one run. Differences from the steps:
  no local `.env` existed, so `VM_*` were passed on the command line (`VM_SSH=gcloud`)
  and there was no `VM_PATH` to update; no `~/.local/share/registrar-monitor` (Node is
  `/usr/local/bin/node` v24.18.0), so step 6 was a no-op; no udev rule, zramswap
  backup or per-unit drop-ins existed. The VM had an uncommitted `allowScripts` block
  in `frontend/package.json` (kept: stashed for checkout, popped after) and three
  staged old unit files (all removed from the index). `npm ci` first failed: about
  4,600 files in `frontend/node_modules` were root-owned from a Nov 5 install; chowned
  back to `spook:seatwatch`. `tune_vm.sh --apply --skip zram` reproduced the previous
  state (no zram on this kernel). Bot, tunnel and Litestream were offline about
  3 minutes. Doctor: 24 passed, 2 warnings (missing but creatable data dirs), 0 failed.
- 2026-11-27: Litestream compaction to R2 completed at 11:36 with 0 errors. Criterion 10 holds except the bot `/start` reply, which the owner checks.
