#!/bin/bash
set -e

case "${1:-}" in
    "") NO_SYNC=0 ;;
    --no-sync) NO_SYNC=1 ;;
    -h | --help) echo "Usage: scripts/setup_vps.sh [--no-sync]"; exit 0 ;;
    *) echo "Usage: scripts/setup_vps.sh [--no-sync]" >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ]; then
    echo "Usage: scripts/setup_vps.sh [--no-sync]" >&2
    exit 2
fi

echo "Setting up SeatWatch on VPS..."

# Ensure uv is installed
if (( ! NO_SYNC )) && ! command -v uv &> /dev/null; then
    echo "Installing uv..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
fi

# Navigate to project root
cd "$(dirname "$0")/.."
PROJECT_ROOT=$(pwd)

# Account the services run as. Defaults to the invoking user; set RUNTIME_USER
# when an operator runs this script for a different runtime account.
RUNTIME_USER="${RUNTIME_USER:-$USER}"
if command -v getent >/dev/null 2>&1; then
    RUNTIME_HOME=$(getent passwd "$RUNTIME_USER" | cut -d: -f6)
elif command -v dscacheutil >/dev/null 2>&1; then
    RUNTIME_HOME=$(dscacheutil -q user -a name "$RUNTIME_USER" | sed -n 's/^dir: //p')
else
    RUNTIME_HOME=""
fi
if [ -z "$RUNTIME_HOME" ]; then
    echo "Error: could not find a home directory for RUNTIME_USER=$RUNTIME_USER" >&2
    exit 1
fi

RUNTIME_UID=$(id -u "$RUNTIME_USER")

# Resource limits (override from the environment when running this script).
# The website build runs in its own user-manager scope with its own cap, so the
# poller stays small; these caps keep a leak from taking the whole VM.
SCHEDULER_MEMORY_HIGH="${SCHEDULER_MEMORY_HIGH:-600M}"
SCHEDULER_MEMORY_MAX="${SCHEDULER_MEMORY_MAX:-800M}"
BOT_MEMORY_HIGH="${BOT_MEMORY_HIGH:-300M}"
BOT_MEMORY_MAX="${BOT_MEMORY_MAX:-400M}"
TUNNEL_MEMORY_HIGH="${TUNNEL_MEMORY_HIGH:-96M}"
TUNNEL_MEMORY_MAX="${TUNNEL_MEMORY_MAX:-128M}"
LITESTREAM_MEMORY_HIGH="${LITESTREAM_MEMORY_HIGH:-128M}"
LITESTREAM_MEMORY_MAX="${LITESTREAM_MEMORY_MAX:-192M}"
# Keep the V8 heap below the website build scope's memory cap (1G on OVH).
NODE_MAX_OLD_SPACE_MB="${NODE_MAX_OLD_SPACE_MB:-768}"
# glibc keeps one malloc arena per thread; two are enough here and keep RSS small
# (the poller and bot use worker threads).
MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
SEATWATCH_SLICE_MEMORY_HIGH="${SEATWATCH_SLICE_MEMORY_HIGH:-1200M}"
SEATWATCH_SLICE_MEMORY_MAX="${SEATWATCH_SLICE_MEMORY_MAX:-1500M}"
SEATWATCH_SLICE_CPU_WEIGHT="${SEATWATCH_SLICE_CPU_WEIGHT:-50}"
RUNTIME_SLICE_MEMORY_MAX="${RUNTIME_SLICE_MEMORY_MAX:-1100M}"
RUNTIME_SLICE_CPU_WEIGHT="${RUNTIME_SLICE_CPU_WEIGHT:-20}"
HOST_WATCH_USER="${HOST_WATCH_USER:-ubuntu}"
HOST_WATCH_ENV_FILE="${HOST_WATCH_ENV_FILE:-/etc/host-watch.env}"
HOST_WATCH_CALENDAR="${HOST_WATCH_CALENDAR:-*-*-* *:00/5:00}"

if [ ! -f "$PROJECT_ROOT/.env" ]; then
    echo "Warning: .env was not found at $PROJECT_ROOT/.env"
    echo "Create it from .env.example and set TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_WEBHOOK_URL, and TELEGRAM_WEBHOOK_SECRET before enabling Telegram sends."
fi

