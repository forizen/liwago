#!/usr/bin/env bash
# Build the frontend and ship frontend + backend to the LiwaGo test server. Run on the Mac, from anywhere:
#   LIWAGO_SSH=root@203.0.113.7 deploy/deploy.sh
# LIWAGO_SSH_KEY=~/.ssh/key picks the SSH key (default: your usual keys).
# LIWAGO_PLAYER=dev:alice makes every visitor the same demo player (default: device, one player per phone).
# Real sign-in (the server's .env has AUTH_MODE=supabase): LIWAGO_SUPABASE_URL=https://<ref>.supabase.co and
#   LIWAGO_SUPABASE_ANON_KEY=<anon / publishable key> (both public; Supabase → Project Settings → API).
# LIWAGO_RESET_DB=1 starts the server database over: the old liwago.db goes to backups/, then the seed runs.
#   Needed when the database tables changed (a new version) or when switching dev ↔ Supabase sign-in.
# The SSH user must be root or have sudo. The first time, run server-setup.sh on the server before this.
set -euo pipefail

SSH="${LIWAGO_SSH:?set LIWAGO_SSH, e.g. LIWAGO_SSH=root@203.0.113.7}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP=/srv/liwago
SSH_CMD=(ssh)
if [ -n "${LIWAGO_SSH_KEY:-}" ]; then SSH_CMD=(ssh -i "$LIWAGO_SSH_KEY" -o IdentitiesOnly=yes); fi
RSYNC=(rsync -az -e "${SSH_CMD[*]}" --rsync-path="sudo rsync")

PLAYER="${LIWAGO_PLAYER:-device}"
SUPABASE_URL="${LIWAGO_SUPABASE_URL:-}"
SUPABASE_KEY="${LIWAGO_SUPABASE_ANON_KEY:-}"
if { [ -n "$SUPABASE_URL" ] && [ -z "$SUPABASE_KEY" ]; } || { [ -z "$SUPABASE_URL" ] && [ -n "$SUPABASE_KEY" ]; }; then
  echo "set both LIWAGO_SUPABASE_URL and LIWAGO_SUPABASE_ANON_KEY, or neither" >&2; exit 1
fi
WANT_AUTH=dev
[ -n "$SUPABASE_URL" ] && WANT_AUTH=supabase

echo "== check the server signs in the same way ($WANT_AUTH)"
SERVER_AUTH="$("${SSH_CMD[@]}" "$SSH" "sudo sed -n 's/^AUTH_MODE=//p' $APP/backend/.env" | tr -d '[:space:]')"
if [ "$SERVER_AUTH" != "$WANT_AUTH" ]; then
  echo "the server's .env has AUTH_MODE=${SERVER_AUTH:-?}, this build is for $WANT_AUTH. Fix one of them (docs/deploy.md)." >&2
  exit 1
fi

cd "$ROOT/frontend"
# Shell variables win over .env.local, so a local dev:alice reaches the server only when asked for.
if [ "$WANT_AUTH" = supabase ]; then
  echo "== build frontend (real backend, Supabase sign-in)"
  VITE_API_MODE=http VITE_DEV_TOKEN= VITE_SUPABASE_URL="$SUPABASE_URL" VITE_SUPABASE_ANON_KEY="$SUPABASE_KEY" npm run build
else
  echo "== build frontend (real backend, player: $PLAYER)"
  VITE_API_MODE=http VITE_DEV_TOKEN="$PLAYER" VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run build
fi
if [ "$PLAYER" = device ] && grep -rq "dev:alice" dist; then echo "dist contains dev:alice, stopping" >&2; exit 1; fi

echo "== upload backend code (the server keeps its .env, database, media, logs)"
"${RSYNC[@]}" --delete \
  --exclude .env --exclude '*.db' --exclude '*.db-*' --exclude .venv --exclude media \
  --exclude logs --exclude backups --exclude __pycache__ --exclude .pytest_cache \
  "$ROOT/backend/" "$SSH:$APP/backend/"

echo "== upload place photos (only adds and updates)"
"${RSYNC[@]}" "$ROOT/backend/media/public/" "$SSH:$APP/backend/media/public/"

echo "== upload frontend"
"${RSYNC[@]}" --delete "$ROOT/frontend/dist/" "$SSH:$APP/www/"

echo "== upload the nightly backup script"
"${RSYNC[@]}" "$ROOT/deploy/backup-sqlite.sh" "$SSH:$APP/bin/"

echo "== install dependencies, seed on first run, restart"
"${SSH_CMD[@]}" "$SSH" "sudo bash -s" <<REMOTE
set -euo pipefail
chown -R liwago:liwago $APP
chmod 755 $APP/bin/backup-sqlite.sh
echo "0 0 * * * liwago $APP/bin/backup-sqlite.sh >> $APP/backups.log 2>&1" > /etc/cron.d/liwago-backup
chmod 644 /etc/cron.d/liwago-backup
cd $APP/backend
sudo -u liwago env HOME=$APP /usr/local/bin/uv sync --frozen --no-dev
if [ "${LIWAGO_RESET_DB:-}" = 1 ] && [ -f liwago.db ]; then
  systemctl stop liwago-api
  mkdir -p $APP/backups
  OLD=$APP/backups/liwago-before-reset-\$(date +%Y%m%d-%H%M%S).db
  mv liwago.db "\$OLD"
  rm -f liwago.db-wal liwago.db-shm
  chown liwago:liwago "\$OLD"
  echo "   old database moved to \$OLD"
fi
if [ ! -f liwago.db ]; then
  echo "   first run: seeding demo content"
  sudo -u liwago env HOME=$APP /usr/local/bin/uv run --frozen --no-dev python -m scripts.seed
fi
systemctl restart liwago-api
for i in \$(seq 1 20); do
  curl -fsS http://127.0.0.1:8100/api/v1/health >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS http://127.0.0.1:8100/api/v1/health && echo
REMOTE

echo "== copy server backups to backend/backups (an off-server copy)"
mkdir -p "$ROOT/backend/backups"
rsync -az -e "${SSH_CMD[*]}" "$SSH:$APP/backups/" "$ROOT/backend/backups/" || echo "   no backups yet"

echo "== done"
