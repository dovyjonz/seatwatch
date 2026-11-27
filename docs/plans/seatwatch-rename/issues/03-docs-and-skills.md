# 03: Rename docs, skills and agent guide

Status: resolved
Blocked by: 01, 02 (docs must describe the renamed code, CLI, units and env vars)
Size: mechanical
Touches: `.agents/skills/registrar-monitor-*` → `.agents/skills/seatwatch-*`, `AGENTS.md`, `README.md`, `docs/architecture.md`, `docs/operations.md`, `docs/plans/repository-restructure.md`, `workers/site/README.md`
Milestone: A

## Work

Follow spec section 2. Docs describe the system after the cutover (05, 06).

1. Rename the four skill folders `.agents/skills/registrar-monitor-{storage,telegram,dashboard,production}`
   → `.agents/skills/seatwatch-{…}`. In each `SKILL.md`: frontmatter `name:`, the
   description ("SeatWatch …"), the `#` heading, CLI commands, unit names, group name,
   paths. In the production skill, delete the "`registrar-monitor.service` is retired"
   remark (Decision 14).
2. `AGENTS.md`: skill list, `monitor --help` → `seatwatch --help`, any CLI or unit name.
   Names only; keep the structure.
3. `README.md`: title `# SeatWatch`, first paragraph, clone URL
   `https://github.com/dovyjonz/seatwatch` and `cd seatwatch`, every `monitor <cmd>`
   (including `status` and `analyze`, lines ~33, 44, 45).
4. `docs/architecture.md`: first paragraph; add a short "Naming" entry with the rules
   from spec section 2 (SeatWatch in prose and on the site; `seatwatch` for package,
   CLI, units, group, Worker; "registrar" only for the university registrar; the GCP
   project id stays `registrarmonitor`; `registrar-monitor.pages.dev` is a kept
   redirect).
5. `docs/operations.md`:
   - project root row → `/home/dmitry_s_ivanenko/seatwatch`;
   - shared group `registrarmonitor` → `seatwatch` (table near line 13 and ~141);
   - unit table and every `systemctl`/`journalctl -u`/`make deploy-vm UNIT=` use;
   - delete "`registrar-monitor.service` is retired; never revive it." (~23, Decision 14);
   - every `monitor <cmd>` (including `status`/`analyze` near 510–511), log file
     `seatwatch.log` (~263), `--cov=src/seatwatch` (~545), the Worker name;
   - keep the GCP project id `registrarmonitor` in the table;
   - keep the old-URL redirect paragraph (`https://registrar-monitor.pages.dev`,
     `--project-name registrar-monitor`) exactly as it is (Decision 10).
6. `docs/plans/repository-restructure.md`: title `# SeatWatch restructure`; CLI and unit
   names in the remaining steps. Leave the cleanup bullets that name real leftover
   objects as they are (`scripts/registrarmonitor-health.service` in the VM's git index,
   Workers `registrar-monitor-preview-images`, `monitor`, `noisy-water-fd35`), and add
   the current site Worker `registrar-monitor` to that Worker list; 05 and 06 delete
   those bullets when done. Leave `~/backups/pre-seatwatch-20261104`.
7. `workers/site/README.md`: Worker name and CLI names.

## Done when

- Spec criteria 1–4 hold for the whole repository, with only the allowed lines.
- `ls .agents/skills` shows only `seatwatch-*` folders, and each `SKILL.md` `name:` matches its folder.
- `make check` passes.

## Comments

- 2026-11-27: review added the group, the retired-unit line, `status`/`analyze`, `--cov`; removed a false claim that operations.md has the Node runtime path.
- 2026-11-27: resolved in 9c1aa8ae.
- 2026-11-27: to keep criteria 1–2 clean, the leftover Worker named monitor is written in italics (not backticks) in `repository-restructure.md`, and `operations.md` writes the SSH example as `--project $PROJECT_ID` pointing at the table, rather than repeating the GCP project id.
