'use strict';
// Where the memory of this program is, in MB: used and total are its own objects (total includes what is no longer needed and not yet
// cleaned up), outside is held by compression, sockets and files, rss is all of it. live(): cleans up first, so what is left is needed.
// guard(): systemd ends the program without warning at MemoryMax (600 MB, 1200 since 2026-12-28); well before that it saves everything and starts again.
const fs = require('fs'), v8 = require('v8'), vm = require('vm'), M = x => Math.round(x / 104857.6) / 10;
let gc = null; const now = () => { const m = process.memoryUsage(); return { rss: M(m.rss), total: M(m.heapTotal), used: M(m.heapUsed), outside: M(m.external) }; };
// pools: the C library's own memory (its main area and the extra ones of 64 MB); what is freed there is not always given back.
function pools() {
  let main = 0, extra = 0, n = 0, kind = ''; try { for (const l of fs.readFileSync('/proc/self/smaps', 'utf8').split('\n')) { const h = /^([0-9a-f]+)-([0-9a-f]+) (\S+) \S+ \S+ \S+\s*(.*)$/.exec(l); if (h) { const a = parseInt(h[1], 16); kind = h[4] === '[heap]' ? 'main' : h[4] === '' && h[3].startsWith('rw') && a % 67108864 === 0 && parseInt(h[2], 16) - a < 67108865 ? 'extra' : ''; if (kind === 'extra') n++; } else if (kind && l.startsWith('Rss:')) { const kb = +l.slice(4).replace('kB', ''); if (kind === 'main') main += kb; else extra += kb; } } } catch { return null; }
  return { main: Math.round(main / 1024), extra: Math.round(extra / 1024), n };
}
function live() { if (!gc) { v8.setFlagsFromString('--expose_gc'); gc = vm.runInNewContext('gc'); v8.setFlagsFromString('--no-expose_gc'); } const a = now(), t = Date.now(); gc(); return { before: a, after: now(), ms: Date.now() - t }; }
function guard(limit, restart) { let n = 0; setInterval(() => { n = process.memoryUsage().rss > limit * 1048576 ? n + 1 : 0; if (n === 3) live(); else if (n > 5) restart(); }, 60000).unref(); }
module.exports = { now, pools, live, guard };
