'use strict';
// Programs beside the main one, seen from liq.cjs: event-run.cjs (announcements), keep-run.cjs (data that cannot be fetched later), twap-run.cjs (contracts that end) and snap-run.cjs (Hyperliquid's accounts). Starts
// one, starts it again when it ends or when its files change, and passes its state on to /status.
// api: { log, dir, off (tests), name, files (the first is run), env (what the folder is called for it), first: ms until the first start }
const { fork } = require('child_process'), fs = require('fs'), path = require('path'), MIN = 60000;
module.exports = function createSide(api) {
  const FILES = api.files.map(f => path.join(__dirname, f)), name = api.name + ':';
  let child = null, status = null, starts = 0, wait = 5000, timer = 0, since = 0, stopped = false; const code = () => { try { return FILES.map(f => fs.readFileSync(f, 'utf8')).join(); } catch { return ''; } }; let mine = code();
  const again = ms => { clearTimeout(timer); timer = setTimeout(start, ms); };
  function start() {
    if (stopped || child) return; since = Date.now(); starts++; mine = code(); const c = child = fork(FILES[0], [], { env: { ...process.env, [api.env]: api.dir, DK_BACK: '', MALLOC_ARENA_MAX: '2' }, execPath: 'nice', execArgv: ['-n', '10', process.execPath, '--max-old-space-size=64', '--max-semi-space-size=4', '--single-threaded-gc'] });
    c.on('message', q => { if (c !== child) return; if (q.log) api.log(q.log); if (q.status) status = q.status; }); c.on('error', e => api.log(name, e.message));
    c.on('exit', n => { if (c !== child) return; child = null; if (stopped) return; wait = Date.now() - since > 10 * MIN ? 5000 : Math.min(10 * MIN, wait * 2); api.log(name, 'ended', n, 'again in', wait / 1000, 's'); again(wait); });
  }
  const watch = setInterval(() => { if (!child || code() === mine) return; api.log(name, 'new version'); const c = child; child = null; status = null; c.kill('SIGTERM'); wait = 5000; again(3000); }, 5000); watch.unref();
  if (!api.off) again(api.first || 30000); // the quotes first
  return { send(q) { if (!child?.connected) return false; child.send(q, () => { }); return true; }, mb: () => status?.mb || 0, status: () => ({ on: !!child, starts, minutes: child ? Math.round((Date.now() - since) / MIN) : 0, ...status }), stop() { stopped = true; clearTimeout(timer); clearInterval(watch); child?.kill('SIGTERM'); }, start };
};
