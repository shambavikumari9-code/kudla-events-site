#!/usr/bin/env bash
# Run on the server after you have changed something on GitHub:
#   bash ~/kudla-events-site/deploy/update.sh
# It downloads your latest changes and restarts the site. Events and settings are kept.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
sudo systemctl restart kudla
sleep 2
echo "Site status: $(systemctl is-active kudla)"
