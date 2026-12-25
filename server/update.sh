#!/bin/sh
# Runs every minute as the unprivileged user "dkquant": take new server files from GitHub, but only if they parse.
set -e
cd /opt/dk-quant
git fetch -q --depth 1 origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] && exit 0
for f in liq flow home push okx hist oi board trades whales sync download journal hl hlread levels mem lag traders; do git show FETCH_HEAD:server/$f.cjs > /tmp/$f-new.cjs; node --check /tmp/$f-new.cjs; done
git reset -q --hard FETCH_HEAD
echo "updated to $(git rev-parse --short HEAD)"
