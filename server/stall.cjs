'use strict';
// When this program stands still for more than 0.3 s: what it was doing, written down (since program 67; /status?...&log=, kind "stall").
// Loaded before everything else, because it puts a clock on the callbacks of timers and connections, on the big JSON texts, on synchronous
// file work and on the memory clean-up of Node. Own work of 30 ms and more is remembered with the first characters of its code.
// Written: ms: how long · cpu: ms this program itself was computing · queue: ms its main thread was ready and got no processor ·
// box: the machine in the same time, % of both processors: user, nice, system, disk (waiting for it), stolen (taken by Amazon), idle ·
// did: [what, ms] · faults: memory that had to be read back from the disk. cpu near ms: own code, see did. Small cpu, large queue:
// others had the processors. Both small: disk or Amazon, see box.
const fs = require('fs'), { performance, PerformanceObserver } = require('perf_hooks');
const LIMIT = 300, STEP = 200, LEAST = 30, MOST = 20, nowMs = () => performance.now(), read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
let did = []; const note = (what, ms) => { if (ms >= LEAST) { if (did.length > 40) did.shift(); did.push([nowMs(), what, Math.round(ms)]); } };
const label = f => String(f).replace(/\s+/g, ' ').slice(0, 90);
// what() is only asked when it took long
function timed(what, f, self, args, key) { const t = nowMs(); try { return f.apply(self, args); } finally { const ms = nowMs() - t; if (key !== undefined) { const c = cost.get(key); if (c) { c[0]++; c[1] += ms; } else if (cost.size < 500) cost.set(key, [1, ms]); } if (ms >= LEAST) note(what(), ms); } }
const cost = new Map(); // per connection: messages and ms, for profile.cjs

function clocks() {
  for (const n of ['setTimeout', 'setInterval', 'setImmediate']) {
    const old = globalThis[n], mine = function (f, ...a) { return typeof f !== 'function' ? old(f, ...a) : old(function (...x) { return timed(() => n + ' ' + label(f), f, this, x); }, ...a); };
    for (const k of Reflect.ownKeys(old)) if (!(k in mine)) Object.defineProperty(mine, k, Object.getOwnPropertyDescriptor(old, k)); globalThis[n] = mine; // util.promisify(setTimeout)
  }
  const { parse, stringify } = JSON;
  JSON.parse = function (t, r) { if (!(t?.length > 20000)) return parse(t, r); const at = nowMs(); try { return parse(t, r); } finally { const ms = nowMs() - at; if (ms >= LEAST) note(`JSON.parse ${Math.round(t.length / 1024)} KB: ${String(t).slice(0, 50)}`, ms); } };
  JSON.stringify = function (v, r, s) { const at = nowMs(), t = stringify(v, r, s); if (t?.length > 20000) { const ms = nowMs() - at; if (ms >= LEAST) note(`JSON.stringify ${Math.round(t.length / 1024)} KB: ${t.slice(0, 50)}`, ms); } return t; };
  for (const n of ['readFileSync', 'writeFileSync', 'appendFileSync', 'renameSync', 'unlinkSync', 'readdirSync', 'statSync', 'statfsSync', 'fsyncSync']) { const old = fs[n]; if (old) fs[n] = function (...a) { return timed(() => n + ' ' + String(a[0]).split('/').slice(-2).join('/'), old, this, a); }; }
  const zlib = require('zlib'); for (const n of ['gzipSync', 'gunzipSync', 'inflateRawSync']) { const old = zlib[n]; zlib[n] = function (...a) { return timed(() => n + ' ' + Math.round((a[0]?.length || 0) / 1024) + ' KB', old, this, a); }; }
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) note('memory clean-up ' + (e.detail?.kind ?? e.kind), e.duration); }).observe({ entryTypes: ['gc'] }); } catch { }
}

function machine() { const a = /^cpu +(.+)$/m.exec(read('/proc/stat'))?.[1].split(' ').map(Number); return a ? { user: a[0], nice: a[1], system: a[2] + a[5] + a[6], disk: a[4], stolen: a[7], idle: a[3] } : null; }
function own() { const c = process.cpuUsage(), s = read('/proc/self/schedstat').split(' '); return { cpu: (c.user + c.system) / 1000, queue: +s[1] / 1e6 || 0, faults: process.resourceUsage().majorPageFault }; } // schedstat: of the main thread

// Which programs of this machine used the processors: since the last look, at most five seconds old when it is asked. Only the program in the back does it.
let seen = new Map(), seenAt = 0;
function look() {
  const m = new Map(); let l; try { l = fs.readdirSync('/proc'); } catch { return []; }
  for (const p of l) if (p >= '0' && p < ':') { const s = read(`/proc/${p}/stat`), k = s.lastIndexOf(')'); if (k < 0) continue; const a = s.slice(k + 2).split(' '); m.set(p + ' ' + a[19], [s.slice(s.indexOf('(') + 1, k), (+a[11] + +a[12]) * 10, p]); }
  const out = [], sec = (Date.now() - seenAt) / 1000; if (seenAt) for (const [k, [n, ms, p]] of m) { const d = ms - (seen.get(k)?.[1] || 0); if (d >= 50) { const c = read(`/proc/${p}/cmdline`).split('\0').find(x => /\.(cjs|sh|py)$/.test(x)); out.push([c ? c.split('/').pop() : n, d]); } }
  seen = m; seenAt = Date.now(); return { seconds: Math.round(sec * 10) / 10, ms: out.sort((a, b) => b[1] - a[1]).slice(0, 6) };
}

// who: name in the record; tell(x) gets it
module.exports = function createStall(who, tell, { top = false, clock = true } = {}) {
  if (clock) clocks(); let at = nowMs(), box = machine(), me = own(), n = 0, more = 0;
  const loop = setInterval(() => {
    const t = nowMs(), ms = t - at - STEP, b = machine(), o = own();
    if (ms > LIMIT) { if (n >= MOST) more++; else { n++; const d = {}; let all = 0; if (b && box) { for (const k in b) all += d[k] = b[k] - box[k]; for (const k in d) d[k] = Math.round(d[k] / (all || 1) * 100); }
      const from = at; setImmediate(() => { const x = { who, at: new Date(Date.now() - (nowMs() - from)).toISOString().slice(11, 23), ms: Math.round(ms), cpu: Math.round(o.cpu - was.cpu), queue: Math.round(o.queue - was.queue), faults: o.faults - was.faults, box: d, did: did.filter(q => q[0] >= from).map(q => q.slice(1)).sort((a, b) => b[1] - a[1]).slice(0, 6) }; if (top) x.programs = look(); tell(x); }); } } // the clean-up of memory is told a moment later
    const was = me; at = nowMs(); box = b; me = o;
  }, STEP);
  const rest = setInterval(() => { if (more) tell({ who, notWritten: more }); n = more = 0; }, 300000); loop.unref(); rest.unref();
  if (top) { look(); setInterval(look, 5000).unref(); }
  return { note, look };
};
Object.assign(module.exports, { timed, cost });
