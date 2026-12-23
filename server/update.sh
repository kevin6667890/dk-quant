#!/bin/sh
# Runs every minute as the unprivileged user "dkquant": take new server files from GitHub, but only if they parse.
set -e
cd /opt/dk-quant
git fetch -q --depth 1 origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] && exit 0
git show FETCH_HEAD:server/liq.cjs > /tmp/liq-new.cjs
node --check /tmp/liq-new.cjs
git reset -q --hard FETCH_HEAD
echo "updated to $(git rev-parse --short HEAD)"
