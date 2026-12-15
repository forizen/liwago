#!/usr/bin/env bash
# Nightly backup of the LiwaGo test server: the SQLite database and uploaded media.
# deploy.sh installs it as /srv/liwago/bin/backup-sqlite.sh and /etc/cron.d/liwago-backup (00:00 UTC = 04:00 Dubai),
# then copies the server backups to backend/backups/ on the Mac. Run by hand: sudo -u liwago /srv/liwago/bin/backup-sqlite.sh
# Restore: stop liwago-api, gunzip the .db.gz over /srv/liwago/backend/liwago.db, untar media, start liwago-api.
set -euo pipefail

APP="${LIWAGO_APP:-/srv/liwago}"
DIR="${BACKUP_DIR:-$APP/backups}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y-%m-%d_%H%M)"
mkdir -p "$DIR"
cd "$DIR"

# sqlite3's online backup copies a consistent snapshot while the API keeps writing.
DB_OUT="$DIR/liwago-$STAMP.db"
"$APP/backend/.venv/bin/python" - "$APP/backend/liwago.db" "$DB_OUT" <<'PY'
import sqlite3, sys
src = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
ok = dst.execute("PRAGMA integrity_check").fetchone()[0]
dst.close(); src.close()
if ok != "ok":
    sys.exit(f"integrity_check: {ok}")
PY
gzip -f "$DB_OUT"

tar -czf "$DIR/media-$STAMP.tar.gz" -C "$APP/backend" media

find "$DIR" -name 'liwago-*.db.gz' -mtime +"$KEEP" -delete
find "$DIR" -name 'media-*.tar.gz' -mtime +"$KEEP" -delete
echo "OK: $DB_OUT.gz"
