
// ---------- 状態 ----------
let S = null;
function newRun() {
  const bl = new Set();
  while (bl.size < 4) bl.add(String(rnd(1000, 9999)));
  S = {
    state: 'title', night: 1, perks: {}, owned: [{ id: 'center', gx: 1, gy: 1 }], total: 0, blacklist: [...bl], callSeq: 0, history: [], use: {},
    calls: [], tasks: [], pending: [], toasts: [], units: [], garages: [], hosps: [], selected: null, plan: null,
    combo: 0, nm: { global: 0, amb: 0, prod: 1 }, peak: 0, peakG: 0, maxCombo: 0, mx: {}, jn: { t1: 0, t2: 0, t3: 0 },
    clock: 0, score: 0, quota: 0, fails: 0, saved: 0, caught: 0, wasted: 0, miscut: 0, heliLeft: 0, disp: 0, dChoices: [], pChoices: [],
  };
}
const perk = id => !!S.perks[id];
const tagCount = t => PERKS.filter(p => p.tag === t && S.perks[p.id]).length;
const evo = t => tagCount(t) >= 3;
const unitCounts = () => { const r = { amb: 0, fire: 0, police: 0 }; for (const u of S.units) r[u.kind]++; return r; };
function activeBL() {
  const n = S.night;
  const k = n < 2 ? 0 : n < 4 ? 2 : n < 6 ? 3 : 4;
  return S.blacklist.slice(0, k);
}
function rules() {
  const r = [{ text: '担当外の地区・7丁目以降の住所はいたずら', since: 1 }];
  const bl = activeBL();
  if (bl.length) r.push({ text: '常習番号の末尾  ' + bl.join(' '), since: S.night === 4 || S.night === 6 ? S.night : 2 });
  if (S.night >= 3) r.push({ text: 'ふざけた内容の通報も切ってよい', since: 3 });
  if (S.night >= 3) r.push({ text: '意識なし・出血・炎・刃物・侵入は重症', since: 3 });
  return r;
}
const spd = () => TUNE.speed * (perk('siren') ? 1.35 : 1);
const sceneT = (kind, u) => (u && evo('連続出動') && (u.streak || 0) > 0 ? 0 : SCENE[kind]);
const showSev = () => S.night <= 2;
const baseOf = c => (c.type === 'fire' ? 120 + (perk('ladder') ? 60 : 0) : c.sev === 'severe' ? 100 : 40);

function buildUnits() {
  S.units = [];
  const cnt = { amb: 0, fire: 0, police: 0 };
  const add = (g, kind) => {
    cnt[kind]++;
    S.units.push({ id: kind + cnt[kind], kind, label: UNAME[kind] + cnt[kind], gid: g.id, home: g.pt, x: g.pt.x, y: g.pt.y, h: true, state: 'idle', path: [], pi: 0, callId: null, taskId: null, sceneLeft: 0, streak: 0 });
  };
  for (const g of S.garages) for (const k of ['amb', 'fire', 'police']) for (let i = 0; i < g.cnt[k]; i++) add(g, k);
  const busiest = kind => {
    let pool = S.garages.filter(g => g.cnt[kind] > 0);
    if (kind === 'amb' || !pool.length) pool = S.garages;
    return pool.reduce((m, g) => ((S.use[g.id] || 0) > (S.use[m.id] || 0) ? g : m), pool[0]);
  };
  if (perk('amb_plus')) add(busiest('amb'), 'amb');
  if (perk('fire_plus')) add(busiest('fire'), 'fire');
  if (perk('patrol_plus')) add(busiest('police'), 'police');
}

// ---------- 病院 ----------
const accepts = (h, dept) => h.depts.includes(dept) || (dept === '熱傷' && h.depts.includes('外科'));
const freeBeds = h => h.beds - h.occ.filter(r => r > S.clock).length;
function hospOptions(pt) {
  return S.hosps.map(h => ({ h, L: rlen(pt, h.pt) })).sort((a, b) => a.L - b.L).slice(0, 4).map(o => o.h);
}
const odOf = id => S.owned.find(o => o.id === id);

