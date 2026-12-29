#!/bin/sh
# Runs every minute as the unprivileged user "dkquant": take new server files from GitHub, but only if they pass the tests and parse.
set -e
cd /opt/dk-quant
git fetch -q --depth 1 origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] && exit 0
# The tests on GitHub (.github/workflows/tests.yml) decide: passed, go on; failed, this version is never taken; running, look again in a
# minute. Without a result after 20 minutes (GitHub down, tests never started) the check below has to do, so nobody is locked out.
# Only commits that change server/ wait. GitHub answers 60 questions an hour, so a version that failed is remembered.
new=$(git rev-parse FETCH_HEAD); mark=.git/dk-update-$new
if ! git diff --quiet HEAD FETCH_HEAD -- server; then
  [ -f "$mark" ] || date +%s > "$mark"
  # One that failed is asked for again every 15 minutes, in case its tests were run once more; only a clear "success" counts then.
  again=; if [ "$(cat "$mark")" = failed ]; then [ -n "$(find "$mark" -mmin +15)" ] || exit 0; touch "$mark"; again=1; age=0; else age=$(( $(date +%s) - $(cat "$mark") )); fi
  d=$(curl -s -m 15 "https://api.github.com/repos/kevin6667890/dk-quant/commits/$new/check-runs?check_name=server-tests") || d=
  r=$(echo "$d" | grep -o '"conclusion": *"[a-z_]*"' | head -1 | cut -d'"' -f4) || r=
  case "$r" in
    success) ;;
    *) [ -z "$again" ] || exit 0;;
  esac
  case "$r" in
    success) ;;
    failure|timed_out|cancelled) echo failed > "$mark"; echo "tests failed: staying on $(git rev-parse --short HEAD)"; exit 0;;
    *) if [ "$age" -lt 1200 ]; then exit 0; fi # still going: 40 minutes at most (the job itself is stopped after 14)
       if [ "$age" -lt 2400 ] && echo "$d" | grep -q '"status": *"\(in_progress\|queued\)"'; then exit 0; fi;;
  esac
fi
for f in liq flow flow-back front link home quotes stall hyper snap-run profile push okx hist oi board trades whales sync download journal hl hlread levels mem lag traders follow watch live engine arb arb-run arb-engine arb-venues event event-run event-book keep-run twap-run twap-book depth; do git show FETCH_HEAD:server/$f.cjs > /tmp/$f-new.cjs; node --check /tmp/$f-new.cjs; done
git reset -q --hard FETCH_HEAD
echo "updated to $(git rev-parse --short HEAD)"