echo "Project root: $PROJECT_ROOT"
if (( ! NO_SYNC )); then
    echo "Installing dependencies..."
    uv sync --locked

    # Website build scopes need the runtime user's systemd manager even when
    # nobody is logged in.
    if ! loginctl show-user "$RUNTIME_USER" --property=Linger 2>/dev/null | grep -q '=yes'; then
        if ! sudo -n loginctl enable-linger "$RUNTIME_USER" 2>/dev/null; then
            echo "Warning: could not enable lingering; run: sudo loginctl enable-linger $RUNTIME_USER" >&2
        fi
    fi
fi

echo "For a make-free runtime diagnostic, run:"
echo "  ./scripts/runtime_doctor.sh"

cat > scripts/seatwatch.slice <<EOF
[Unit]
Description=SeatWatch services

[Slice]
MemoryHigh=$SEATWATCH_SLICE_MEMORY_HIGH
MemoryMax=$SEATWATCH_SLICE_MEMORY_MAX
CPUWeight=$SEATWATCH_SLICE_CPU_WEIGHT
EOF

cat > "scripts/user-$RUNTIME_UID.slice.d-seatwatch.conf" <<EOF
[Slice]
CPUWeight=$RUNTIME_SLICE_CPU_WEIGHT
MemoryMax=$RUNTIME_SLICE_MEMORY_MAX
EOF

cat > scripts/seatwatch.service <<EOF
[Unit]
Description=SeatWatch Polling Daemon
After=network.target

[Service]
Type=simple
Slice=seatwatch.slice
User=$RUNTIME_USER
WorkingDirectory=$PROJECT_ROOT
EnvironmentFile=-$PROJECT_ROOT/.env
Environment="PATH=$RUNTIME_HOME/.local/bin:$RUNTIME_HOME/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
Environment=XDG_RUNTIME_DIR=/run/user/$RUNTIME_UID
Environment=MALLOC_ARENA_MAX=$MALLOC_ARENA_MAX
Environment=NODE_OPTIONS=--max-old-space-size=$NODE_MAX_OLD_SPACE_MB
ExecStart=$PROJECT_ROOT/.venv/bin/seatwatch schedule
MemoryHigh=$SCHEDULER_MEMORY_HIGH
MemoryMax=$SCHEDULER_MEMORY_MAX
OOMScoreAdjust=-500
CPUWeight=200
IOWeight=200
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=seatwatch

[Install]
WantedBy=multi-user.target
EOF

cat > scripts/seatwatch-bot.service <<EOF
[Unit]
Description=SeatWatch Telegram Subscription Bot
Wants=network-online.target seatwatch-tunnel.service
After=network-online.target seatwatch.service seatwatch-tunnel.service

[Service]
Type=simple
Slice=seatwatch.slice
User=$RUNTIME_USER
WorkingDirectory=$PROJECT_ROOT
EnvironmentFile=-$PROJECT_ROOT/.env
Environment="PATH=$RUNTIME_HOME/.local/bin:$RUNTIME_HOME/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
Environment=MALLOC_ARENA_MAX=$MALLOC_ARENA_MAX
ExecStart=$PROJECT_ROOT/.venv/bin/seatwatch bot
MemoryHigh=$BOT_MEMORY_HIGH
MemoryMax=$BOT_MEMORY_MAX
OOMScoreAdjust=-200
CPUWeight=150
IOWeight=150
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=seatwatch-bot

[Install]
WantedBy=multi-user.target
EOF

cat > scripts/seatwatch-tunnel.service <<EOF
[Unit]
Description=SeatWatch Cloudflare Tunnel for the Telegram webhook
Wants=network-online.target
After=network-online.target
Before=seatwatch-bot.service

[Service]
Type=simple
Slice=seatwatch.slice
User=$RUNTIME_USER
WorkingDirectory=$PROJECT_ROOT
Environment="PATH=$RUNTIME_HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
# Go soft heap target, below MemoryHigh, so the runtime collects before throttling.
Environment=GOMEMLIMIT=80MiB
ExecStart=/usr/bin/env cloudflared tunnel --no-autoupdate --config $PROJECT_ROOT/scripts/cloudflared-config.yml run
MemoryHigh=$TUNNEL_MEMORY_HIGH
MemoryMax=$TUNNEL_MEMORY_MAX
CPUWeight=75
IOWeight=75
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=seatwatch-tunnel

[Install]
WantedBy=multi-user.target
EOF