// ---------- 通報の生成 ----------
function genNumber(black) {
  const four = () => String(rnd(1000, 9999));
  if (black) return (chance(0.5) ? '090-' : '080-') + four() + '-' + pick(activeBL());
  if (chance(0.1)) return '非通知';
  let tail;
  do { tail = four(); } while (S.blacklist.includes(tail));
  return chance(0.45) ? '0258-' + rnd(10, 99) + '-' + tail : (chance(0.5) ? '090-' : '080-') + four() + '-' + tail;
}
function pickDistrict() {
  const tot = S.owned.reduce((s, o) => s + DIST_BY[o.id].rate, 0);
  let r = Math.random() * tot;
  for (const o of S.owned) { if ((r -= DIST_BY[o.id].rate) < 0) return o; }
  return S.owned[0];
}
function weightedType(d) {
  const ws = WEIGHTS.map(([t, w]) => [t, w * ((d.mul && d.mul[t]) || 1)]);
  let r = Math.random() * ws.reduce((s, w) => s + w[1], 0);
  for (const [t, w] of ws) { if ((r -= w) < 0) return t; }
  return 'medical';
}
function pickSev(type, d) {
  if (type === 'fire') return 'severe';
  if (type === 'crash_property') return 'mild';
  let p = 0.35 + 0.04 * S.night + (d.sevBias || 0);
  if (d.mildBias) p *= 1 - d.mildBias;
  return chance(p) ? 'severe' : 'mild';
}
function deptOf(type, text) {
  if (type === 'fire_injury') return '熱傷';
  if (type === 'crash_injury') return '外科';
  return /血|切っ|くじ|けが|腫れ|すりむ|ころん|転/.test(text) ? '外科' : '内科';
}
function baseCall(t) {
  return { id: 0, t, type: null, sev: 'mild', prankKind: null, need: null, did: null, addr: '', caller: '', text: '', number: '', deadline: 0, idealArrival: null,
    status: 'waiting', pt: null, traced: false, stamp: null, result: null, unit: null, patient: false, dept: null, injured: false, rescue: false, fake: false };
}
function genReal(t, od, type, sev) {
  od = od || pickDistrict();
  const d = DIST_BY[od.id];
  type = type || weightedType(d);
  sev = sev || pickSev(type, d);
  const c = baseCall(t);
  let arr = TPL[type][sev];
  if (d.elderly && type === 'medical') { const f = arr.filter(x => /年配|中年の女性/.test(x[0])); if (f.length) arr = f; }
  const tpl = pick(arr);
  c.type = type; c.sev = sev; c.need = NEED[type]; c.did = od.id;
  const blk = rnd(1, 6);
  c.addr = `${d.name}${blk}丁目${rnd(1, 9)}番`;
  c.caller = tpl[0]; c.text = tpl[1]; c.number = genNumber(false);
  if (d.drunk && type === 'suspicious' && chance(0.5)) c.caller = '酔った男性';
  c.pt = locIn(od, blk);
  if (c.need === 'amb') { c.patient = true; c.dept = deptOf(type, c.text); }
  if (type === 'fire' && sev === 'severe' && chance(0.4)) {
    c.injured = true;
    if (perk('rescue')) { c.rescue = true; c.patient = true; c.dept = '熱傷'; }
  }
  return c;
}
function genPrank(t, od) {
  od = od || pickDistrict();
  const d = DIST_BY[od.id], n = S.night, c = baseCall(t);
  const kinds = ['address'];
  if (activeBL().length) kinds.push('number');
  if (n >= 3) { kinds.push('absurd'); if (d.absurd) for (let i = 1; i < d.absurd; i++) kinds.push('absurd'); }
  c.type = 'prank'; c.prankKind = pick(kinds); c.did = od.id;
  let tpl;
  if (c.prankKind === 'absurd') { tpl = pick(TPL.absurd); c.sev = 'mild'; }
  else {
    const ty = pick(REAL_TYPES); c.sev = pickSev(ty, d);
    tpl = pick(TPL[ty][c.sev]);
  }
  const blk = rnd(1, 6);
  if (c.prankKind === 'address') {
    const foreign = DIST.filter(x => !S.owned.some(o => o.id === x.id));
    c.fake = true;
    if (foreign.length && chance(0.5)) c.addr = `${pick(foreign).name}${rnd(1, 6)}丁目${rnd(1, 9)}番`;
    else c.addr = `${d.name}${rnd(7, 9)}丁目${rnd(1, 9)}番`;
  } else c.addr = `${d.name}${blk}丁目${rnd(1, 9)}番`;
  c.caller = tpl[0]; c.text = tpl[1];
  if (d.drunk && chance(0.5)) c.caller = '酔った男性';
  c.number = c.prankKind === 'number' ? genNumber(true) : genNumber(false);
  c.pt = locIn(od, blk);
  c.traced = perk('trace') && chance(0.5);
  c.deadline = PRANK_DEAD;
  return c;
}

// 到着時刻を層化して決める
function schedule(N, n) {
  const slots = n >= 3 ? Math.max(1, Math.round(N / 1.2)) : N;
  const extra = Math.max(0, N - slots);
  const idx = shuffle([...Array(slots).keys()]);
  const dbl = new Set(idx.slice(0, extra));
  const w = (430 - 3) / slots, out = [];
  for (let i = 0; i < slots; i++) {
    const t = 3 + (i + 0.15 + 0.7 * Math.random()) * w;
    out.push({ t, second: false });
    if (dbl.has(i)) out.push({ t: Math.min(430, t + 2 + 4 * Math.random()), second: true });
  }
  return out.sort((a, b) => a.t - b.t);
}

