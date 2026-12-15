#!/usr/bin/env bash
# Serve the site through a Cloudflare Tunnel instead of open ports and certbot. Run as root on the server:
#   sudo bash tunnel-setup.sh <tunnel-id> <hostname> /path/to/<tunnel-id>.json
# The .json is the tunnel's credentials file from the machine that created the tunnel (`cloudflared tunnel
# create`, ~/.cloudflared/<id>.json): copy it here with scp, it is a secret. The DNS record for the hostname
# already points at the tunnel (`cloudflared tunnel route dns`), so moving the tunnel to this server keeps the
# address. cloudflared then talks to nginx on :80 over loopback.
set -euo pipefail

ID="${1:?usage: tunnel-setup.sh <tunnel-id> <hostname> <credentials.json>}"
HOST="${2:?hostname, e.g. liwago.example.com}"
CREDS="${3:?path to the tunnel credentials .json}"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "== cloudflared"
  curl -fsSL -o /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
  dpkg -i /tmp/cloudflared.deb
fi

echo "== tunnel config"
install -d -m 700 /etc/cloudflared
install -m 600 "$CREDS" "/etc/cloudflared/$ID.json"
cat > /etc/cloudflared/config.yml <<CONF
tunnel: $ID
credentials-file: /etc/cloudflared/$ID.json
ingress:
  - hostname: $HOST
    service: http://127.0.0.1:80
  - service: http_status:404
CONF
cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate

echo "== service"
if [ ! -f /etc/systemd/system/cloudflared.service ]; then
  cloudflared --config /etc/cloudflared/config.yml service install
else
  systemctl restart cloudflared
fi
systemctl enable --now cloudflared >/dev/null
sleep 3
systemctl is-active cloudflared
echo "Done: https://$HOST is served from this machine."
