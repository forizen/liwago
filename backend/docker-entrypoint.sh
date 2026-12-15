#!/bin/sh
# Starts the backend container: media folders, database migrations, then the API as the unprivileged user.
# `docker compose run --rm api python -m scripts.…` runs a one-off command instead (also as that user).
set -eu

mkdir -p /data/media/public /data/logs
# Photos shipped with the code: add new ones, update changed ones, never delete what admins uploaded.
cp -ru /app/media-shipped/. /data/media/ 2>/dev/null || true
chown -R app:app /data/media /data/logs

as_app() { exec setpriv --reuid=app --regid=app --init-groups "$@"; }

if [ "$#" -gt 0 ]; then
  as_app "$@"
fi

# Postgres only: brings the schema up to date (does nothing when it already is).
setpriv --reuid=app --regid=app --init-groups alembic upgrade head

# One worker: rate limits and the short-lived caches live in memory.
# Only nginx (the web container) talks to it; the client IP comes from X-Forwarded-For, read by the backend itself.
as_app uvicorn app.main:app --host 0.0.0.0 --port 8100 --workers 1 --no-proxy-headers