// ---------- 理想の指令員 ----------
function simulate(calls) {
  const R = Math.max(12, 20 - S.night), sp = spd();
  for (const h of S.hosps) h.sim = [];
  const U = S.units.map(u => ({ kind: u.kind, home: u.home, busy: [] }));
  const earliest = (list, s0, d) => {
    let s = s0;
    for (const [a, b] of list) { if (s + d <= a) break; if (b > s) s = b; }
    return s;
  };
  const bedOK = (h, a, b) => {
    const ov = h.sim.filter(r => r[0] < b && r[1] > a);
    for (const p of [a, ...ov.map(r => r[0]).filter(x => x > a)]) if (ov.filter(r => r[0] <= p && r[1] > p).length >= h.beds) return false;
    return true;
  };
  const place = c => {
    let best = null;
    const opts = c.patient ? hospOptions(c.pt).filter(h => accepts(h, c.dept)) : null;
    for (const u of U) {
      if (u.kind !== c.need) continue;
      const tr = rlen(u.home, c.pt) / sp, sc = SCENE[u.kind];
      let cand = null;
      if (!c.patient) {
        const tot = tr + sc + tr, s = earliest(u.busy, c.t + R, tot);
        cand = { u, s, tot, tr, sc };
      } else {
        const hs = opts.map(h => ({ h, th: rlen(c.pt, h.pt) / sp, tb: rlen(h.pt, u.home) / sp })).sort((a, b) => (a.th + a.tb) - (b.th + b.tb));
        for (const o of hs) {
          const tot = tr + sc + o.th + o.tb, s = earliest(u.busy, c.t + R, tot), t0 = s + tr + sc;
          if (bedOK(o.h, t0, t0 + o.th + TUNE.stay)) { cand = { u, s, tot, tr, sc, h: o.h, th: o.th, t0 }; break; }
        }
      }
      if (cand && (!best || cand.s + cand.tr < best.s + best.tr)) best = cand;
    }
    return best;
  };
  const commit = (c, p) => {
    p.u.busy.push([p.s, p.s + p.tot]); p.u.busy.sort((a, b) => a[0] - b[0]);
    c.idealArrival = p.s + p.tr;
    if (p.h) p.h.sim.push([p.t0, p.t0 + p.th + TUNE.stay]);
  };
  const altTypes = ['fire', 'medical', 'crash_injury', 'suspicious'];
  const queue = calls.filter(c => c.type !== 'prank' && c.sev === 'severe');
  const mild = calls.filter(c => c.type !== 'prank' && c.sev !== 'severe');
  const replace = (c0, c) => { const i = calls.indexOf(c0); if (i >= 0) calls[i] = c; };
  const followUp = c => {
    const f = baseCall(c.idealArrival);
    f.type = 'fire_injury'; f.sev = 'severe'; f.need = 'amb'; f.patient = true; f.dept = '熱傷'; f.did = c.did; f.addr = c.addr; f.pt = c.pt;
    f.caller = '消防隊'; f.text = '消防隊です。現場に負傷者がいます。救急をお願いします'; f.number = '消防指令'; f.parent = c;
    return f;
  };
  while (queue.length) {
    queue.sort((a, b) => a.t - b.t);
    const c0 = queue.shift();
    let c = c0, p = place(c);
    if (c0.type === 'fire_injury') {
      if (!p) { calls.splice(calls.indexOf(c0), 1); c0.parent.injured = false; continue; }
      commit(c, p); continue;
    }
    if (!p || p.s - (c.t + R) > 15) {
      let found = null;
      for (const ty of shuffle(altTypes.filter(t => t !== c0.type))) {
        const cand = genReal(c0.t, odOf(c0.did), ty, 'severe'), pp = place(cand);
        if (pp && pp.s - (cand.t + R) <= 15) { found = [cand, pp]; break; }
      }
      if (found) { c = found[0]; p = found[1]; replace(c0, c); }
      else { c = genReal(c0.t, odOf(c0.did), pick(['suspicious', 'crash_property']), 'mild'); replace(c0, c); mild.push(c); continue; }
    }
    if (c.rescue && !p.h) { c.rescue = false; c.patient = false; c.injured = false; }
    commit(c, p);
    if (c.type === 'fire' && c.injured && !c.rescue) { const f = followUp(c); calls.push(f); queue.push(f); }
  }
  mild.sort((a, b) => a.t - b.t);
  for (const c0 of mild) {
    let c = c0, p = place(c);
    if (!p) { c = genReal(c0.t, odOf(c0.did), pick(['suspicious', 'crash_property']), 'mild'); replace(c0, c); p = place(c); }
    commit(c, p);
  }
  for (const c of calls) {
    if (c.type === 'prank') continue;
    c.deadline = (c.idealArrival - c.t) + SLACK[c.sev];
  }
  guardNatural(calls);
  calls.sort((a, b) => a.t - b.t);
}
// 先を読まず「来たらすぐ出す (重症優先)」と動いた場合の到着時刻。間に合わない通報は到着 +3 分まで猶予を延ばす
function guardNatural(calls) {
  const sp = spd(), free = S.units.map(() => 0);
  const real = calls.filter(c => c.type !== 'prank').sort((a, b) => a.t - b.t);
  const waiting = [];
  let i = 0;
  const key = c => [c.sev === 'severe' ? 0 : 1, c.t + c.deadline];
  for (let now = 0; now <= NIGHT_LEN + 60 && (i < real.length || waiting.length); now += 0.5) {
    while (i < real.length && real[i].t <= now) waiting.push(real[i++]);
    if (!waiting.length) continue;
    waiting.sort((a, b) => { const ka = key(a), kb = key(b); return ka[0] - kb[0] || ka[1] - kb[1]; });
    for (let w = 0; w < waiting.length; w++) {
      const c = waiting[w];
      let bu = -1, bl = Infinity;
      S.units.forEach((u, k) => { if (u.kind === c.need && free[k] <= now) { const L = rlen(u.home, c.pt); if (L < bl) { bl = L; bu = k; } } });
      if (bu < 0) continue;
      const u = S.units[bu], tr = bl / sp, arr = now + tr;
      let rest = tr;
      if (c.patient) {
        const hs = hospOptions(c.pt).filter(h => accepts(h, c.dept));
        const th = hs.length ? Math.min(...hs.map(h => rlen(c.pt, h.pt) / sp)) : tr;
        const h0 = hs.length ? hs.reduce((m, h) => (rlen(c.pt, h.pt) < rlen(c.pt, m.pt) ? h : m), hs[0]) : null;
        rest = th + (h0 ? rlen(h0.pt, u.home) / sp : tr);
      }
      free[bu] = now + tr + SCENE[c.need] + rest;
      if (arr > c.t + c.deadline) c.deadline = arr - c.t + 3;
      waiting.splice(w--, 1);
    }
  }
}

