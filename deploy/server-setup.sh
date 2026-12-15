#!/usr/bin/env bash
# One-time setup of the LiwaGo test server (Ubuntu/Debian). Run as root, from the copied deploy/ folder:
#   sudo bash server-setup.sh liwago.example.com
# Safe to run again: it keeps an existing backend .env and database.
set -euo pipefail

DOMAIN="${1:?usage: server-setup.sh <domain>, e.g. liwago.example.com}"
HERE="$(cd "$(dirname "$0")" && pwd)"
APP=/srv/liwago

echo "== packages"
apt-get update -qq
apt-get install -y -qq nginx certbot python3-certbot-nginx rsync curl openssl

echo "== user and folders"
id liwago >/dev/null 2>&1 || useradd --system --home-dir "$APP" --shell /usr/sbin/nologin liwago
mkdir -p "$APP/backend/media/public" "$APP/www"
chown -R liwago:liwago "$APP"

echo "== uv (Python package manager)"
if ! command -v uv >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
fi

echo "== backend .env"
if [ ! -f "$APP/backend/.env" ]; then
  PEPPER="$(openssl rand -base64 48 | tr -d '\n/+=')"
  sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__PEPPER__|$PEPPER|" "$HERE/backend.env.template" > "$APP/backend/.env"
  chown liwago:liwago "$APP/backend/.env"
  chmod 600 "$APP/backend/.env"
  echo "   written: $APP/backend/.env"
else
  echo "   kept existing $APP/backend/.env"
fi

echo "== nginx"
sed "s|__DOMAIN__|$DOMAIN|g" "$HERE/nginx-liwago.conf" > /etc/nginx/sites-available/liwago
ln -sf /etc/nginx/sites-available/liwago /etc/nginx/sites-enabled/liwago
nginx -t
systemctl reload nginx

echo "== systemd service"
cp "$HERE/liwago-api.service" /etc/systemd/system/liwago-api.service
systemctl daemon-reload
systemctl enable liwago-api >/dev/null

echo
echo "Done. Next, from the Mac: LIWAGO_SSH=<user@server> deploy/deploy.sh"
echo "Then HTTPS on the server: sudo certbot --nginx -d $DOMAIN"
