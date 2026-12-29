'use strict';
// The arbitrage simulation (arb-run.cjs) seen from liq.cjs: starts it, passes its picture on to the pages that look at it, starts it
// again when it ends or when its files change - without touching the quotes. Memory is shared with everything else here (systemd
// allows 1200 MB for all since 2026-12-28), so when that gets short this is the first to go. What counts there is memory of one's own, not the program files
// that all of them share; the system tells it (cgroup), and where it does not, the plain sizes are added up. Page: { op: 'arb', on: 1 or 0 } -> { k: 'arb', d } every 2 s.
const { fork } = require('child_process'), fs = require('fs'), path = require('path'), J = JSON.stringify, MIN = 60000, ROOM = 950, FILES = ['arb-run.cjs', 'arb-engine.cjs', 'arb-venues.cjs'].map(f => path.join(__dirname, f));
// api: { log, dir, others() -> MB used by the other processes, sendTo(ws, text), off (tests) }
let group = null; try { group = '/sys/fs/cgroup' + /^0::(.+)$/m.exec(fs.readFileSync('/proc/self/cgroup', 'utf8'))[1]; } catch { }
function own() { try { const s = fs.readFileSync(group + '/memory.stat', 'utf8'), n = k => +(new RegExp('^' + k + ' (\\d+)', 'm').exec(s)?.[1] || 0), max = +fs.readFileSync(group + '/memory.max', 'utf8'); return max > 0 ? { mb: Math.round((n('anon') + n('kernel')) / 1048576), max: Math.round(max / 1048576) } : null; } catch { return null; } }
module.exports = function createArb(api) {
  let child = null, last = null, status = null, curve = null, starts = 0, wait = 5000, timer = 0, stopped = false, since = 0, paused = '', tight = 0, used = 0, slowed = 0, looked = null; const pages = new Set(), code = () => { try { return FILES.map(f => fs.readFileSync(f, 'utf8')).join(); } catch { return ''; } }; let mine = code();
  function start() {
    if (stopped || child) return; paused = ''; since = Date.now(); starts++; mine = code(); const c = child = fork(FILES[0], [], { env: { ...process.env, DK_ARB: api.dir, DK_BACK: '', MALLOC_ARENA_MAX: '2' }, execPath: 'nice', execArgv: ['-n', '10', process.execPath, '--max-old-space-size=110', '--max-semi-space-size=8', '--single-threaded-gc'] });
    c.on('message', q => { if (c !== child) return; if (q.log) api.log(q.log); if (q.status) status = q.status; if (q.profile) { looked?.(q.profile); looked = null; } if (q.curve) { curve = q.curve; for (const w of pages) api.sendTo(w, J({ k: 'arb', curve })); } if (q.view) { last = J({ k: 'arb', d: q.view }); for (const w of pages) api.sendTo(w, last); } });
    c.on('error', e => api.log('arbitrage:', e.message)); c.on('exit', n => { if (c !== child) return; child = null; last = null; if (stopped) return; wait = Date.now() - since > 10 * MIN ? 5000 : Math.min(10 * MIN, wait * 2); api.log('arbitrage simulation ended', n, 'again in', wait / 1000, 's'); again(wait); });
    if (pages.size) tell();
  }
  const again = ms => { clearTimeout(timer); timer = setTimeout(start, ms); }, tell = () => { try { child?.connected && child.send({ watching: pages.size > 0 }, () => { }); } catch { } };
  function pause(why, ms) { paused = why; api.log('arbitrage simulation paused:', why); const c = child; child = null; last = null; c?.kill('SIGTERM'); for (const w of pages) api.sendTo(w, J({ k: 'arb', paused })); again(ms); }
  const watch = setInterval(() => {
    if (!child) return; if (code() !== mine) { api.log('arbitrage: new version'); const c = child; child = null; last = curve = status = null; c.kill('SIGTERM'); wait = 5000; again(1500); return; }
    const g = own(); used = g ? g.mb : api.others() + (status?.mb || 0) - 60; tight = used > (g ? Math.min(ROOM, g.max * .85) : ROOM) ? tight + 1 : 0; slowed = status?.machine?.stolen > 8 ? slowed + 1 : 0; if (slowed > 36) { slowed = 0; pause('服务器被亚马逊降速了，先让看板，一小时后再开', 60 * MIN); return; } if (tight > 2) { tight = 0; pause('服务器内存紧，先让看板，半小时后再开', 30 * MIN); }
  }, 5000); watch.unref();
  function message(ws, q) { if (q.op !== 'arb') return false; if (!q.on) { closed(ws); return true; } const first = !pages.size; pages.add(ws); if (last) api.sendTo(ws, last); if (curve) api.sendTo(ws, J({ k: 'arb', curve })); if (paused || !child) api.sendTo(ws, J({ k: 'arb', paused: paused || '正在启动' })); if (first || !last) tell(); return true; }
  function closed(ws) { if (pages.delete(ws) && !pages.size) { tell(); last = null; } }
  if (!api.off) again(20000); // the quotes first
  return { message, closed, profile: sec => new Promise(ok => { if (!child?.connected) return ok({ error: 'not running' }); looked = ok; child.send({ profile: sec }, () => { }); setTimeout(() => ok({ error: 'no answer' }), 75000); }), status: () => ({ on: !!child, allMB: used, starts, paused, minutes: child ? Math.round((Date.now() - since) / MIN) : 0, maxMB: own()?.max || null, ...status }), stop() { stopped = true; clearTimeout(timer); clearInterval(watch); child?.kill('SIGTERM'); }, start };
};