function planNight() {
  const n = S.night;
  const sumRate = S.owned.reduce((s, o) => s + DIST_BY[o.id].rate, 0);
  const N = Math.max(8, Math.round(TUNE.vol0 + TUNE.volk * sumRate));
  const sch = schedule(N, n);
  const pr = 0.12 + 0.03 * (n - 1);
  const calls = [];
  let prevReal = null;
  for (const e of sch) {
    const od = pickDistrict(), d = DIST_BY[od.id];
    const pp = Math.min(0.6, pr * (d.prank || 1) * (perk('flame') ? 1.5 : 1));
    let c;
    if (chance(pp)) { c = genPrank(e.t, od); prevReal = null; }
    else {
      let type = null;
      if (e.second && prevReal && chance(0.7)) type = pick(REAL_TYPES.filter(t => NEED[t] === prevReal.need));
      c = genReal(e.t, od, type);
      prevReal = c;
    }
    calls.push(c);
  }
  simulate(calls);
  calls.forEach(c => { c.id = ++S.callSeq; });
  S.plan = calls;
  S.quota = quotaFor(n);
}
function startNight() {
  if (!S.plan) planNight();
  const plan = S.plan; S.plan = null;
  liveApply(plan);
  for (const u of S.units) Object.assign(u, { x: u.home.x, y: u.home.y, h: true, state: 'idle', path: [], pi: 0, callId: null, taskId: null, sceneLeft: 0, streak: 0, auto: false });
  for (const h of S.hosps) h.occ = [];
  Object.assign(S, {
    state: 'night', paused: false, clock: 0, score: 0, fails: 0, saved: 0, caught: 0, wasted: 0, miscut: 0,
    calls: [], tasks: [], pending: plan, selected: null, autoNextAt: 0, toasts: [], pressed: null, disp: 0,
    nm: { global: 0, amb: 0, prod: 1 }, peak: 0, peakG: 0, maxCombo: S.combo || 0, mx: {}, quotaHit: false, autoUsed: false,
    heliLeft: evo('救命') ? 3 : 0, comboAt: 0, crackAt: 0,
  });
  FX.parts.length = 0;
}
function toBriefing() {
  S.state = 'briefing';
  buildWorld(); buildUnits();
  S.calls = []; S.tasks = []; S.pending = []; S.selected = null;
  planNight();
  livePrefetch(S.plan);
}
const callById = id => S.calls.find(c => c.id === id);
const sel = () => (S.calls && (S.calls.find(c => c.id === S.selected) || S.tasks.find(t => t.id === S.selected))) || null;
const isTask = c => !!(c && c.isTask);
const active = () => S.calls.filter(c => c.status === 'waiting' || c.status === 'dispatched').concat(S.tasks.filter(t => t.status === 'open')).sort((a, b) => a.t - b.t);
const actionable = c => !!c && (c.isTask ? c.status === 'open' : c.status === 'waiting');

