'use strict';
// What happened on this server, to be read later from afar: starts and how the run before ended, everything the program logs,
// errors, lost connections (one line a minute and venue) and its state every five minutes. One file per UTC day, kept for 14 days.
// Also the runs of the pages (home.cjs) once they leave its short list: runs-2026-12-24.jsonl, 14 days as well.
const fs = require('fs'), path = require('path');
const J = JSON.stringify, KEEP = 14 * 86400000, day = t => new Date(t).toISOString().slice(0, 10);
// api: { dir, version, state() -> object }
module.exports = function createJournal(api) {
  const { dir } = api, same = new Map(), lost = new Map(); let ok = false, late = 0, tick = Date.now(), mute = 0;
  try { fs.mkdirSync(dir, { recursive: true }); ok = true; } catch { }
  // Synchronous: a few lines an hour, and the last one before a crash is the one that matters.
  function add(kind, text) { if (!ok) return; try { fs.appendFileSync(path.join(dir, day(Date.now()) + '.jsonl'), J([Date.now(), kind, text]) + '\n'); } catch { mute++; } }
  // The same message again within ten minutes is only counted.
  function log(text) {
    text = String(text).slice(0, 600); const now = Date.now(), s = same.get(text); if (s && now - s.t < 600000) { s.n++; return; }
    if (same.size > 300) same.clear(); same.set(text, { t: now, n: 0 }); add('log', s?.n ? text + ` (${s.n} more times before)` : text);
  }
  function drop(venue, issue) { const k = String(venue).slice(0, 60), l = lost.get(k); if (l) { l.n++; if (issue) l.issue = issue; } else lost.set(k, { n: 1, issue }); }
  function tidy() { try { for (const f of fs.readdirSync(dir)) { const d = /(\d{4}-\d\d-\d\d)\.jsonl$/.exec(f)?.[1]; if (d && Date.now() - Date.parse(d) > KEEP) fs.unlinkSync(path.join(dir, f)); } } catch { } }
  const file = d => /^\d{4}-\d\d-\d\d$/.test(d) ? d : null;
  return {
    add, log, drop,
    start() {
      let last = null; try { const l = fs.readdirSync(dir).filter(f => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort().at(-1); if (l) last = JSON.parse(fs.readFileSync(path.join(dir, l), 'utf8').trimEnd().split('\n').at(-1)); } catch { }
      add('start', { version: api.version, node: process.version, before: !last ? 'first' : last[1] === 'stop' && last[2] !== 'the other process ended' ? 'stopped normally' : 'ended without a stop (crash, memory limit or power)', lastSeen: last ? new Date(last[0]).toISOString() : null }); tidy(); setInterval(tidy, 21600000);
      setInterval(() => { const now = Date.now(); late = Math.max(late, now - tick - 500); tick = now; }, 500);
      setInterval(() => { for (const [k, l] of lost) add('lost', [k, l.n, l.issue || '']); lost.clear(); }, 60000);
      setInterval(() => { let s; try { s = api.state(); } catch (e) { s = { error: e.message }; } add('state', { ...s, lateMs: Math.round(late) }); late = 0; }, 300000);
      // The program still ends after an uncaught error (and systemd starts it again); this only writes it down first.
      process.on('uncaughtExceptionMonitor', e => add('crash', String(e?.stack || e).slice(0, 2000)));
    },
    stop(why) { add('stop', why); },
    run(p) { if (!ok) return; try { fs.appendFileSync(path.join(dir, 'runs-' + day(p.first) + '.jsonl'), J(p) + '\n'); } catch { mute++; } },
    read(what, d) { if (!file(d)) return null; try { return fs.readFileSync(path.join(dir, (what === 'runs' ? 'runs-' : '') + d + '.jsonl'), 'utf8'); } catch { return ''; } },
    status() { let files = 0; try { files = fs.readdirSync(dir).length; } catch { } return { files, failed: mute }; },
  };
};