cat > scripts/seatwatch-litestream.service <<EOF
[Unit]
Description=SeatWatch Litestream Replication to R2
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
Slice=seatwatch.slice
User=$RUNTIME_USER
WorkingDirectory=$PROJECT_ROOT
EnvironmentFile=-$PROJECT_ROOT/.env
# Go soft heap target, below MemoryHigh, so the runtime collects before throttling.
Environment=GOMEMLIMIT=96MiB
ExecStart=/usr/bin/litestream replicate -config $PROJECT_ROOT/scripts/litestream.yml
MemoryHigh=$LITESTREAM_MEMORY_HIGH
MemoryMax=$LITESTREAM_MEMORY_MAX
# Replication is background work: yield CPU and disk to the poller and bot, and be
# the first system service the kernel kills (it restarts and resumes from its WAL position).
Nice=10
CPUWeight=50
IOWeight=50
OOMScoreAdjust=200
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=seatwatch-litestream

[Install]
WantedBy=multi-user.target
EOF

cat > scripts/seatwatch-network-watchdog.service <<EOF
[Unit]
Description=SeatWatch Network Recovery Check
After=network-online.target

[Service]
Type=oneshot
Slice=seatwatch.slice
ExecStart=$PROJECT_ROOT/scripts/network_watchdog.sh
TimeoutStartSec=30
EOF

cat > scripts/seatwatch-network-watchdog.timer <<EOF
[Unit]
Description=Run SeatWatch Network Recovery Check

[Timer]
OnBootSec=2min
OnUnitActiveSec=1min
AccuracySec=10s
Persistent=true
Unit=seatwatch-network-watchdog.service

[Install]
WantedBy=timers.target
EOF

cat > scripts/host-watch.service <<EOF
[Unit]
Description=Shared host health check
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=$HOST_WATCH_USER
EnvironmentFile=$HOST_WATCH_ENV_FILE
ExecStart=$PROJECT_ROOT/scripts/host_watch.sh
EOF

cat > scripts/host-watch.timer <<EOF
[Unit]
Description=Run the shared host health check

[Timer]
OnCalendar=$HOST_WATCH_CALENDAR
Persistent=false

[Install]
WantedBy=timers.target
EOF

echo ""
echo "Setup complete."
echo "A systemd service file has been generated at scripts/seatwatch.service"
echo "The subscription bot unit is at scripts/seatwatch-bot.service"
echo "The webhook tunnel unit is at scripts/seatwatch-tunnel.service (configure scripts/cloudflared-config.yml from scripts/cloudflared-config.yml.template first)"
echo "The Litestream replication unit is at scripts/seatwatch-litestream.service (needs the litestream binary and R2 variables in .env)"
echo "The network watchdog units are at scripts/seatwatch-network-watchdog.service and scripts/seatwatch-network-watchdog.timer"
echo ""
echo "For OS-level tuning (zram swap, sysctls, journald, off-peak apt, cgroup delegation), see"
echo "scripts/tune_vm.sh (dry run by default) and the VM tuning section of docs/operations.md."
echo ""
echo "To install the generated units without activating them, run:"
echo "  sudo cp scripts/seatwatch.slice /etc/systemd/system/"
echo "  sudo install -D -m 0644 scripts/user-$RUNTIME_UID.slice.d-seatwatch.conf /etc/systemd/system/user-$RUNTIME_UID.slice.d/90-seatwatch.conf"
echo "  sudo cp scripts/seatwatch.service /etc/systemd/system/"
echo "  sudo cp scripts/seatwatch-bot.service /etc/systemd/system/"
echo "  sudo cp scripts/seatwatch-tunnel.service /etc/systemd/system/"
echo "  sudo cp scripts/seatwatch-litestream.service /etc/systemd/system/"
echo "  sudo cp scripts/seatwatch-network-watchdog.service /etc/systemd/system/"
echo "  sudo cp scripts/seatwatch-network-watchdog.timer /etc/systemd/system/"
echo "  sudo cp scripts/host-watch.service scripts/host-watch.timer /etc/systemd/system/  # shared host only"
echo "  sudo systemctl daemon-reload"
echo ""
echo "This setup did not change any service's installed or active state."
echo "Installation and activation are separate operator-authorized operations."
echo "  sudo journalctl -u seatwatch -f  # to view live logs"