// ---------- 演出 (FX) と段階的な報酬 ----------
const FX = { shakeAt: 0, shakeDur: 0, shakeMag: 0, parts: [], flickAt: 0, flickDur: 0, flickNext: 0 };
const JC = { lastChime: -1e9, lastBig: -1e9, lastTier: 0, hitUntil: 0, flashAt: -1e9, flashCol: '#ffffff', n: { t1: 0, t2: 0, t3: 0 } };
let REDUCE = false;
try { REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { REDUCE = false; }
const PARTCAP = 120;
function shake(mag, dur) {
  if (REDUCE) return;
  FX.shakeAt = performance.now(); FX.shakeMag = mag; FX.shakeDur = dur;
}
function burst(x, y, n, cols, kind, speed, life) {
  const t = performance.now();
  if (REDUCE && kind !== 'ink') n = Math.ceil(n / 2);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = speed * (0.4 + Math.random() * 0.8);
    FX.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'ink' ? speed * 0.3 : 0), col: cols[i % cols.length], kind, at: t, life });
  }
  if (FX.parts.length > PARTCAP) FX.parts.splice(0, FX.parts.length - PARTCAP);
}
function domCol() {
  let best = null, bc = 0;
  for (const t of TAGS) { const k = tagCount(t); if (k > bc) { bc = k; best = t; } }
  return best ? TAGCOL[best] : C.amber;
}
const READ = { x: 170, y: 278 };       // コンボ表示の位置
function isMile(k) { return k === 5 || k === 10 || k === 20 || k === 30 || k === 50 || (k > 50 && (k - 50) % 25 === 0); }
// 2段目以上の演出。1.5秒に1回まで、重なったら高い段だけ
function juice(tier, kind) {
  const t = performance.now();
  if (t - JC.lastBig < 1500 && tier <= JC.lastTier) return false;
  JC.lastBig = t; JC.lastTier = tier;
  if (JC.log) JC.log.push([t, tier, kind, FX.parts.length]);
  JC.n[tier === 2 ? 't2' : 't3']++;
  if (S) S.jn[tier === 2 ? 't2' : 't3']++;
  const col = domCol();
  if (tier === 2) {
    burst(READ.x, READ.y, rnd(12, 20), [col, '#ffffff', col], 'spark', 90, 700);
    sfx.arp();
    if (S) S.comboAt = t;
  } else {
    const cols = [col, '#ffffff', col, '#ffd34a'];
    const n = 36;
    for (let i = 0; i < n; i++) {
      FX.parts.push({ x: 20 + Math.random() * 600, y: 10 + Math.random() * 120, vx: (Math.random() - 0.5) * 60, vy: 20 + Math.random() * 60, col: cols[i % cols.length], kind: 'conf', at: t, life: 1400 });
    }
    if (REDUCE) FX.parts.splice(-Math.floor(n / 2));
    if (FX.parts.length > PARTCAP) FX.parts.splice(0, FX.parts.length - PARTCAP);
    sfx.fanfare();
    if (!REDUCE) { JC.hitUntil = t + 80; JC.flashAt = t; JC.flashCol = col; }
    if (S) S.comboAt = t;
  }
  return true;
}
function checkJuice() {
  const gm = globalMult();
  if (S.state === 'night') {
    S.peakG = Math.max(S.peakG, gm);
    for (const X of [3, 5, 10, 20]) if (gm >= X && !S.mx[X]) { S.mx[X] = 1; juice(2, 'mult'); }
    if (!S.quotaHit && S.score >= S.quota) { S.quotaHit = true; juice(3, 'quota'); }
  }
}
function comboUp(n = 1) {
  const prev = S.combo;
  S.combo += n; S.maxCombo = Math.max(S.maxCombo, S.combo);
  S.comboAt = performance.now();
  for (let k = prev + 1; k <= S.combo; k++) if (isMile(k)) { juice(2, 'combo'); break; }
}
function comboBreak() {
  if (S.combo > 0) { S.combo = 0; S.crackAt = performance.now(); sfx.deflate(); }
}
function globalMult() {
  let add = 0.1 * S.combo + S.nm.global;
  if (evo('連続出動')) add += TUNE.evoChain * S.units.reduce((s, u) => s + (u.streak || 0), 0);
  return (1 + add) * S.nm.prod;
}

function toast(x, y, text, col, size = 20) {
  S.toasts.push({ x, y, text, col, size, at: performance.now() });
  if (S.toasts.length > 40) S.toasts.splice(0, S.toasts.length - 40);
}
function popPos(c) {
  if (c.fake || !c.pt) return { x: MAP.x + MAP.w / 2, y: MAP.y + 40 };
  const p = toScr(c.pt); return { x: p.x, y: p.y - 10 };
}
function toastCall(c, text, col, size) { const p = popPos(c); toast(p.x, p.y, text, col, size); }
function addScore(v) { S.score += v; }
function stamp(c, label, col) {
  c.stamp = { label, col, at: performance.now() }; sfx.stamp();
  shake(1, 100);
  burst(MX + MW - 78, MY + 92, 7, [col, '#2b261e'], 'ink', 70, 450);
}
function queueNext() { S.autoNextAt = performance.now() + 550; }

// 得点 = 基礎点 × 倍率。倍率 = (1 + 0.1×コンボ + 加算) × 乗算
function award(c, kind, u, o) {
  o = o || {};
  if (!o.noCombo) comboUp(1 + (o.extraCombo || 0));
  let add = 0.1 * S.combo + S.nm.global;
  if (evo('連続出動')) add += TUNE.evoChain * S.units.reduce((s, x) => s + (x.streak || 0), 0);
  if (kind === 'amb') { add += S.nm.amb; if (perk('medic') && c.sev === 'severe') add += TUNE.medic; }
  if (u && perk('chain')) add += TUNE.chain * (u.streak || 0);
  if (o.quick) add += TUNE.quick;
  let prod = S.nm.prod;
  if (kind === 'fire' && evo('消火')) prod *= TUNE.fireEvo;
  if (o.mulx) prod *= o.mulx;
  const mult = (1 + add) * prod, f = o.f || 1;
  const v = Math.round(o.base * mult * f);
  addScore(v);
  S.peak = Math.max(S.peak, mult);
  const col = mult >= 8 ? '#ff8a4a' : mult >= 3 ? '#ffd34a' : C.green;
  const size = Math.max(20, Math.min(34, Math.round(20 + (mult - 1) * 1.8)));
  const text = `${o.base} × ${mult.toFixed(1)}${f !== 1 ? ' × ' + f.toFixed(1) : ''} = ${v}`;
  const p = o.pos || popPos(c);
  toast(p.x, p.y, (o.tag ? o.tag + ' ' : '') + text, col, size);
  if (!o.noChime) sfx.chime(S.combo);
  checkJuice();
  return v;
}

