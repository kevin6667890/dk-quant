'use strict';
// Where a program spends the processor's time: V8 looks a thousand times a second at what is running, for some seconds, and the time is added up by
// function. Only on request with the key (/status?pages=...&profile=front|back|arb&sec=20). Answer: share of the time it was not idle first,
// then [% of all, function, file:line:column], the function's own time and, in the second list, with everything it called.
const path = require('path'); let busy = false;
module.exports = async function profile(sec = 20) {
  if (busy) throw Error('one is running'); busy = true; const { Session } = require('inspector'), s = new Session(), ask = (m, p) => new Promise((ok, no) => s.post(m, p, (e, r) => e ? no(Error(e.message)) : ok(r)));
  try {
    s.connect(); await ask('Profiler.enable'); await ask('Profiler.setSamplingInterval', { interval: 1000 }); await ask('Profiler.start'); const c = process.cpuUsage(), t = Date.now(); await new Promise(r => setTimeout(r, Math.max(1, Math.min(60, +sec || 20)) * 1000)); const u = process.cpuUsage(c), ms = Date.now() - t, { profile: p } = await ask('Profiler.stop');
    const by = new Map(p.nodes.map(n => [n.id, n])), up = new Map(); for (const n of p.nodes) for (const k of n.children || []) up.set(k, n.id); const n = p.samples.length, own = new Map(), all = new Map(), name = f => `${f.functionName || '(no name)'} ${f.url ? path.basename(f.url) + ':' + (f.lineNumber + 1) + ':' + (f.columnNumber + 1) : ''}`.trim();
    const count = new Map(); for (const id of p.samples) count.set(id, (count.get(id) || 0) + 1);
    for (const [id, k] of count) { const f = name(by.get(id).callFrame); own.set(f, (own.get(f) || 0) + k); const met = new Set(); for (let q = id; q; q = up.get(q)) { const g = name(by.get(q).callFrame); if (!met.has(g)) { met.add(g); all.set(g, (all.get(g) || 0) + k); } } }
    const list = m => [...m].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([f, k]) => [Math.round(k / n * 1000) / 10, f]); return { seconds: Math.round(ms / 1000), cpu: Math.round((u.user + u.system) / 10 / ms) , own: list(own), all: list(all) };
  } finally { busy = false; s.disconnect(); }
};
