#!/usr/bin/env bash
# Check the shared host and report to Healthchecks.io.
set -euo pipefail

dry_run=0
case "${1:-}" in
    "") ;;
    --dry-run) dry_run=1 ;;
    -h | --help) echo "Usage: scripts/host_watch.sh [--dry-run]"; exit 0 ;;
    *) echo "Usage: scripts/host_watch.sh [--dry-run]" >&2; exit 2 ;;
esac
if (($# > 1)); then
    echo "Usage: scripts/host_watch.sh [--dry-run]" >&2
    exit 2
fi

disk_max="${HOST_WATCH_DISK_MAX:-85}"
swap_max="${HOST_WATCH_SWAP_MAX_MB:-1024}"
oom_minutes="${HOST_WATCH_OOM_MINUTES:-6}"
reboot_days="${HOST_WATCH_REBOOT_MAX_DAYS:-14}"
backup_hours="${HOST_WATCH_BACKUP_MAX_HOURS:-26}"
litestream_minutes="${HOST_WATCH_LITESTREAM_ERROR_MINUTES:-30}"
backup_glob="${HOST_WATCH_BACKUP_GLOB:-/home/ubuntu/backups/musicroom-*.dump}"
read -r -a containers <<< "${HOST_WATCH_CONTAINERS-musicroombot-bot-1 musicroombot-postgres-1}"

failures=()
ok() { printf 'OK: %s\n' "$1"; }
skip() { printf 'SKIP: %s\n' "$1"; }
fail() {
    failures+=("$1")
    printf 'FAIL: %s\n' "$1"
}

# Capture only whether a bounded query contains a match. Journal contents stay local.
journal_has_match() {
    local pattern=$1
    shift
    journalctl --no-pager --quiet "$@" 2>/dev/null |
        awk -v pattern="$pattern" '$0 ~ pattern {found=1} END {print found+0}'
}

file_mtime() {
    if [[ $OSTYPE == darwin* ]]; then
        stat -f %m "$1"
    else
        stat -c %Y -- "$1"
    fi
}

check_backup() {
    local newest="" newest_time=0 file mtime
    if ((dry_run)) && [[ ! ${HOST_WATCH_BACKUP_GLOB+x} && ! -d /home/ubuntu ]]; then
        skip "music room backup: default host account directory is absent"
        return
    fi
    while IFS= read -r file; do
        [[ -f $file ]] || continue
        if ! mtime=$(file_mtime "$file" 2>/dev/null); then
            fail "music room backup timestamp unavailable"
            return
        fi
        if [[ -z $newest ]] || ((mtime > newest_time)); then
            newest=$file
            newest_time=$mtime
        fi
    done < <(compgen -G "$backup_glob" || true)
    if [[ ! -s $newest ]]; then
        fail "newest music room backup is missing or empty"
    elif ((now - newest_time > backup_hours * 3600)); then
        fail "newest music room backup is older than ${backup_hours}h"
    else
        ok "music room backup"
    fi
}

if disk=$(df -Pk / 2>/dev/null | awk 'NR == 2 {sub(/%$/, "", $5); print $5}') &&
    [[ $disk =~ ^[0-9]+$ ]]; then
    if ((disk > disk_max)); then
        fail "root disk is ${disk}% full (limit ${disk_max}%)"
    else
        ok "root disk is ${disk}% full"
    fi
else
    fail "root disk usage unavailable"
fi

if [[ -r /proc/meminfo ]]; then
    swap_used=$(awk '/^SwapTotal:/ {total=$2} /^SwapFree:/ {free=$2} END {print (total-free)/1024}' /proc/meminfo)
elif [[ $OSTYPE == darwin* ]]; then
    swap_used=$(sysctl -n vm.swapusage 2>/dev/null |
        awk '{for (i=1; i<NF; i++) if ($i == "used") {print $(i+2)+0; break}}') || swap_used=""
else
    swap_used=""
fi
if [[ -z $swap_used ]]; then
    skip "swap usage unavailable"
elif awk -v used="$swap_used" -v max="$swap_max" 'BEGIN {exit !(used > max)}'; then
    fail "swap in use is ${swap_used} MiB (limit ${swap_max} MiB)"
else
    ok "swap in use is ${swap_used} MiB"
fi

systemd_available=1
if ((dry_run)) && [[ ! -d /run/systemd/system ]]; then
    systemd_available=0
fi

if ! command -v journalctl >/dev/null || ((! systemd_available)); then
    skip "kernel OOM checks: system journal is unavailable"
elif ! found=$(journal_has_match 'Out of memory|oom-kill' -k --since "-${oom_minutes}min"); then
    fail "kernel OOM check could not read the journal"
elif [[ $found == 1 ]]; then
    fail "kernel OOM kill in the last ${oom_minutes} minutes"
else
    ok "kernel OOM check"
fi

if ! command -v systemctl >/dev/null || ((! systemd_available)); then
    skip "SeatWatch units and Litestream errors: systemd system manager is unavailable"
elif ! units=$(systemctl list-units --state=failed --no-legend --no-pager --plain 'seatwatch*' 2>/dev/null); then
    fail "SeatWatch unit state unavailable"
else
    if [[ -n $units ]]; then
        fail "one or more SeatWatch units have failed"
    else
        ok "SeatWatch units"
    fi
    if ! systemctl is-active --quiet seatwatch-litestream.service 2>/dev/null; then
        skip "Litestream errors: unit is inactive"
    elif ! command -v journalctl >/dev/null; then
        skip "Litestream errors: journalctl is unavailable"
    elif ! found=$(journal_has_match '(^|[^[:alnum:]_])ERROR([^[:alnum:]_]|$)' \
        -u seatwatch-litestream.service --since "-${litestream_minutes}min"); then
        fail "Litestream error check could not read the journal"
    elif [[ $found == 1 ]]; then
        fail "Litestream logged an error in the last ${litestream_minutes} minutes"
    else
        ok "Litestream error check"
    fi
fi

if ! command -v docker >/dev/null; then
    skip "container health: docker is unavailable"
elif ((${#containers[@]} == 0)); then
    skip "container health: no containers configured"
else
    for container in "${containers[@]}"; do
        # Pin Docker to the local Unix socket, including in dry runs.
        if state=$(env -u DOCKER_CONTEXT docker --host unix:///var/run/docker.sock container inspect \
            --format '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' \
            -- "$container" 2>/dev/null) && [[ $state == "true healthy" ]]; then
            ok "container $container"
        else
            fail "container $container is not running and healthy"
        fi
    done
fi

now=$(date +%s)
reboot_flag=/var/run/reboot-required
if [[ ! -e $reboot_flag ]]; then
    ok "no reboot pending"
elif ! mtime=$(file_mtime "$reboot_flag" 2>/dev/null); then
    fail "pending reboot timestamp unavailable"
elif ((now - mtime > reboot_days * 86400)); then
    fail "reboot has been pending for more than ${reboot_days} days"
else
    ok "reboot pending within ${reboot_days}-day limit"
fi
check_backup

failed=${#failures[@]}
if ((failed)); then
    printf 'Host watch: %s failed checks\n' "$failed"
else
    printf 'Host watch: all clear\n'
fi
if ((dry_run)); then
    exit "$((failed > 0))"
fi
if [[ -z ${HOST_WATCH_URL:-} ]]; then
    echo "Host watch: HOST_WATCH_URL is required" >&2
    exit 1
fi
url=${HOST_WATCH_URL%/}
args=()
if ((failed)); then
    url+=/fail
    args=(--data-binary "$(printf '%s\n' "${failures[@]}")")
fi
if ! curl -q -fsS -m 10 --retry 3 ${args[@]+"${args[@]}"} -- "$url" >/dev/null 2>&1; then
    echo "Host watch: Healthchecks.io ping failed" >&2
    exit 1
fi