// ---------- 車両の運用 ----------
const available = kind => S.units.filter(u => u.kind === kind && (u.state === 'idle' || (u.state === 'returning' && (perk('direct') || perk('chain')))));
const unitPt = u => ({ x: u.x, y: u.y, h: u.h });
function launch(u, c, auto) {
  const r = route(unitPt(u), c.pt);
  u.streak = u.state === 'returning' ? (u.streak || 0) + 1 : 0;
  u.state = 'going'; u.callId = c.id; u.path = r; u.pi = 0; u.auto = !!auto; u.taskRef = null;
  c.status = 'dispatched'; c.unit = u.id;
  S.use[u.gid] = (S.use[u.gid] || 0) + 1;
}
function dispatch(kind) {
  const c = sel();
  if (!c || c.isTask || c.status !== 'waiting') return false;
  const pool = available(kind);
  if (!pool.length) { sfx.nope(); toast(484, 196, `空いている${UNAME[kind]}がない`, C.red); return false; }
  let best = null, bl = Infinity;
  for (const u of pool) { const L = rlen(unitPt(u), c.pt); if (L < bl) { best = u; bl = L; } }
  launch(best, c, false);
  stamp(c, '出動 ' + best.label, C.red);
  queueNext();
  return true;
}
function cutCall() {
  const c = sel();
  if (!c || c.isTask || c.status !== 'waiting') return false;
  c.status = 'cut';
  stamp(c, 'いたずら', C.red);
  if (c.type === 'prank') {
    if (perk('voice')) S.nm.global += TUNE.voice;
    const ev = evo('嘘発見器');
    if (ev) S.nm.prod *= TUNE.arrest;
    const v = award(c, 'prank', null, { base: perk('flame') ? 80 : 20, extraCombo: ev ? 3 : 0 });
    S.caught++; c.result = { text: `見抜いた +${v}`, col: C.green };
  } else {
    addScore(-80); S.fails++; S.miscut++; c.result = { text: '本物だった -80', col: C.red };
    toastCall(c, '本物の通報だった -80', C.red); sfx.bad(); shake(3, 200); comboBreak();
  }
  queueNext();
  return true;
}
function heli() {
  const c = sel();
  if (!c || c.isTask || c.status !== 'waiting' || !evo('救命') || S.heliLeft <= 0) return false;
  stamp(c, 'ドクターヘリ', C.red);
  if (c.type === 'prank') { c.status = 'prank_hit'; addScore(-30); S.wasted++; comboBreak(); c.result = { text: 'いたずらだった -30', col: C.red }; toastCall(c, 'いたずらだった -30', C.red); S.heliLeft--; }
  else if (c.need !== 'amb') { addScore(-10); comboBreak(); toastCall(c, 'ヘリでは対応できない -10', C.red); sfx.nope(); }
  else {
    S.heliLeft--; c.status = 'resolved'; S.saved++;
    const v = award(c, 'amb', null, { base: baseOf(c), mulx: TUNE.heli, tag: 'ヘリ' });
    c.result = { text: `ヘリが対応 +${v}`, col: C.green };
    if (!S.autoUsed) { S.autoUsed = true; juice(3, 'heli'); }
  }
  queueNext();
  return true;
}

