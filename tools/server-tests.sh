#!/bin/sh
# All server tests, each with an invented exchange, side by side (they mostly wait); one that fails gets a second try alone. Used by
# .github/workflows/tests.yml before the server takes a new version (server/update.sh). sh tools/server-tests.sh
cd "$(dirname "$0")/.."; export NODE_PATH=${NODE_PATH:-$PWD/node_modules}; NODE=${NODE:-node}; bad=0; L=$(mktemp -d)
for f in accounts.js arb.js server/*.cjs; do $NODE --check "$f" || bad=1; done
one() { timeout 240 $NODE tools/$1-test.cjs >$L/$1.log 2>&1; c=$?; grep -q '^FAIL\|^✗' $L/$1.log && c=1; echo $c >$L/$1; }
T="accounts traders raw unsure stops liqcheck hl whales levels oi queue journal limit sync room quiet follow watch live engine push arb event keep ledger settle feed twap stall split snap book big news story"
for t in $T; do one $t & done; wait
for t in $T; do [ "$(cat $L/$t)" = 0 ] || { echo "$t: once more"; one $t; }; if [ "$(cat $L/$t)" = 0 ]; then echo "$t: ok"; else echo "$t: FAILED"; bad=1; tail -30 $L/$t.log; fi; done
exit $bad
