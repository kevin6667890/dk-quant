'use strict';
// Trading on announcements, seen from liq.cjs: starts event-run.cjs, starts it again when it ends or when its files change, and passes its
// state on to /status. api: { log, dir, off (tests) }
const { fork } = require('child_process'), fs = require('fs'), path = require('path'), MIN = 60000, FILES = ['event-run.cjs', 'event-book.cjs'].map(f => path.join(__dirname, f));
module.exports = function createEvent(api) {
  let child = null, status = null, starts = 0, wait = 5000, timer = 0, since = 0, stopped = false; const code = () => { try { return FILES.map(f => fs.readFileSync(f, 'utf8')).join(); } catch { return ''; } }; let mine = code();
  const again = ms => { clearTimeout(timer); timer = setTimeout(start, ms); };
  function start() {
    if (stopped || child) return; since = Date.now(); starts++; mine = code(); const c = child = fork(FILES[0], [], { env: { ...process.env, DK_EVENT: api.dir, DK_BACK: '', MALLOC_ARENA_MAX: '2' }, execArgv: ['--max-old-space-size=64', '--max-semi-space-size=4', '--single-threaded-gc'] });
    c.on('message', q => { if (c !== child) return; if (q.log) api.log(q.log); if (q.status) status = q.status; }); c.on('error', e => api.log('event:', e.message));
    c.on('exit', n => { if (c !== child) return; child = null; if (stopped) return; wait = Date.now() - since > 10 * MIN ? 5000 : Math.min(10 * MIN, wait * 2); api.log('event: ended', n, 'again in', wait / 1000, 's'); again(wait); });
  }
  const watch = setInterval(() => { if (!child || code() === mine) return; api.log('event: new version'); const c = child; child = null; status = null; c.kill('SIGTERM'); wait = 5000; again(3000); }, 5000); watch.unref();
  if (!api.off) again(30000); // the quotes first
  return { mb: () => status?.mb || 0, status: () => ({ on: !!child, starts, minutes: child ? Math.round((Date.now() - since) / MIN) : 0, ...status }), stop() { stopped = true; clearTimeout(timer); clearInterval(watch); child?.kill('SIGTERM'); }, start };
};