function startReturn(u) {
  u.state = 'returning'; u.callId = null; u.taskId = null; u.taskRef = null; u.auto = false;
  u.path = route(unitPt(u), u.home); u.pi = 0;
}
function arrive(u) {
  const c = callById(u.callId);
  u.h = c.pt.h;
  if (c.type === 'prank') {
    c.status = 'prank_hit'; addScore(-30); S.wasted++; comboBreak();
    c.result = { text: 'いたずらだった -30', col: C.red };
    toastCall(c, 'いたずらだった -30', C.red); sfx.nope();
    startReturn(u); return;
  }
  if (c.status === 'failed') { startReturn(u); return; }
  if (u.kind !== c.need) {
    addScore(-10); comboBreak(); c.status = 'waiting'; c.unit = null; c.stamp = null;
    toastCall(c, `${UNAME[u.kind]}では対応できない -10`, C.red); sfx.nope();
    if (!actionable(sel())) S.selected = c.id;
    startReturn(u); return;
  }
  const fast = S.clock <= c.idealArrival + QUICK_WIN;
  if (c.patient && c.need === 'amb') {
    c.status = 'onscene'; c.result = { text: '現着。搬送待ち', col: C.green };
    comboUp(1); sfx.chime(S.combo);
    if (fast && perk('golden')) { S.nm.amb += TUNE.golden; toastCall(c, 'ゴールデンタイム 救急倍率+' + TUNE.golden, '#ffd34a'); }
    toastCall(c, fast ? '迅速! 現着' : '現着', C.green);
    checkJuice();
  } else {
    if (fast && perk('block') && c.type === 'fire') { S.nm.global += TUNE.block; }
    const v = award(c, c.need, u, { base: baseOf(c), quick: fast, tag: fast ? '迅速!' : '' });
    c.status = 'resolved'; S.saved++;
    c.result = { text: `${fast ? '迅速 ' : ''}対応完了 +${v}`, col: C.green };
    if (u.auto) { /* 自動出動の到着 */ }
  }
  u.state = 'scene'; u.sceneLeft = sceneT(u.kind, u);
}
function endScene(u) {
  const c = callById(u.callId);
  if (c && c.patient && c.status !== 'failed') {
    const t = { id: ++S.callSeq, isTask: true, status: 'open', t: S.clock, call: c, unitId: u.id, dept: c.dept, sev: c.sev, caller: c.caller, addr: c.addr, pt: c.pt, tries: 0, base: c.type === 'fire' ? 100 : baseOf(c) };
    S.tasks.push(t); u.state = 'wait'; u.taskId = t.id; u.taskRef = t;
    if (!actionable(sel())) S.selected = t.id;
    sfx.ring();
    if (perk('accord')) autoAssign(t, true);
  } else startReturn(u);
}
function bestHospital(t) {
  const opts = hospOptions(t.pt).filter(h => accepts(h, t.dept) && freeBeds(h) > 0);
  const ex = opts.filter(h => h.depts.includes(t.dept));
  return (ex.length ? ex : opts)[0] || null;
}
function autoAssign(t, accord) {
  const h = bestHospital(t);
  if (!h) return false;
  assign(t, h, { auto: !accord, accord: !!accord });
  return true;
}
function assign(t, h, o) {
  const u = S.units.find(x => x.id === t.unitId);
  const age = S.clock - t.t;
  const pf = age <= 15 ? 1 : age >= 45 ? 0.5 : 1 - 0.5 * (age - 15) / 30;
  const exact = h.depts.includes(t.dept);
  h.occ.push(S.clock + rlen(t.pt, h.pt) / spd() + TUNE.stay);
  u.state = 'carry'; u.path = route(unitPt(u), h.pt); u.pi = 0; u.hosp = h; u.pf = pf * (exact ? 1 : 0.6);
  u.first = !!o.accord || (t.tries === 0 && !o.auto);
  u.taskRef = t; t.status = 'done'; t.hosp = h;
  const p = toScr(t.pt);
  toast(p.x, p.y - 10, `${h.name}へ${o.accord ? ' (協定)' : ''}`, C.text, 16);
  if (S.selected === t.id) S.selected = null;
  queueNext();
}
function chooseHospital(i) {
  const t = sel();
  if (!isTask(t) || t.status !== 'open') return false;
  const h = hospOptions(t.pt)[i];
  if (!h) return false;
  if (!accepts(h, t.dept) || freeBeds(h) <= 0) {
    t.tries++; comboBreak(); sfx.nope();
    const p = toScr(h.pt); toast(p.x, p.y - 10, '受け入れ不可', C.red); shake(2, 120);
    return false;
  }
  assign(t, h, { auto: false });
  return true;
}
function deliver(u) {
  const t = u.taskRef, c = t.call, h = u.hosp;
  u.h = h.pt.h;
  const f = u.pf;
  const v = award(c, 'amb', u, { base: t.base, f: Math.round(f * 100) / 100, noCombo: !u.first, pos: (() => { const p = toScr(h.pt); return { x: p.x, y: p.y - 10 }; })(), tag: h.name });
  c.status = 'resolved'; S.saved++; c.result = { text: `搬送完了 +${v}`, col: C.green };
  startReturn(u);
}
function moveUnit(u, dm, sp) {
  if (u.state === 'scene') { u.sceneLeft -= dm; if (u.sceneLeft <= 0) endScene(u); return; }
  if (u.state !== 'going' && u.state !== 'returning' && u.state !== 'carry') return;
  let dist = sp * dm;
  while (dist > 0 && u.pi < u.path.length) {
    const p = u.path[u.pi];
    const dx = p.x - u.x, dy = p.y - u.y, L = Math.abs(dx) + Math.abs(dy);
    if (Math.abs(dy) < 0.01 && Math.abs(dx) > 0.01) u.h = true;
    else if (Math.abs(dx) < 0.01 && Math.abs(dy) > 0.01) u.h = false;
    if (L <= dist) { u.x = p.x; u.y = p.y; dist -= L; u.pi++; }
    else { u.x += (dx / L) * dist; u.y += (dy / L) * dist; dist = 0; }
  }
  if (u.pi >= u.path.length) {
    if (u.state === 'going') arrive(u);
    else if (u.state === 'carry') deliver(u);
    else { u.state = 'idle'; u.x = u.home.x; u.y = u.home.y; u.h = true; u.streak = 0; }
  }
}

function runAutomation() {
  if (perk('patrol')) {
    for (const c of S.calls) {
      if (c.status !== 'waiting' || c.type !== 'suspicious' || c.sev !== 'mild' || S.clock - c.t < (perk("cam") ? 0 : 10)) continue;
      let best = null, bl = Infinity;
      for (const u of S.units) if (u.kind === 'police' && u.state === 'idle') { const L = rlen(unitPt(u), c.pt); if (L < bl) { bl = L; best = u; } }
      if (best && bl <= TUNE.patrolR + 60) {
        launch(best, c, true);
        c.stamp = { label: '巡回出動', col: '#4f86e0', at: performance.now() };
        toastCall(c, '巡回が向かう', '#7fb0ff', 16);
      }
    }
  }
  if (evo('巡回')) {
    for (const c of S.calls) {
      if (c.status !== 'waiting' || c.type === 'prank' || c.sev !== 'mild' || S.clock - c.t < 5) continue;
      S.nm.global += TUNE.town;
      c.status = 'resolved'; S.saved++;
      c.stamp = { label: '町ぐるみ', col: '#2f9a60', at: performance.now() };
      const v = award(c, c.need, null, { base: baseOf(c), tag: '町ぐるみ' });
      c.result = { text: `自動解決 +${v}`, col: C.green };
      if (!S.autoUsed) { S.autoUsed = true; juice(3, 'auto'); }
    }
  }
}

