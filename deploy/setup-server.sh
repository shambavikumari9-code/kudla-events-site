#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu server (for example an Oracle Cloud free server).
# Run it from inside the downloaded project folder:
#   bash deploy/setup-server.sh your-name.duckdns.org
# It installs Node.js and Caddy (free HTTPS), opens the web ports, and registers the site
# as a service called "kudla". It does NOT start the site: create the .env file first.
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "Usage: bash deploy/setup-server.sh your-name.duckdns.org"
  exit 1
fi

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RUN_USER="$(id -un)"

echo "1/5  Installing Node.js 22 (skipped if already new enough)..."
if ! command -v node >/dev/null 2>&1 || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "     Node $(node -v)"

echo "2/5  Opening ports 80 and 443 in the server's own firewall..."
for port in 80 443; do
  sudo iptables -C INPUT -m state --state NEW -p tcp --dport "$port" -j ACCEPT 2>/dev/null \
    || sudo iptables -I INPUT 1 -m state --state NEW -p tcp --dport "$port" -j ACCEPT
done
if command -v netfilter-persistent >/dev/null 2>&1; then sudo netfilter-persistent save; fi

echo "3/5  Installing Caddy (it fetches a free HTTPS certificate by itself)..."
if ! command -v caddy >/dev/null 2>&1; then
  sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update
  sudo apt-get install -y caddy
fi
printf '%s {\n  reverse_proxy localhost:3000\n}\n' "$DOMAIN" | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl restart caddy

echo "4/5  Registering the site as a service called kudla..."
sudo tee /etc/systemd/system/kudla.service >/dev/null <<UNIT
[Unit]
Description=Kudla Events
After=network.target

[Service]
User=$RUN_USER
WorkingDirectory=$APP_DIR
ExecStart=$(command -v node) server.js
Restart=always

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
mkdir -p "$HOME/kudla-data"

echo "5/5  Done."
echo
echo "Next: create the settings file, then start the site:"
echo "  nano $APP_DIR/.env"
echo "  sudo systemctl enable --now kudla"
