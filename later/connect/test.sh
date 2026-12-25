#!/bin/sh
# Puts everything into a copy of the repository and tests it there. sh later/connect/test.sh [page]   (page: needs Playwright's WebKit)
# Prints the folder of the copy at the end. NODE, NODE_PATH (ws) as in tools/server-tests.sh.
set -e; cd "$(dirname "$0")/../.."; N=${NODE:-node}; W=$(mktemp -d); cp -r server tools accounts.js index.html sw.js *.png "$W"/ 2>/dev/null || true
$N later/connect/apply.cjs "$W"; cp later/connect/follow.py "$W/tools/"; cp later/connect/try.cjs "$W/server/"; cd "$W"; NODE=$N sh tools/server-tests.sh; [ "$1" != page ] || { python3 tools/accounts.py | grep -v ^PASS || true; python3 tools/follow.py; }; echo "copy: $W"
