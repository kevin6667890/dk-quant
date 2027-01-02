// The market in plain words: what happened in the last hours, who was pushing, and the two prices that matter now.
// Pure: closed 15-minute candles in, text out, the same text for the same candles. Nothing here is a forecast: no rule tested on
// 2026 predicted anything (dk-data gpt/briefing). What open interest suggests is a guess and is worded as one.
// m: closed 15 m candles [{t,o,h,l,c,q,bq}] oldest first; h: closed 4 h candles, 201 or more; oi: Map(close time of a 15 m candle -> contracts)
const DKBrief = (() => {
  const Q = 900000, H4 = 14400000, TZ = 'America/Toronto', fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, day: 'numeric', month: 'numeric', hour: 'numeric', hourCycle: 'h23' });
  const at = t => fmt.formatToParts(new Date(t)).reduce((o, x) => (o[x.type] = +x.value, o), {});
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }, sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
  const ma = (h, n, end = h.length) => end < n ? null : sum(h.slice(end - n, end), b => b.c) / n;
  const money = p => p >= 1000 ? Math.round(p).toLocaleString('en-US') : p >= 1 ? p.toFixed(2) : p.toPrecision(4);
  const part = h => h < 5 ? '凌晨' : h < 9 ? '早上' : h < 12 ? '上午' : h < 13 ? '中午' : h < 18 ? '下午' : '晚上';
  // "昨晚 11 点", "半夜 0 点", "下午 3 点" as seen from the end of the report
  let dated = false; // set per report
  function clock(t, end) { const a = at(t), b = at(end - 1), before = a.day !== b.day && !dated; return (before ? a.hour >= 18 ? '昨晚' : '昨天' + part(a.hour) : a.hour === 0 ? '半夜' : part(a.hour)) + ' ' + (a.hour === 0 ? 0 : a.hour > 12 ? a.hour - 12 : a.hour) + ' 点'; }
  function day(t, end) { const a = at(t), b = at(end - 1), y = at(end - 1 - 864e5); return dated ? a.day === b.day ? '当天' : a.day + ' 号' : a.day === b.day ? '今天' : a.day === y.day ? '昨天' : a.day + ' 号'; }

  // Turning points of the 4 h chart that no close has gone through, those close together as one place. side 1 above, -1 below.
  function places(h, side, tol, end) {
    const H = b => side > 0 ? b.h : -b.l, C = b => side * b.c, from = Math.max(2, h.length - 90), out = [];
    for (let i = from; i < h.length - 2; i++) {
      const v = H(h[i]); if (!(v > H(h[i - 1]) && v > H(h[i - 2]) && v >= H(h[i + 1]) && v >= H(h[i + 2]))) continue;
      if (h.slice(i + 1).some(b => C(b) > v * (1 + side * .0005))) continue;
      const near = out.find(p => Math.abs(p.v - v) <= tol); if (near) { if (v > near.v) { near.v = v; near.x = h[i].t; } near.t.push(h[i].t); } else out.push({ v, t: [h[i].t], x: h[i].t });
    }
    return out.map(p => { // every visit, two candles apart at least
      const seen = []; let last = -9; for (let i = h.length - 90 < 0 ? 0 : h.length - 90; i < h.length; i++) if (H(h[i]) >= p.v - tol && h[i].t >= p.t[0]) { if (i - last > 2) seen.push(h[i].t); last = i; }
      return { p: side * p.v, t: p.x, last: p.t.at(-1), n: seen.length, seen };
    }).sort((a, b) => side * (a.p - b.p));
  }
  // The fastest stretch of one to `most` candles
  function rush(w, most) { let best = null; for (let i = 0; i < w.length; i++) for (let k = 1; k <= most && i + k <= w.length; k++) { const move = (w[i + k - 1].c / w[i].o - 1) * 100, s = Math.abs(move) / Math.sqrt(k + 1); if (!best || s > best.s) best = { s, move, i, k, from: w[i].o, to: w[i + k - 1].c, t: w[i].t, end: w[i + k - 1].t + Q }; } return best; }

  function facts({ m, h, oi, n = 16, ses, market }) {
    const w = m.slice(-n), a = w[0], z = w.at(-1), end = z.t + Q, start = a.t, old = h.filter(b => b.t + H4 <= start), done = h.filter(b => b.t + H4 <= end);
    const day = n > 32, sizes = []; { const step = n; for (let i = m.length - 2 * step; i >= 0 && sizes.length < 42; i -= day ? 24 : 4) { const x = m.slice(i, i + step); sizes.push((Math.max(...x.map(b => b.h)) / Math.min(...x.map(b => b.l)) - 1) * 100); } }
    const u = Math.max(.25, med(sizes)), f = { w, start, end, u, n, day, o: a.o, c: z.c, hi: Math.max(...w.map(b => b.h)), lo: Math.min(...w.map(b => b.l)) };
    f.chg = (f.c / f.o - 1) * 100; f.range = (f.hi / f.lo - 1) * 100; f.pos = f.hi > f.lo ? (f.c - f.lo) / (f.hi - f.lo) : .5;
    f.hiT = w.find(b => b.h === f.hi).t; f.loT = w.find(b => b.l === f.lo).t;
    const q = sum(w, b => b.q) / n, base = m.slice(-n - 480, -n); f.vol = q / (sum(base, b => b.q) / base.length); f.buy = sum(w, b => b.bq) / sum(w, b => b.q);
    const O = t => oi?.get(t) || oi?.get(t - Q) || null, d = (x, y) => O(x) && O(y) ? (O(y) / O(x) - 1) * 100 : null; f.oi = d(start, end);
    const r = rush(w, day ? 8 : 4); r.vol = sum(w.slice(r.i, r.i + r.k), b => b.q) / r.k / (sum(m.slice(-n - 20 + r.i, -n + r.i || undefined).slice(0, 20), b => b.q) / 20);
    r.oi = d(r.t, r.end); r.real = Math.abs(r.move) >= .55 * u * (day ? .8 : 1) && (r.vol >= 1.3 || Math.abs(r.move) >= 1.1 * u); r.kept = (f.c - r.from) / (r.to - r.from); r.late = w.length - r.i - r.k;
    { const x = O(r.t), y = O(r.end), e = O(end); r.back = x && y && e && Math.abs(y / x - 1) > .003 ? (e - y) / (x - y) : null; } f.rush = r;
    // A stock's contract trades around the clock, its exchange does not
    if (ses) { const l = w.map(b => ses(b.t)), quiet = x => x === 'shut' || x === 'night'; f.market = market; f.off = l.filter(quiet).length / n; f.openAt = w.find((b, i) => l[i] === 'day' && (i ? l[i - 1] : ses(b.t - Q)) !== 'day' && (i ? l[i - 1] : ses(b.t - Q)) !== 'lunch')?.t || 0; }
    const tol = f.c * u / 100 * (day ? .1 : .2); f.tol = tol; f.up = places(old, 1, tol, end); f.dn = places(old, -1, tol, end); f.old = old; f.done = done;
    f.ma = {}; for (const k of [20, 60, 200]) { const v = ma(old, k); if (v) { const e = v * .001, near = tol * .5; let how = null; if (f.o > v + e && f.lo <= v + near) how = f.c >= v ? 'held' : 'lost'; else if (f.o < v - e && f.hi >= v - near) how = f.c <= v ? 'stopped' : 'won'; else if (Math.abs(f.o - v) <= e) how = f.c > v + near ? 'held' : f.c < v - near ? 'lost' : null; f.ma[k] = { v, how, above: f.c > v }; } }
    // Where the days before left it: a box, or tops and bottoms moving one way
    const L = old.slice(-18), hi = Math.max(...L.map(b => b.h)), lo = Math.min(...L.map(b => b.l)), A = L.slice(0, 9), B = L.slice(9), top = x => Math.max(...x.map(b => b.h)), low = x => Math.min(...x.map(b => b.l));
    const slack = 1.2 * tol; f.box = { hi, lo }; f.trend = top(B) > top(A) + slack && low(B) > low(A) + slack ? 1 : top(B) < top(A) - slack && low(B) < low(A) - slack ? -1 : 0;
    // A place met in these hours: gone through at the close, held, or looked over and taken back
    const meet = (list, side) => { const X = side > 0 ? f.hi : f.lo; let got = null; for (const p of list) { const over = side * (X - p.p); if (side * (f.o - p.p) > 0) continue; if (over >= -tol * .6) { const thru = side * (f.c - p.p) > tol * .15; const past = side * (f.c - p.p) > 0, i = w.findIndex(b => side * (b.c - p.p) > 0), touch = w.find(b => side * ((side > 0 ? b.h : b.l) - p.p) >= -tol * .6).t;
        got = { ...p, side, how: thru ? 'broke' : past ? 'thin' : over > tol * .35 ? 'fake' : 'held', t0: past ? w[i].t : over > tol * .35 ? w.find(b => side * ((side > 0 ? b.h : b.l) - p.p) > 0).t : touch, clean: past && w.slice(i).every(b => side * (b.c - p.p) > 0) }; if (!thru) break; } } return got; };
    f.mu = meet(f.up, 1); f.md = meet(f.dn, -1);
    for (const p of [f.mu, f.md]) if (p) { const x = m.find(b => b.t >= p.t && b.t < p.t + H4 && (p.side > 0 ? b.h : b.l) === p.p); if (x) p.t = x.t; }
    // The big move of the days before, and how much of it has been taken back
    { const l = done.slice(-22), g = rush(l, 3), k = g.t + g.k * H4; f.past = k <= start && Math.abs(g.move) > 1.6 * u && Math.abs(g.move) > 2.2 * Math.abs(f.chg) ? { move: g.move, t: g.t + H4 * Math.floor(g.k / 2), back: (f.c - g.to) / (g.from - g.to) } : null; }
    return f;
  }

  // Two prices: the nearest place above and below that is not right under the nose. A place just gone through turns round.
  function watch(f) {
    const gap = .35 * f.tol / .2 * (f.day ? .5 : 1) * .5, all = side => { const l = places(f.done, side, f.tol, f.end).filter(p => side * (p.p - f.c) > gap).map(p => ({ p: p.p, n: p.n, t: p.t, kind: 'turn' })); const x = side > 0 ? f.hi : f.lo; return l.length ? l : []; };
    const pick = side => {
      const l = all(side), x = side > 0 ? f.hi : f.lo, m = side > 0 ? f.mu : f.md, back = side > 0 ? f.md : f.mu, far = side * (x - f.c) > gap;
      let p = l[0]; if (p && far && side * (p.p - x) > 0 && side * (p.p - x) < f.tol) p = { ...p, mine: true };
      if (back?.how === 'broke' && side * (back.p - f.c) > gap * .3 && (!p || side * (p.p - back.p) > 0)) return { p: back.p, kind: 'flip', n: back.n };
      if (p && side * (p.p - f.c) / f.c * 100 <= 2.2 * f.u) return p;
      for (const k of [60, 200, 20]) { const v = f.ma[k] && ma(f.done, k); if (v && side * (v - f.c) > gap && side * (v - f.c) / f.c * 100 <= 2 * f.u) return { p: v, kind: 'ma', k }; }
      if (far) return { p: x, kind: 'edge' }; const B = side > 0 ? Math.max(f.box.hi, f.hi) : Math.min(f.box.lo, f.lo); if (side * (B - f.c) > gap) return { p: B, kind: 'edge' };
      return p || { p: x, kind: 'edge' };
    };
    return { up: pick(1), dn: pick(-1) };
  }

  // ---- words ----
  function write(f, other, name) {
    const seed = Math.floor(f.end / H4) + (name === 'ETH' ? 1 : 0); let k = 0; const say = (...l) => l[(seed + ++k) % l.length];
    const r = f.rush, up = f.chg > 0, big = Math.abs(f.chg) / f.u, wide = f.range / f.u, when = t => clock(t, f.end), W = watch(f), P = [], span = f.day ? '这一天' : '这四个小时';
    const calm = wide < .62 && !r.real, md = f.md, mu = f.mu, dipFirst = f.loT < f.hiT;
    const lowPart = Math.min(f.o, f.c) / f.lo - 1, topPart = f.hi / Math.max(f.o, f.c) - 1, dip = lowPart * 100 > .45 * f.u, poke = topPart * 100 > .45 * f.u;
    // who was behind a move: 0 unknown, 1 new positions, -1 positions closed, 2 changing hands
    const who = (move, oi, lim) => oi == null ? 0 : oi <= -lim ? -1 : oi >= lim ? 1 : 2, R = r.real ? who(r.move, r.oi, .5) : 0, all = who(f.chg, f.oi, .6);
    const pushed = r.real && Math.abs(r.move) > .5 * Math.max(Math.abs(f.chg), .6 * f.u), ru = r.move > 0;
    const place = p => { const d = day(p.t, f.end); return p.n >= 3 ? ` ${money(p.p)} 这一带` : `${/^\d/.test(d) ? ' ' : ''}${d}那个${p.side > 0 ? '高点' : '低点'}`; };
    const times = p => p.n + (p.last ? 1 : 0), visits = p => p.n + 1;
    const both = dip && poke && wide > 1.1;

    // 1. the place, or the way it went
    const seen = p => { const n = visits(p), d = Math.max(1, Math.round((f.end - p.seen[0]) / 864e5)); return n >= 3 ? `${d <= 1 ? '一天里' : d + ' 天里'}${p.side > 0 ? '顶了' : '踩了'} ${n} 回` : ''; };
    let placed = null;
    if (md && (!mu || f.pos > .5 || md.how === 'broke' && !up)) placed = md; else if (mu) placed = mu; if (md?.how === 'broke' && !up) placed = md; if (mu?.how === 'broke' && up) placed = mu;
    const path = [];
    if (placed) {
      const p = placed, n = seen(p), T = when(p.t0), Y = place(p);
      if (p.side < 0) path.push(p.how === 'thin' ? `${T}跌破了${Y}，只差一点点，还没拉开。` : p.how === 'broke' ? !p.clean ? `${T}开始跌破${Y}，中间收回去过，最后还是收在下面。` : say(`${T}跌穿了${Y}，到收的时候也没拉回来。`, `${Y.trim()}没守住，${T}破的，后面一直没收回去。`) + (n ? `前面${/^\d/.test(n) ? ' ' : ''}${n.replace('踩了', '踩过').replace(/\d+ 回/, x => parseInt(x) - 1 + ' 回')}，这次丢了。` : '')
        : p.how === 'fake' && !up && big > .8 ? `${T}一度跌穿${Y}，最后勉强收在上面。` : p.how === 'fake' ? say(`${T}一度跌穿${Y}，又给拉回来了，算假摔。`, `${T}往下捅破了${Y}，收的时候又回到上面了。`) + (n ? `这地方${/^\d/.test(n) ? ' ' : ''}${n}，每次都有人接。` : '')
          : say(`${T}往下踩，踩到${Y}又弹回来了。`, `${T}跌到${Y}，停住了。`) + (n ? say(`这地方${/^\d/.test(n) ? ' ' : ''}${n}，下面确实有人。`, `${n}都没破，这里有人接。`) : say('第二次踩还是没破。', '又接住了一次。')));
      else path.push(p.how === 'thin' ? `${T}冲过了${Y}，只多出一点点，还没站稳。` : p.how === 'broke' ? !p.clean ? `${T}开始冲过${Y}，中间掉回来过，最后还是收在上面。` : say(`${T}冲过了${Y}，而且站住了。`, `${Y.trim()}过了，${T}冲上去的，没掉回来。`) + (n ? `前面顶了 ${p.n} 回都没过，这次过了。` : '')
        : p.how === 'fake' && up && big > .8 ? `${T}冲过了${Y}，收的时候差一点没站住。` : p.how === 'fake' ? say(`${T}冒头冲过${Y}，没站住，又掉回来了。`, `${T}冲破了${Y}，收的时候又回到下面了。`) + (n ? `这地方${/^\d/.test(n) ? ' ' : ''}${n}，上面一直有人卖。` : '')
          : say(`${T}往上够，够到${Y}就上不去了。`, `${T}冲到${Y}，又被挡住。`) + (n ? say(`这地方${/^\d/.test(n) ? ' ' : ''}${n}，上面压着人。`, `${n}都没过去。`) : say('第二次了，还是没过。', '跟上次一样，没过去。')));
    }
    // 2. the rush and who was behind it
    const hidden = { '1-1': say('更像空头被逼着平仓，不是新钱冲进来。', '像是空头扛不住在平仓，新钱没怎么进。', '主要是空头认输在推，不像有人抢着买。'), '11': say('持仓跟着往上加，像是有人在开新多。', '持仓同时在涨，像是新钱在追。'), '12': say('持仓没怎么变，就是买的人比卖的急。', '持仓基本没动，换手推上去的。'), '-1-1': say('更像多头在跑，或者被打爆了，不是有人新开空。', '像是多头扛不住撤了，砸完仓位就少了。'), '-11': say('持仓反而在涨，像是有人新开空往下压。', '一边跌一边加仓，空头主动砸的可能大。'), '-12': say('持仓没怎么变，就是卖的人更急。', '持仓基本没动，是换手砸下来的。') };
    const oiTail = (s, o) => o === -1 ? '，持仓同时掉了' + (Math.abs(r.oi) >= 1.2 ? '一大截' : '一截') : '';
    const mins = r.k * 15, fast = f.day ? '' : mins <= 15 ? '一根 15 分钟就' : mins <= 30 ? '半小时里' : mins < 60 ? '三刻钟里' : '一个小时里';
    let rushed = false; const early = placed && r.real && r.t + Q <= placed.t0 && when(r.t) !== when(placed.t0), first = early ? path.splice(0) : [], sameT = placed && r.real && when(r.t) === when(placed.t0);
    if (r.real) {
      const T = when(r.t); rushed = true;
      path.push((sameT ? ru ? '那一下拉得很急' : '那一下砸得很急' : ru ? say(`${T}突然拉起来`, `${T}有一波急拉`, `${T}开始猛拉`) : say(`${T}突然往下砸`, `${T}有一波急跌`, `${T}开始往下掉`)) + (mins <= 30 && !f.day ? `，${fast}${ru ? '走完大半' : '砸完大半'}` : '') + oiTail(ru, R) + '。' + (R ? hidden[(ru ? 1 : -1) + '' + R] : ''));
      path.push(...first.splice(0));
      if (r.late >= (f.day ? 12 : 3) && !(early && !['held', 'thin'].includes(placed.how))) {
        const b = r.back, kept = r.kept;
        path.push((kept > 1.35 ? say(ru ? '拉完没停，后面接着涨。' : '砸完没停，后面接着跌。', ru ? '后面还在往上走，没给回头的机会。' : '后面还在往下磨，没像样的反弹。') : kept > .7 ? (ru ? say('拉完没怎么吐，后面基本横着', '涨上去以后站住了，没怎么回落') : say('砸完没怎么弹，还趴在下面', '跌下来以后没怎么反弹')) : kept > .3 ? (ru ? '拉完又吐回去一半' : '砸完又弹回来一半') : kept > .05 ? ru ? '后来吐回去大半' : '后来又拉回来大半' : kept < -.35 ? ru ? '后来不光全吐回去，还跌得更低' : '后来不光全收回来，还涨得更高' : ru ? '后来全吐回去了，白拉一趟' : '后来又全拉回来了，白砸一趟').replace(/。$/, '')
          + (b == null || kept > 1.35 && R !== -1 ? '' : R === -1 ? b >= .98 ? '，走掉的仓位也全回来了' : b > .7 ? '，走掉的仓位回来了大半' : b > .35 ? '，走掉的仓位回来了一半' : b < -.35 ? '，仓位还在接着减' : '，走掉的仓位没回来' : R === 1 ? b >= .98 ? '，刚进来的仓位又都撤了' : b > .6 ? '，刚进来的仓位撤了大半' : b < -.35 ? '，仓位还在接着加' : '' : '') + '。');
      }
    } else if (calm) {
      path.push(say(`${span}基本没动，来回就这么点地方。`, `${span}一直横着，谁也没使劲。`, `没什么可说的，${span}就在原地磨。`));
      if (f.oi != null && f.oi >= 1) path.push(say('价没动，仓位倒是在往上加，两边都在憋着。', '横是横，持仓却在涨，多空都在往里押。')); else if (f.oi != null && f.oi <= -1) path.push(say('有人在撤，持仓往下掉，都不想在这儿耗。', '持仓在减，两边都有人离场。')); else if (f.vol < .6 && !f.off) path.push(say('成交也少，没什么人玩。', '量也缩了，先别太当真。'));
    } else {
      const dir = big > .45 ? up ? 1 : -1 : 0;
      if (both) path.push(dipFirst ? say('先往下扎，再往上冲，两头的止损都扫了一遍。', '先跌后涨，上下都捅了一下，最后回到中间。') : say('先往上冲，再往下砸，两头都没讨到好。', '先涨后跌，上下都捅了一下。'));
      else if (dir) path.push((big > 1.5 ? up ? '从头涨到尾，一路没怎么停' : '从头跌到尾，一路没怎么停' : up ? say('没有哪一下特别猛，是一点点磨上去的', `${span}慢慢往上爬`) : say('没有急跌，是一点点阴下来的', `${span}慢慢往下滑`)) + (all === -1 ? up ? '，持仓在减，像是空头陆续平仓。' : '，持仓也在减，像是多头陆续在撤。' : all === 1 ? up ? '，持仓在加，有人边涨边买。' : '，持仓在加，有人边跌边开空。' : f.vol < .6 && !f.off ? '，量很小，不太扎实。' : '，持仓没怎么变。'));
      else if (dip) path.push(say('中间跌了一段，又慢慢收回来了。', `${when(f.loT)}往下掉了一段，后面补回来了。`)); else if (poke) path.push(say('中间冲了一段，没留住，又回来了。', `${when(f.hiT)}冲高过，后面吐回去了。`)); else path.push(say('来回晃，没走出方向。', '涨一点跌一点，最后还在原地附近。') + (all === 1 ? '持仓在加，两边都没退。' : all === -1 ? '持仓在减，有人不玩了。' : ''));
    }
    if (!rushed && f.past && path.length < 3) { const g = f.past, down = g.move < 0, D = day(g.t, f.end), b = g.back; path.push(`${D}那波${down ? '大跌' : '大涨'}${b >= 1 ? '已经全还回去了' : b > .6 ? down ? '收回来大半了' : '吐掉大半了' : b > .3 ? down ? '收回来一部分，还没完全缓过来' : '吐掉了一部分' : b > -.15 ? down ? '以后，到现在没弹回多少' : '以后，基本没吐回去' : down ? '以后，还在接着往下' : '以后，还在接着往上'}。`); }
    // 3. the averages, the longest that was met
    const M = [200, 60].map(n => ({ n, ...f.ma[n] })).find(x => x.how); let maSaid = false;
    if (M && path.length < 4) { maSaid = true; path.push({ held: say(`踩了一脚 MA${M.n}，没破。`, `下面是 MA${M.n} 托住的。`), lost: say(`MA${M.n} 也丢了，现在压在头上。`, `顺带跌破了 MA${M.n}。`), stopped: say(`上面是 MA${M.n} 压着，没站上去。`, `碰到 MA${M.n} 就回头了。`), won: say(`MA${M.n} 站回来了。`, `顺带站上了 MA${M.n}。`) }[M.how]); }
    // 4. against bitcoin
    let cmp = 0;
    if (other) { const g = f.chg / f.u - other.chg / other.u, same = r.real && other.rush.real && Math.abs(r.t - other.rush.t) <= 2 * Q && ru === other.rush.move > 0; const raw = f.chg - other.chg; cmp = g > .55 && raw > .15 ? 1 : g < -.55 && raw < -.15 ? -1 : 0;
      if (cmp) path.push(cmp > 0 ? other.chg > 0 ? say('比 BTC 涨得狠。', 'BTC 也涨，它涨得更猛。') : up ? say('BTC 在跌，它没跟。', 'BTC 往下走，它自己是红的。') : say('比 BTC 抗跌。', 'BTC 跌得更多，它扛住了一些。') : other.chg < 0 ? say('比 BTC 跌得多。', 'BTC 也跌，它跌得更狠。') : up ? say('没 BTC 涨得多，跟得有点勉强。', 'BTC 带头，它跟得慢。') : say('BTC 在涨，它没跟上。', 'BTC 是红的，它没动静，偏弱。')); else if (same) path.push(say('跟 BTC 是同一时间一起动的。', '跟着 BTC 一起走的，没有自己的行情。')); }

    if (f.market && !f.day) { const M = { us: '美股', hk: '港股', gold: '金市' }[f.market];
      if (f.off >= .75) path.splice(Math.min(path.length, 3), 9, `这段${M}没开，盘子薄，动静先打个折扣。`); else if (r.real && f.openAt && r.t >= f.openAt - Q && r.t <= f.openAt + 3 * Q) path.splice(Math.min(path.length, 3), 9, `就在${M}开盘那会儿动的。`); }
    // the headline: what happened, and where that leaves it
    let A, B, a = 0, b = 0; const inBox = f.trend === 0, set = (v, ...l) => { a = v; A = say(...l); };
    if (md?.how === 'broke' && !up) R === -1 && !ru ? set(-1, '前低没守住，多头在跑', '多头被打穿，前低丢了') : R === 1 && !ru ? set(-1, '空头压着打，前低丢了', '前低破了，像有人在加空') : set(-1, '前低丢了', '没守住前低');
    else if (mu?.how === 'broke' && up) R === -1 && ru ? set(1, '空头被夹，冲过了前高', '逼空拉过了前高') : R === 1 && ru ? set(1, '新钱推着过了前高', '前高过了，有人在追') : set(1, '冲过前高站住了', '前高过了');
    else if (pushed && ru && up && r.kept > .6) R === -1 ? set(1, '空头被夹了一把', '一波逼空拉起来', '空头挨了一顿') : R === 1 ? set(1, '有人进场往上推', '新钱推了一把') : set(1, '急拉了一把', '突然拉了一波');
    else if (pushed && !ru && !up && r.kept > .6) R === -1 ? set(-1, '多头被洗了一遍', '多头挨了一刀', '一波杀多砸下来') : R === 1 ? set(-1, '像是空头主动往下砸', '有人开空往下压') : set(-1, '突然砸了一波', '急跌了一把');
    else if (pushed && r.kept <= .6 && big < .6) ru ? set(-1, '冲高没站住', '拉上去又吐回来') : set(1, '砸下去又拉回来', '假摔了一下');
    else if (md?.how === 'thin') set(-1, '前低刚破，还没拉开'); else if (mu?.how === 'thin') set(1, '刚过前高，还没站稳'); else if (md?.how === 'fake' && big < .8) set(1, '跌破前低又收回来', '前低假摔了一下'); else if (mu?.how === 'fake' && big < .8) set(-1, '冲过前高没站住', '前高假突破');
    else if (calm) f.oi >= 1 ? set(0, '没怎么动，仓位在憋着', '横着，两边都在加仓') : set(0, '没动静', '没人动手', '横着');
    else if (both) set(0, '上下各扫了一遍', '两头挨打');
    else if (md && big < .8) set(1, '又接住了一次', '前低守住了'); else if (mu && big < .8) set(-1, '又被前高挡住', '前高还是过不去');
    else if (big > .45) up ? all === -1 ? set(1, '空头平仓，带着慢慢涨', '涨是涨，像空头在平仓') : big > 1.5 ? set(1, '一路涨上来') : set(1, '慢慢往上磨', '一点点往上爬') : all === 1 ? set(-1, '越跌越有人加空', '空头边跌边加') : big > 1.5 ? set(-1, '一路跌下来') : set(-1, '慢慢往下滑', '阴着往下走');
    else set(0, '来回晃', '原地打转', '没走出方向');
    const room = (f.c - f.box.lo) / (f.box.hi - f.box.lo), out = f.c > f.box.hi ? 1 : f.c < f.box.lo ? -1 : 0, put = (v, ...l) => { b = v; B = say(...l); };
    if (out && (calm || out > 0 !== up)) put(0, out > 0 ? '还在这几天的高处' : '还在这几天的低处'); else if (out) out > 0 ? put(1, '这几天的新高', '走出前几天的箱子了') : put(-1, '这几天的新低', '跌出前几天的箱子了');
    else if (inBox) room > .75 && !calm ? put(1, '到箱子上沿了', '顶到箱子上面了') : room < .25 && !calm ? put(-1, '在箱子底下趴着', '还贴着箱子底') : put(0, '还困在箱子里', '还没走出箱子', '还在箱子里');
    else if (f.trend < 0) up || a > 0 ? put(-1, '高点还在往下走', '还是跌势里的反弹') : put(-1, '跌势没停', '高点低点都在往下'); else !up || a < 0 ? put(1, '涨势还没坏', '低点还没破') : put(1, '低点一直在抬', '涨势还在');
    if (a * b < 0 && !/反弹/.test(B)) B = '但' + B;
    if (/，/.test(A)) B = null;

    // what the two prices mean
    const mean = (x, side) => x.kind === 'flip' ? side > 0 ? '刚丢的地方，收回来才算没事' : '刚站上的地方，掉回去就是假突破' : x.kind === 'ma' ? side > 0 ? `MA${x.k} 在这儿，站上去才算转强` : `MA${x.k} 在这儿，跌破就再弱一截` : side > 0 ? out <= 0 && inBox && x.p >= f.box.hi - f.tol ? '站上去，箱子才算破' : x.n >= 3 ? `顶过 ${x.n} 回的地方，站上去才算过` : x.kind === 'edge' ? x.p === f.hi ? '刚才的高点，过了才接着涨' : '这几天的高点，过了才接着涨' : '站上去，才算过了前高' : out >= 0 && inBox && x.p <= f.box.lo + f.tol ? x.n >= 3 ? `踩过 ${x.n} 回了，跌破就是没接住` : '跌破，箱子就漏底了' : x.n >= 3 ? `踩过 ${x.n} 回了，跌破就是没接住` : x.kind === 'edge' ? x.p === f.lo ? '刚才的低点，破了就接着跌' : '这几天的低点，破了就接着跌' : '跌破前低，就是没接住';
    return { t: f.end, from: f.start, rush: r.real ? [r.t, r.end] : null, title: B ? `${A}，${B}` : A, text: path.slice(0, 4), up: [money(W.up.p), mean(W.up, 1), W.up.p], down: [money(W.dn.p), mean(W.dn, -1), W.dn.p], chg: f.chg };
  }
  const report = (x, btc) => { dated = !!x.dated; const f = facts(x), o = btc ? facts(btc) : null; return write(f, o, btc ? 'ETH' : 'BTC'); };
  return { report, facts, write, watch, places };
})();
// ---- the card on the chart ----
if (typeof document !== 'undefined') (() => {
  const css = document.createElement('style'); css.textContent = `.bf{position:absolute;z-index:6;left:6px;top:48px;width:372px;max-width:calc(100% - 12px);max-height:calc(100% - 60px);overflow:auto;box-sizing:border-box;background:#0b0b0b;border:1px solid #343434;border-radius:10px;padding:10px 14px 14px;color:#eee;font-family:system-ui;font-variant-numeric:tabular-nums}
.bf{padding-top:0}.bf-h{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:6px;margin:0 -14px;padding:4px 14px;background:#0b0b0b;border-bottom:1px solid #2c2c2c}.bf-h button{height:32px;min-width:32px;min-height:0;margin:0;padding:0 9px;border:0;border-radius:7px;background:none;color:#8d8d8d;font:600 14px system-ui}.bf-h button[aria-pressed=true]{color:#f5c56b;box-shadow:inset 0 -2px #f5c56b;border-radius:0}.bf-h .bf-x{margin-left:auto;font-size:20px;color:#bbb}
.bf-n{display:flex;align-items:center;gap:4px;margin:6px 0 0;color:#8d8d8d;font-size:13px;min-height:18px}.bf-n button{width:36px;height:30px;min-height:0;margin:0;padding:0;border:0;border-radius:7px;background:#1c1c1c;color:#ddd;font-size:18px}.bf-n button:disabled{opacity:.3}.bf-n span{flex:1}
.bf-t{font-size:21px;font-weight:800;line-height:1.3;margin:8px 0 10px}.bf p{margin:0 0 9px;font-size:16px;line-height:1.55;color:#dcdcdc}.bf i{font-style:normal;font-weight:700}
.bf-w{border-top:1px solid #2c2c2c;margin-top:12px;padding-top:10px;display:grid;grid-template-columns:auto 1fr;gap:6px 14px;align-items:baseline}.bf-w b{font-size:18px}.bf-w span{color:#c4c4c4;font-size:15px}
.bf-s{font-size:14px;line-height:1.45;color:#b4b4b4}.bf-s:not(:empty){border-top:1px solid #2c2c2c;margin-top:12px;padding-top:10px}.bf-s b{color:#8d8d8d;font-size:13px;font-weight:600}.bf-s div{display:flex;gap:10px;margin-top:6px}.bf-s time{color:#8d8d8d;flex:none}.bf-s em{color:#8d8d8d;font-style:normal;font-size:12px;font-weight:400}.bf-l{border-top:1px solid #2c2c2c;margin-top:12px;padding-top:14px}.bf-l section{position:relative;padding:0 0 16px 20px}.bf-l section:before{content:"";position:absolute;left:3px;top:14px;bottom:-6px;width:1px;background:#343434}.bf-l section:last-child:before{display:none}.bf-l section:after{content:"";position:absolute;left:0;top:7px;width:7px;height:7px;border-radius:50%;background:#6d6d6d}.bf-l section.k:after{background:#f5c56b}.bf-l h4{margin:0 0 3px;font-size:16px;line-height:1.35;font-weight:700;color:#eee}.bf-l h4 time{color:#f5c56b;margin-right:10px;font-weight:700}.bf-l p{margin:0;font-size:15.5px;line-height:1.5}.bf-l .bf-m{margin:0 0 3px}
.bf-m{display:block;font-style:normal;font-size:13px;font-weight:700}.bf-m s{text-decoration:none;color:#f5c56b;letter-spacing:1px;margin-left:4px}.bf-m u{text-decoration:none;color:#8d8d8d;opacity:.35}.bf-z{cursor:pointer}.bf-z q{display:block;quotes:none;color:#8d8d8d;font-size:12px;margin-top:3px}.bf-z q[hidden]{display:none}
@media(max-width:600px) and (max-device-width:600px){.bf{left:0;right:0;top:auto;bottom:0;width:auto;max-width:none;max-height:62%;border-width:1px 0 0;border-radius:0;padding:0 16px calc(18px + env(safe-area-inset-bottom));overscroll-behavior:contain}.bf-h{margin:0 -16px;padding:0 16px}}`; document.head.append(css);globalThis.DKPhoneThemeAPI?.style(css);
  const Q = 9e5, H4 = 144e5, got = {}, KEEP = 24; let view = 'now', back = 0, timer = 0;
  // Candles that are still running are left out. Asked again when the next quarter of an hour has closed.
  function read(sym) {
    const due = Math.floor((Date.now() - 4000) / Q), g = got[sym]; if (g && (g.due === due || g.busy)) return g.p; const p = '?symbol=' + sym, bar = k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], q: +k[7], bq: +k[10] }), list = d => { if (!Array.isArray(d) || !d.length) throw Error('x'); return d; };
    const job = Promise.all([binanceFetch('/fapi/v1/klines' + p + '&interval=15m&limit=1500', 9000), binanceFetch('/fapi/v1/klines' + p + '&interval=4h&limit=330', 9000), binanceFetch('/futures/data/openInterestHist' + p + '&period=15m&limit=500', 9000).catch(() => [])]).then(([m, h, o]) => { const now = due * Q; n.busy = false; return { m: list(m).map(bar).filter(b => b.t + Q <= now), h: list(h).map(bar), oi: new Map((Array.isArray(o) ? o : []).map(x => [Math.ceil(+x.timestamp / Q) * Q, +x.sumOpenInterest])) }; });
    const n = got[sym] = { due, busy: true, p: job }; job.catch(() => { if (got[sym] === n) delete got[sym]; }); return job;
  }
  const cut = (d, end, n, dated) => { const i = d.m.findLastIndex(b => b.t + Q <= end); return { m: d.m.slice(0, i + 1), h: d.h.filter(b => b.t + H4 <= end), oi: d.oi, n, dated }; };
  const midnight = t => { const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }); let x = Math.floor(t / 36e5) * 36e5; while (+f.format(x) !== 0) x -= 36e5; return x; };
  // Headlines of Tree News (free, no key), scored there; repeats, adverts and single small coins are left out. Shown as they are: that one came at the time of a move does not make it the reason.
  const BIG = /\b(bitcoin|btc|ethereum|ether|eth|crypto (market|stocks|prices)|fed|fomc|powell|rate (cut|hike)|cpi|inflation|payrolls|treasury yields?|yields|tariffs?|hormuz|iran|cuba|china|taiwan|russia|ukraine|strikes?|war|missiles?|oil|liquidat\w+|tether|usdt|usdc|stablecoins?|binance|coinbase|blackrock|strategy|microstrategy|sec|nasdaq|s&p|nvidia|gold)\b/i;
  // A stock: its own name, or what moves all stocks. Gold: the Fed, yields, wars. Other coins: their own name as well.
  const WIDE = /\b(fed|fomc|powell|rate (cut|hike)|cpi|inflation|payrolls|treasury yields?|yields|tariffs?|hormuz|iran|cuba|taiwan|strikes?|war|missiles?|oil|nasdaq|s&p|wall street|stocks|gold)\b/i, CHIPS = /\b(chips?|chipmakers?|semiconductors?|memory|dram|nand|hbm)\b/i;
  const own = sym => { const b = sym.replace(/USDT$/, ''), full = fullName(b); return new RegExp('\\b(' + [b.length > 2 ? b : '', full !== b ? full : '', ENGLISH[b] || ''].filter(Boolean).map(x => x.replace(/[^\w ]/g, '\\$&')).join('|') + ')\\b', 'i'); };
  function weigh(x, sym) {
    if (/^(BTC|ETH)USDT$/.test(sym)) return weight(x); const t = x.en || x.title || '', mine = own(sym).test(t) || x.mainStock === sym.replace(/USDT$/, ''); if (x.old || x.kind === 'opinion') return 0; if (mine) return (+x.importance || 0) + 1.8;
    if (!tradfi.has(sym)) return weight(x); if (/^(crypto|neither|none)$/.test(x.traders || '')) return 0; const chip = /^(NVDA|MU|SNDK|AMD|INTC|TSM|AVGO)USDT$/.test(sym) && CHIPS.test(t); return WIDE.test(t) || chip ? (+x.importance || 0) + (x.macro || x.kind === 'macro' ? .8 : 0) + (chip ? 1 : 0) : 0;
  }
  const weight = x => { const t = x.en || x.title || '', named = BIG.test(t); const coins = (x.suggestions || []).map(c => c.coin).filter(Boolean); return x.old || !named || /^proposals$/i.test(x.sourceName || '') || coins.length && !coins.some(c => c === 'BTC' || c === 'ETH') || ['launch', 'partnership', 'opinion', 'listing', 'funding'].includes(x.kind) || /^(neither|none|stocks)$/.test(x.traders || '') && !x.macro ? 0 : (+x.importance || 0) + (x.traders === 'both' ? .7 : 0) + (x.macro || x.kind === 'macro' ? .8 : 0); };
  // V194: our server has them in Chinese, with which way and how much (news.cjs). Without it, the English ones straight from the source.
  const served = () => new Promise((ok, no) => { if (typeof SV === 'undefined' || !SV.ready) return no(); const t = setTimeout(no, 4000); window.dkNews = q => { clearTimeout(t); Date.now() - q.at < 15 * 6e4 && Array.isArray(q.l) ? ok(q.l) : no(); }; try { SV.ws.send('{"op":"news"}'); } catch { no(); } });
  // V196: the last day (or yesterday) told by DeepSeek from our server's figures (story.cjs). None, or too slow: the text made here, as before.
  const told = {}, asking = {}; window.dkStory = q => asking[q.sym + q.v]?.(q.none ? null : q);
  function story(sym, v) {
    const id = sym + v, due = v === 'day' ? midnight(Date.now()) : Math.floor((Date.now() - 4000) / Q); if (told[id]?.due === due) return told[id].p; if (typeof SV === 'undefined' || !SV.ready) return Promise.resolve(null);
    const n = told[id] = { due, p: new Promise(ok => { const t = setTimeout(() => ok(null), 25000); asking[id] = q => { clearTimeout(t); ok(q); }; try { SV.ws.send(JSON.stringify({ op: 'story', sym, v })); } catch { ok(null); } }) }; n.p.then(q => { if (!q && told[id] === n) setTimeout(() => { if (told[id] === n) delete told[id]; }, 6e4); }); return n.p;
  }
  const side = sym => /^(XAU|XAG|XAUT|PAXG)USDT$/.test(sym) ? 1 : tradfi.has(sym) ? 2 : 0;
  // What a headline means for this contract: [direction, stars, its own news]; as in server/news.cjs
  const rate = (x, sym) => { const i = side(sym), all = [x.d?.[i] || 0, x.k?.[i] ?? x.n ?? 0, false], own = x.w?.[sym.replace(/USDT$/, '').replace(/^ANTHROPIC$/, 'ANT')]; return own && own[1] >= all[1] ? [own[0], own[1], true] : all; };
  const mark = (x, sym) => badge(rate(x, sym)), badge = ([d, n]) => { return `<i class="bf-m" style="color:${d > 0 ? 'var(--up)' : d < 0 ? 'var(--down)' : 'inherit'}">${d ? (n >= 5 ? '重大' : '') + (d > 0 ? '利好' : '利空') : '中性'} <s>${'★'.repeat(n)}<u>${'★'.repeat(5 - n)}</u></s></i>`; };
  let feed = null;
  function news() { const due = Math.floor(Date.now() / Q * 3); if (feed?.due === due) return feed.p; const n = feed = { due }; n.p = served().catch(() => fetch('https://news.treeofalpha.com/api/news?limit=500', { signal: AbortSignal.timeout(9000) }).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); })).then(l => l.map(x => ({ t: +x.time, raw: x, s: String(x.sourceName || x.source || '').slice(0, 24), x: String(x.en || x.title || '').replace(/https?:\S+/g, '').replace(/\s+/g, ' ').trim() })).filter(x => x.t > 0)); n.p.catch(() => { if (feed === n) feed = null; }); return n.p; }
  function pick(l, out) {
    if (!l.length || Math.min(...l.map(x => x.t)) > out.from) return null; const hot = out.rush && (x => x.t > out.rush[0] - 12e5 && x.t < out.rush[1] + 6e5), day = out.t - out.from > 5 * 36e5, seen = [];
    for (const x of l.filter(x => x.t >= out.from - 9e5 && x.t < out.t).map(x => ({ ...x, w: x.w + (x.w && hot?.(x) ? .8 : 0) })).filter(x => x.w >= 5).sort((a, b) => b.w - a.w)) { const words = new Set(x.x.toLowerCase().match(/[a-z]{4,}/g) || []); if (seen.some(y => [...words].filter(k => y.words.has(k)).length >= Math.min(4, words.size * .5))) continue; seen.push({ ...x, words }); if (seen.length === (x.raw?.zh ? 5 : 3) - (day ? 0 : x.raw?.zh ? 2 : 1)) break; }
    return seen.sort((a, b) => a.t - b.t);
  }
  // Those judged by our server: three stars and more, its own news from two; the newest on top.
  const choose = (l, sym, out) => { const all = l.filter(x => x.t >= out.from - 9e5 && x.t < Date.now()).map(x => ({ ...x, v: rate(x.raw, sym) })).sort((a, b) => b.v[1] - a.v[1] || b.t - a.t), own = all.filter(x => x.v[2] && x.v[1] >= 2).slice(0, 5), rest = all.filter(x => !x.v[2] && x.v[1] >= 3).slice(0, own.length ? 3 : 6); return [...own, ...rest].sort((a, b) => b.t - a.t); };
  const stamp = t => new Intl.DateTimeFormat('zh-CN', { timeZone: 'America/Toronto', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
  const paint = s => esc(s).replace(/MA200/g, '<i style="color:var(--dk-ma200,#cf93ef)">MA200</i>').replace(/MA60/g, '<i style="color:var(--dk-ma60,#78b4ff)">MA60</i>');
  async function draw(c) {
    const el = c.brief; if (!el) return; const mk = sesMarket(c.sym), eth = c.sym !== 'BTCUSDT' && !tradfi.has(c.sym), hours = mk && { market: mk, ses: t => session(mk, t) }, run = el.run = (el.run || 0) + 1; let out, note = '';
    for (const b of el.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === view); const ai = view === '4h' ? null : story(c.sym, view); if (el.shown !== c.sym + view) { el.querySelector('.bf-n').innerHTML = ''; el.querySelector('.bf-b').innerHTML = '<p>正在写</p>'; }
    try {
      const [d, b] = await Promise.all([read(c.sym), eth ? read('BTCUSDT') : null]); if (el.run !== run || !el.isConnected) return;
      if (d.m.length < 800) throw Error('new'); const last = Math.min(d.m.at(-1).t, b ? b.m.at(-1).t : Infinity) + Q, today = midnight(last - 1); let end = last, n = 16, dated = false;
      if (view === '4h') { end = Math.floor(last / H4) * H4 - back * H4; dated = end <= today; note = stamp(end - H4) + ' 到 ' + stamp(end).split(' ').at(-1); } else if (view === 'day') { end = today; n = 96; dated = true; note = stamp(end - 1).split(' ')[0] + ' 全天'; } else note = '最近 4 小时，算到 ' + stamp(end).split(' ').at(-1);
      out = DKBrief.report({ ...cut(d, end, n, dated), ...hours }, b && cut(b, end, n, dated)); const q = await ai; if (el.run !== run || !el.isConnected) return; if (q) { out = { ...out, title: q.title, text: q.steps ? [q.lead] : q.p, steps: q.steps && (view === 'now' ? [...q.steps].reverse() : q.steps), told: true, from: q.from, t: q.end }; if (view === 'now') note = '最近一天，算到 ' + stamp(q.end).split(' ').at(-1); }
    } catch (e) { if (el.run !== run) return; console.warn(e); el.querySelector('.bf-b').innerHTML = e.message === 'new' ? '<p>上市太短，历史不够，还写不了。</p>' : '<p>行情没读到，过一会儿自己会再试。</p>'; el.run++; return; }
    el.querySelector('.bf-n').innerHTML = (view === '4h' ? `<button type="button" data-go="1" aria-label="前一份"${back >= KEEP ? ' disabled' : ''}>‹</button><button type="button" data-go="-1" aria-label="后一份"${back ? '' : ' disabled'}>›</button>` : '') + `<span>${esc(note)}</span>`;
    el.querySelector('.bf-b').innerHTML = `<div class="bf-t">${paint(out.title)}</div>${out.text.map(x => `<p>${paint(x)}</p>`).join('')}${out.steps?.length ? `<div class="bf-l">${out.steps.map(q => `<section${q.k ? ' class="k"' : ''}><h4><time>${view === 'now' && q.at < midnight(out.t - 1) ? '昨天 ' : ''}${esc(q.t)}</time>${paint(q.h)}</h4>${q.v?.[1] >= 3 ? badge(q.v) : ''}<p>${paint(q.b)}</p></section>`).join('')}</div>` : ''}${out.told ? '' : `<div class="bf-w"><b>${out.up[0]}</b><span>${paint(out.up[1])}</span><b>${out.down[0]}</b><span>${paint(out.down[1])}</span></div>`}<div class="bf-s"></div>`;
    el.shown = c.sym + view; const box = el.querySelector('.bf-s'); news().then(l => { if (el.run !== run || !box.isConnected) return; const p = l.some(x => x.raw.zh) ? choose(l.filter(x => x.raw.zh && (view === 'now' || x.t < out.t)), c.sym, out) : pick(l.map(x => ({ ...x, w: weigh(x.raw, c.sym) })), out)?.reverse(); if (!p) return; const inText = new Set((out.steps || []).map(q => q.id).filter(Boolean)); if (inText.size) { const all = p.length; p.splice(0, all, ...p.filter(x => !inText.has(x.raw._id))); if (!p.length) return; } box.innerHTML = (p.length ? p.map(x => { const t = x.x.toUpperCase().startsWith(x.s.toUpperCase() + ':') ? x.x.slice(x.s.length + 1).trim() : x.x; if (x.raw.zh) return `<div class="bf-z"><time>${view === 'now' && x.t < midnight(Date.now()) ? '昨天<br>' : ''}${stamp(x.t).split(' ').at(-1)}</time><span>${mark(x.raw, c.sym)}${esc(x.raw.zh)} <em>${esc(x.s)}</em><q hidden>${esc(x.x)}</q></span></div>`; return `<div><time>${stamp(x.t).split(' ').at(-1)}</time><span>${esc(t.length > 150 ? t.slice(0, 148) + '…' : t)} <em>${esc(x.s)}</em></span></div>`; }).join('') : '<div><span>没筛到有关的大消息。</span></div>'); }).catch(() => { if (el.run === run && box.isConnected) box.innerHTML = '<div><span>消息没读到。</span></div>'; });
  }
  const button = c => c.host.querySelector('[data-mk=brief]');
  function close(c) { c.brief?.remove(); c.brief = null; button(c)?.setAttribute('aria-pressed', 'false'); }
  function open(c) {
    for (const x of livePanels) if (x !== c && x.brief) close(x); if (c.brief) return; const el = c.brief = document.createElement('div'); el.className = 'bf';
    el.innerHTML = '<div class="bf-h"><button type="button" data-v="now">现在</button><button type="button" data-v="4h">每 4 小时</button><button type="button" data-v="day">昨天</button><button type="button" class="bf-x" aria-label="关闭">×</button></div><div class="bf-n"></div><div class="bf-b"><p>正在读行情</p></div>';
    el.onclick = e => { const z = e.target.closest('.bf-z'); if (z) { const q = z.querySelector('q'); q.hidden = !q.hidden; return; } const b = e.target.closest('button'); if (!b) return; if (b.classList.contains('bf-x')) { window.dkBriefOn = false; return close(c); } if (b.dataset.v) { view = b.dataset.v; back = 0; } else back = Math.max(0, Math.min(KEEP, back + +b.dataset.go)); draw(c); };
    c.host.append(el); // on a phone all below the tools
    if (matchMedia('(max-width:600px) and (max-device-width:600px)').matches) { const t = button(c)?.getBoundingClientRect(), h = c.host.getBoundingClientRect(); if (t?.height) { const top = Math.round((button(c).closest('.ph-mk') || button(c)).getBoundingClientRect().bottom - h.top); if (top > 20 && top < h.height / 2) { el.style.top = top + 'px'; el.style.maxHeight = 'none'; } } }
    button(c)?.setAttribute('aria-pressed', 'true'); draw(c); clearInterval(timer); timer = setInterval(() => { if (document.hidden) return; const x = livePanels.find(p => p.brief); if (!x) return clearInterval(timer); if (got[x.sym]?.due !== Math.floor((Date.now() - 4000) / Q)) draw(x); }, 5000);
  }
  window.dkBrief = { open, close, weight, pick };
})();
if (typeof module !== 'undefined') module.exports = DKBrief;
