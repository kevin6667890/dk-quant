#!/bin/sh
# The page tests (Python, Playwright's WebKit), one after the other: they measure times, so never two at once on one machine. What fails
# gets a second try. Used by .github/workflows/page-tests.yml. sh tools/page-tests.sh [names, all without]   logs: $LOGS or /tmp/page-tests
cd "$(dirname "$0")/.."; export PYTHONUNBUFFERED=1 # some end with os._exit, which would throw away what is still in the buffer
L=${LOGS:-/tmp/page-tests}; mkdir -p "$L"; bad=0; [ $# -gt 0 ] || set -- v114 accounts v113 v110 v108 v105 v101 v111 v109 v107 v98t v114r v115 v116 v117 v118 v120 v127 v128 v129 v130 v131 v136 v140 follow arb
one() { s=$(date +%s); timeout -k 10 400 python3 "tools/$1.py" >"$L/$1.log" 2>&1; c=$?; grep -aq '^bad 0' "$L/$1.log" || c=1; echo "$1: $([ $c = 0 ] && echo ok || echo FAILED), $(grep -ac '^PASS' "$L/$1.log") right, $(($(date +%s) - s)) s"; return $c; }
for t in "$@"; do
  one "$t" && continue; grep -a '^FAIL' "$L/$t.log" | cut -c1-600; cp "$L/$t.log" "$L/$t.first.log"; echo "$t: once more"
  one "$t" || { bad=1; grep -a '^FAIL' "$L/$t.log" | cut -c1-600; echo "--- end of $t"; tail -n 25 "$L/$t.log" | cut -c1-600; }
done
exit $bad