function update(dt) {
  const dm = dt * TS;
  S.clock = Math.min(NIGHT_LEN, S.clock + dm);
  while (S.pending.length && S.pending[0].t <= S.clock) {
    const c = S.pending.shift();
    S.calls.push(c); sfx.ring();
    if (!actionable(sel())) S.selected = c.id;
  }
  runAutomation();
  for (const c of S.calls) {
    if ((c.status === 'waiting' || c.status === 'dispatched') && S.clock > c.t + c.deadline) {
      if (c.type === 'prank') { if (c.status === 'waiting') { c.status = 'expired'; c.result = { text: '通話が切れた', col: C.inkDim }; } }
      else {
        const pen = FAILPEN[c.sev];
        c.status = 'failed'; addScore(-pen); S.fails++; comboBreak();
        c.result = { text: `間に合わなかった -${pen}`, col: C.red };
        toastCall(c, `間に合わず -${pen}`, C.red); sfx.bad(); shake(3, 200);
      }
    }
  }
  for (const t of S.tasks) if (t.status === 'open' && S.clock - t.t >= 45) autoAssign(t, false);
  const sp = spd();
  for (const u of S.units) moveUnit(u, dm, sp);
  if (S.autoNextAt && performance.now() >= S.autoNextAt) {
    S.autoNextAt = 0;
    if (!actionable(sel())) { const nx = active().find(actionable); if (nx) S.selected = nx.id; }
  }
  if (S.clock >= NIGHT_LEN) endNight();
}
function endNight() {
  S.total += S.score;
  S.passed = S.score >= S.quota;
  S.history.push({ night: S.night, score: S.score, quota: S.quota, peak: S.peak, peakG: S.peakG, maxCombo: S.maxCombo, jn: { ...S.jn } });
  S.jn = { t1: 0, t2: 0, t3: 0 };
  S.state = 'result';
  S.passed ? sfx.good() : sfx.bad();
}
sfx.good = function () { tone(660, 0.07, 'square', 0.035); tone(990, 0.1, 'square', 0.035, 0.07); };

// ---------- 朝のメール (地区 → 支給品) ----------
function topTag() {
  const sc = {};
  for (const t of TAGS) sc[t] = tagCount(t) * 2;
  for (const o of S.owned) for (const t of DIST_BY[o.id].tags) sc[t] += 1;
  let best = null, bs = 0;
  for (const t of TAGS) if (sc[t] > bs) { bs = sc[t]; best = t; }
  return best;
}
function draftOf(pool, match) {
  const m = shuffle(pool.filter(match)), rest = shuffle(pool.filter(x => !match(x)));
  const out = [];
  if (m.length) out.push(m[0]);
  for (const x of shuffle([...m.slice(1), ...rest])) { if (out.length >= 3) break; out.push(x); }
  return shuffle(out);
}
function toMail1() {
  const tt = topTag();
  S.dChoices = draftOf(DIST.filter(d => !S.owned.some(o => o.id === d.id)), d => !!tt && d.tags.includes(tt)).map(d => d.id);
  S.state = 'mail1'; S.mailTT = tt;
}
function chooseDistrict(id) {
  if (!S.dChoices.includes(id)) return false;
  const taken = new Set(S.owned.map(o => o.gx + ',' + o.gy)), free = [];
  for (const o of S.owned) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const gx = o.gx + dx, gy = o.gy + dy;
    if (gx >= 0 && gx < 3 && gy >= 0 && gy < 3 && !taken.has(gx + ',' + gy) && !free.some(f => f[0] === gx && f[1] === gy)) free.push([gx, gy]);
  }
  const s = pick(free);
  S.owned.push({ id, gx: s[0], gy: s[1] });
  const tt = topTag();
  S.pChoices = draftOf(PERKS.filter(p => !S.perks[p.id]), p => !!tt && p.tag === tt).map(p => p.id);
  S.state = 'mail2'; S.mailTT = tt;
  sfx.stamp();
  return true;
}
function choosePerk(id) {
  if (!S.pChoices.includes(id)) return false;
  const p = PERK_BY[id];
  S.perks[id] = 1; S.night++;
  sfx.stamp();
  if (tagCount(p.tag) === 3) { S.evoNew = p.tag; S.state = 'evo'; S.evoAt = performance.now(); juice(3, 'evo'); sfx.stamp(); }
  else toBriefing();
  return true;
}
function advance() {
  if (S.state === 'title') { toBriefing(); sfx.click(); }
  else if (S.state === 'briefing') { startNight(); sfx.click(); }
  else if (S.state === 'result') { if (!S.passed) S.state = 'gameover'; else if (S.night >= LAST_NIGHT) S.state = 'clear'; else toMail1(); sfx.click(); }
  else if (S.state === 'evo') { toBriefing(); sfx.click(); }
  else if (S.state === 'gameover' || S.state === 'clear') { newRun(); toBriefing(); sfx.click(); }
}
function moveSel(dir) {
  const list = active();
  if (!list.length) return;
  let i = list.findIndex(c => c.id === S.selected);
  i = i < 0 ? 0 : (i + dir + list.length) % list.length;
  S.selected = list[i].id; sfx.click();
}
