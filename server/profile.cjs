'use strict';
// Where a program spends the processor's time: V8 looks a thousand times a second at what is running, for some seconds, and the time is added up by
// function. Only on request with the key (/status?pages=...&profile=front|back|arb&sec=20). lines: per connection % of the time, name, messages a second. Answer: share of the time it was not idle first,
// then [% of all, function, file:line:column], the function's own time and, in the second list, with everything it called.
const fs = require('fs'), path = require('path'); let busy = false;
// Processor time by thread of this program (dir task) or by program of the machine, % of one processor over sec seconds: what: 'threads' or 'programs'.
const ticks = d => { const m = new Map(); for (const p of fs.readdirSync(d)) if (p >= '0' && p < ':') try { const s = fs.readFileSync(`${d}/${p}/stat`, 'utf8'), k = s.lastIndexOf(')'), a = s.slice(k + 2).split(' '); m.set(p, [s.slice(s.indexOf('(') + 1, k), +a[11], +a[12]]); } catch { /* ended */ } return m; };
async function shares(what, sec) {
  const d = what === 'threads' ? '/proc/self/task' : '/proc', a = ticks(d), t = Date.now(), box = () => /^cpu +(.+)$/m.exec(fs.readFileSync('/proc/stat', 'utf8'))[1].split(' ').map(Number), b0 = box(); await new Promise(r => setTimeout(r, sec * 1000)); const b = ticks(d), s = (Date.now() - t) / 1000, b1 = box(), sum = b1.reduce((n, x, i) => n + (i < 8 ? x - b0[i] : 0), 0), out = [];
  for (const [p, [n, u, y]] of b) { const o = a.get(p) || [0, 0, 0], du = (u - o[1]) / s, dy = (y - o[2]) / s; if (du + dy >= .1) { let c = n; if (what === 'programs') try { c = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0').filter(x => /\.(cjs|sh|py)$/.test(x)).map(x => path.basename(x))[0] || n; } catch { } out.push([Math.round((du + dy) * 10) / 10, c, p, `user ${du.toFixed(1)} system ${dy.toFixed(1)}`]); } }
  return { of: 'one processor', list: out.sort((x, y) => y[0] - x[0]).slice(0, 30), box: Object.fromEntries(['user', 'nice', 'system', 'idle', 'disk', 'irq', 'softirq', 'stolen'].map((k, i) => [k, Math.round((b1[i] - b0[i]) / sum * 1000) / 10])) };
}
module.exports = async function profile(sec = 20) {
  const what = /^(threads|programs)(\d+)$/.exec(sec); if (what) return shares(what[1], Math.min(60, +what[2]));
  if (busy) throw Error('one is running'); busy = true; const { Session } = require('inspector'), s = new Session(), ask = (m, p) => new Promise((ok, no) => s.post(m, p, (e, r) => e ? no(Error(e.message)) : ok(r)));
  try {
    const { cost } = require('./stall.cjs'); cost.clear(); s.connect(); await ask('Profiler.enable'); await ask('Profiler.setSamplingInterval', { interval: 1000 }); await ask('Profiler.start'); const c = process.cpuUsage(), t = Date.now(); await new Promise(r => setTimeout(r, Math.max(1, Math.min(60, +sec || 20)) * 1000)); const u = process.cpuUsage(c), ms = Date.now() - t, { profile: p } = await ask('Profiler.stop');
    const by = new Map(p.nodes.map(n => [n.id, n])), up = new Map(); for (const n of p.nodes) for (const k of n.children || []) up.set(k, n.id); const n = p.samples.length, own = new Map(), all = new Map(), name = f => `${f.functionName || '(no name)'} ${f.url ? path.basename(f.url) + ':' + (f.lineNumber + 1) + ':' + (f.columnNumber + 1) : ''}`.trim();
    const count = new Map(); for (const id of p.samples) count.set(id, (count.get(id) || 0) + 1);
    for (const [id, k] of count) { const f = name(by.get(id).callFrame); own.set(f, (own.get(f) || 0) + k); const met = new Set(); for (let q = id; q; q = up.get(q)) { const g = name(by.get(q).callFrame); if (!met.has(g)) { met.add(g); all.set(g, (all.get(g) || 0) + k); } } }
    const list = m => [...m].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([f, k]) => [Math.round(k / n * 1000) / 10, f]); const lines = [...cost].sort((a, b) => b[1][1] - a[1][1]).slice(0, 60).map(([k, [n, x]]) => [Math.round(x / ms * 1000) / 10, k, Math.round(n / ms * 1000)]); return { seconds: Math.round(ms / 1000), cpu: Math.round((u.user + u.system) / 10 / ms) , own: list(own), all: list(all), lines };
  } finally { busy = false; s.disconnect(); }
};
