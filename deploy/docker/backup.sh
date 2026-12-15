#!/usr/bin/env bash
# Nightly Postgres backup for the Docker setup. Run from the repository root by cron, e.g.
#   0 3 * * * cd /srv/liwago-docker && bash deploy/docker/backup.sh >> backups/backup.log 2>&1
# Keeps BACKUP_DAYS days (default 30): the privacy policy promises «Backups: 30 days».
# Restore:  gunzip -c backups/liwago-<date>.sql.gz | docker compose exec -T db psql -U liwago -d liwago
set -euo pipefail

cd "$(dirname "$0")/../.."
DAYS="${BACKUP_DAYS:-30}"
mkdir -p backups
chmod 700 backups
FILE="backups/liwago-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U liwago -d liwago --no-owner | gzip > "$FILE.part"
mv "$FILE.part" "$FILE"
chmod 600 "$FILE"
find backups -name 'liwago-*.sql.gz' -mtime +"$DAYS" -delete
echo "$(date -Is) $FILE"
