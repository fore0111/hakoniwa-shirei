
// ---------- ルール定数 ----------
const TS = 3.2;                        // 実時間 1 秒あたりのゲーム内分
const NIGHT_LEN = 480;
const LAST_NIGHT = 7;
const TUNE = { qbase: 300, qmul: 2.08, vol0: 5, volk: 6, speed: 9, stay: 120, quick: 0.25, patrolR: 400, medic: 4, chain: 2.5, evoChain: 4, golden: 1.0, block: 1.0, voice: 0.12, arrest: 1.04, town: 2.5, fireEvo: 6, heli: 6 };
const UNAME = { amb: '救急', fire: '消防', police: '警察' };
const UCOL = { amb: '#f2efe4', fire: '#e2482e', police: '#4f86e0' };
const SCENE = { amb: 15, fire: 45, police: 20 };
const PRANK_DEAD = 60;
const FAILPEN = { severe: 60, mild: 20 };
const SLACK = { severe: 15, mild: 30 };
const QUICK_WIN = 5;
const NEED = { fire: 'fire', medical: 'amb', crash_injury: 'amb', crash_property: 'police', suspicious: 'police', fire_injury: 'amb' };
const WEIGHTS = [['medical', 34], ['suspicious', 24], ['fire', 15], ['crash_injury', 15], ['crash_property', 12]];
const REAL_TYPES = WEIGHTS.map(w => w[0]);
const QUOTAS = [300, 600, 1300, 3200, 9500, 17500, 23000];
const quotaFor = n => QUOTAS[Math.min(QUOTAS.length, n) - 1];

const TAGS = ['救命', '消火', '嘘発見器', '連続出動', '巡回'];
const TAGCOL = { '救命': '#ff7a6a', '消火': '#ffa040', '嘘発見器': '#c49aff', '連続出動': '#5cc8ff', '巡回': '#6fe0a0' };
const EVO = {
  '救命': { name: 'ドクターヘリ', desc: `1晩3回、選択中の救急通報を即解決。得点×${TUNE.heli} (5キー)` },
  '消火': { name: '消防航空隊', desc: `火災の得点が×${TUNE.fireEvo}` },
  '嘘発見器': { name: '通報者の逮捕', desc: `いたずらを切るとコンボ+3、さらに全体倍率×${TUNE.arrest}が積み重なる` },
  '連続出動': { name: '無限出動', desc: `連続出動中の車両は現場時間ゼロ。連続数の合計×${TUNE.evoChain}を全体倍率に加算` },
  '巡回': { name: '町ぐるみ', desc: `すべての軽症通報を自動解決。解決ごとに全体倍率+${TUNE.town}` },
};
const PERKS = [
  { id: 'amb_plus', tag: '救命', name: '救急車の増車', desc: '救急車が1台増える(出動の多い車庫へ)' },
  { id: 'medic', tag: '救命', name: '救命士の同乗', desc: `救急の重症は加算倍率+${TUNE.medic}` },
  { id: 'golden', tag: '救命', name: 'ゴールデンタイム', desc: `迅速な救急のたび、この夜の救急倍率+${TUNE.golden}` },
  { id: 'accord', tag: '救命', name: '受け入れ協定', desc: '搬送先が自動で最適に決まる。判断不要' },
  { id: 'fire_plus', tag: '消火', name: '消防車の増車', desc: '消防車が1台増える' },
  { id: 'ladder', tag: '消火', name: 'はしご車', desc: '火災の基礎点が+60' },
  { id: 'block', tag: '消火', name: '延焼阻止', desc: `迅速な消火のたび、この夜の全体倍率+${TUNE.block}` },
  { id: 'rescue', tag: '消火', name: '救助隊同乗', desc: '火災のけが人を消防車がそのまま搬送。救急は不要' },
  { id: 'voice', tag: '嘘発見器', name: '声紋鑑定', desc: `いたずらを切るたび、この夜の全体倍率+${TUNE.voice}` },
  { id: 'flame', tag: '嘘発見器', name: '炎上覚悟', desc: 'いたずらが5割増え、切った基礎点が20から80' },
  { id: 'trace', tag: '嘘発見器', name: '逆探知装置', desc: 'いたずらの半分に「発信地不審」と表示' },
  { id: 'direct', tag: '連続出動', name: '現場直行', desc: '帰還中の車両も、そのまま次の現場へ出動できる' },
  { id: 'chain', tag: '連続出動', name: '連続出動ボーナス', desc: `帰署せず連続で対応するたび、その車両の倍率+${TUNE.chain}。帰署でリセット` },
  { id: 'siren', tag: '連続出動', name: 'サイレン改造', desc: '全車両の移動が35%速くなる' },
  { id: 'patrol_plus', tag: '巡回', name: 'パトカーの増車', desc: 'パトカーが1台増える' },
  { id: 'patrol', tag: '巡回', name: '巡回パトロール', desc: '待機中のパトカーが巡回し、近くの軽症の不審者通報を自動解決' },
  { id: 'watch', tag: '巡回', name: '地域見守り', desc: '自動解決にもコンボと倍率が乗る' },
  { id: 'cam', tag: '巡回', name: '防犯カメラ', desc: '不審者通報が着信前に地図へ出て、自動出動が即時になる' },
];
const PERK_BY = {}; PERKS.forEach(p => { PERK_BY[p.id] = p; });

const DIST = [
  { id: 'center', name: '中心街', rate: 1, tags: [], garages: [{ name: '本署', amb: 2, fire: 1, police: 1 }], hosp: [{ name: '総合病院', depts: ['内科', '外科'], beds: 4 }], desc: '標準的な町。本署と総合病院がある' },
  { id: 'resid', name: '住宅団地', rate: 1, tags: ['救命'], mul: { medical: 2 }, elderly: true, garages: [{ name: '救急出張所', amb: 1 }], hosp: [{ name: '団地医院', depts: ['内科'], beds: 2 }], desc: '高齢の住民が多く、急病の通報が2倍' },
  { id: 'bar', name: '繁華街', rate: 1.1, tags: ['巡回', '嘘発見器'], mul: { suspicious: 2 }, prank: 1.5, drunk: true, garages: [{ name: '交番', police: 1 }], desc: '酔客の不審者といたずらが多い' },
  { id: 'port', name: '港湾地区', rate: 1, tags: ['消火'], mul: { fire: 2 }, garages: [{ name: '消防出張所', fire: 1 }], desc: '火災が2倍。ほとんどが重症' },
  { id: 'ind', name: '工業地帯', rate: 1, tags: ['消火', '連続出動'], mul: { fire: 1.5, crash_injury: 1.5 }, sevBias: 0.2, garages: [{ name: '消防出張所', fire: 1 }], desc: '重症の火災と事故が1.5倍' },
  { id: 'school', name: '学園地区', rate: 1.2, tags: ['嘘発見器'], absurd: 2, mildBias: 0.35, garages: [{ name: '交番', police: 1 }], desc: 'ふざけたいたずらと軽症が多い' },
  { id: 'med', name: '医療地区', rate: 0.5, tags: ['救命'], garages: [{ name: '救急出張所', amb: 1 }], hosp: [{ name: '救命救急', depts: ['内科', '外科', '熱傷'], beds: 8 }], desc: '通報は少ない。救命センターがある' },
  { id: 'road', name: '幹線道路沿い', rate: 1, tags: ['連続出動'], mul: { crash_injury: 3, crash_property: 3 }, garages: [{ name: '高速隊', police: 1 }], desc: '交通事故が3倍' },
];
const DIST_BY = {}; DIST.forEach(d => { DIST_BY[d.id] = d; });
const DCOL = { center: '#101c16', resid: '#14201a', bar: '#1a1626', port: '#0f1a24', ind: '#1a1c1a', school: '#1a2016', med: '#102020', road: '#1c1a14' };

const MAIL_TXT = [
  '昨夜の対応は見事だった。電話一本で町を動かす腕は本物だ。そこで担当を広げたい。次の地区を任せる。',
  '二晩続けて冷静だった。署内でも評判になっている。君の腕を見込んで、また担当範囲を広げることにした。',
  'もう新人扱いはできないな。昨夜の判断の速さには驚いた。腕を見込んで、担当を広げる。頼んだぞ。',
  '町の人たちが君の声に救われている。昨夜も見事だった。腕を見込んで、さらに担当を広げる。',
  'ここまで来るとは思わなかった。昨夜の指揮は完璧に近い。広がった町を、君ならさばけるはずだ。',
  '残りは最後の夜だ。昨夜も申し分なかった。腕を見込んで、最後の地区を任せる。',
];

// ---------- 乱数 ----------
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const chance = p => Math.random() < p;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- 世界 (3x3 の地区スロット / 全域の道路グラフ) ----------
const MAP = { x: 8, y: 28, w: 320, h: 234 };
const ROAD = 10, PX = 102, PY = 111, NI = 10, NJ = 7, NN = NI * NJ;
const vx = i => ROAD / 2 + i * PX, hy = j => ROAD / 2 + j * PY;
const nid = (i, j) => i * NJ + j;
const nodePt = id => ({ x: vx(Math.floor(id / NJ)), y: hy(id % NJ) });
let EDGE = new Set(), D = null, NX = null;
let WORLD = null;
const slotRng = (gx, gy) => { let s = 17 + gx * 131 + gy * 977; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }; };
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }

function blockRect(od, n) {
  const bi = (n - 1) % 3, bj = Math.floor((n - 1) / 3), I = 3 * od.gx + bi, J = 2 * od.gy + bj;
  return { x: vx(I) + ROAD / 2, y: hy(J) + ROAD / 2, w: PX - ROAD, h: PY - ROAD, I, J };
}
function locIn(od, n) {
  const r = blockRect(od, n), side = rnd(0, 3);
  const along = (a, len) => Math.round(a + 6 + Math.random() * (len - 12));
  if (side === 0) return { x: along(r.x, r.w), y: hy(r.J), h: true };
  if (side === 1) return { x: along(r.x, r.w), y: hy(r.J + 1), h: true };
  if (side === 2) return { x: vx(r.I), y: along(r.y, r.h), h: false };
  return { x: vx(r.I + 1), y: along(r.y, r.h), h: false };
}
function buildGraph() {
  EDGE = new Set();
  for (const od of S.owned) for (let n = 1; n <= 6; n++) {
    const r = blockRect(od, n);
    EDGE.add('h' + r.I + '_' + r.J); EDGE.add('h' + r.I + '_' + (r.J + 1));
    EDGE.add('v' + r.I + '_' + r.J); EDGE.add('v' + (r.I + 1) + '_' + r.J);
  }
  D = new Float32Array(NN * NN).fill(Infinity); NX = new Int16Array(NN * NN).fill(-1);
  for (let i = 0; i < NN; i++) { D[i * NN + i] = 0; NX[i * NN + i] = i; }
  for (const k of EDGE) {
    const m = /^([hv])(\d+)_(\d+)$/.exec(k), i = +m[2], j = +m[3];
    const a = nid(i, j), b = m[1] === 'h' ? nid(i + 1, j) : nid(i, j + 1), w = m[1] === 'h' ? PX : PY;
    D[a * NN + b] = D[b * NN + a] = w; NX[a * NN + b] = b; NX[b * NN + a] = a;
  }
  for (let k = 0; k < NN; k++) for (let i = 0; i < NN; i++) {
    const dik = D[i * NN + k]; if (dik === Infinity) continue;
    for (let j = 0; j < NN; j++) {
      const v = dik + D[k * NN + j];
      if (v < D[i * NN + j]) { D[i * NN + j] = v; NX[i * NN + j] = NX[i * NN + k]; }
    }
  }
}
// 路上の点が載っている辺 (交差点上なら存在する辺を選ぶ)
function segOf(p) {
  if (p.h) {
    const j = Math.round((p.y - ROAD / 2) / PY), f = Math.floor((p.x - ROAD / 2) / PX + 1e-6);
    for (const i of [f, f - 1, f + 1]) {
      if (i < 0 || i >= NI - 1 || !EDGE.has('h' + i + '_' + j)) continue;
      return { key: 'h' + i + '_' + j, ends: [[nid(i, j), Math.abs(p.x - vx(i))], [nid(i + 1, j), Math.abs(vx(i + 1) - p.x)]] };
    }
  } else {
    const i = Math.round((p.x - ROAD / 2) / PX), f = Math.floor((p.y - ROAD / 2) / PY + 1e-6);
    for (const j of [f, f - 1, f + 1]) {
      if (j < 0 || j >= NJ - 1 || !EDGE.has('v' + i + '_' + j)) continue;
      return { key: 'v' + i + '_' + j, ends: [[nid(i, j), Math.abs(p.y - hy(j))], [nid(i, j + 1), Math.abs(hy(j + 1) - p.y)]] };
    }
  }
  let best = 0, bd = Infinity;
  for (let k = 0; k < NN; k++) { const q = nodePt(k), d = Math.abs(q.x - p.x) + Math.abs(q.y - p.y); if (d < bd) { bd = d; best = k; } }
  return { key: 'n' + best, ends: [[best, bd]] };
}
function routeInfo(a, b) {
  const sa = segOf(a), sb = segOf(b);
  let best = sa.key === sb.key ? Math.abs(a.x - b.x) + Math.abs(a.y - b.y) : Infinity, bi = null;
  for (const ea of sa.ends) for (const eb of sb.ends) {
    const v = ea[1] + D[ea[0] * NN + eb[0]] + eb[1];
    if (v < best) { best = v; bi = [ea[0], eb[0]]; }
  }
  return { len: best, from: bi };
}
const rlen = (a, b) => routeInfo(a, b).len;
function route(a, b) {
  const r = routeInfo(a, b);
  if (!r.from) return [a, b];
  const mid = []; let u = r.from[0];
  const tgt = r.from[1];
  mid.push(nodePt(u));
  let guard = 0;
  while (u !== tgt && guard++ < 100) { u = NX[u * NN + tgt]; mid.push(nodePt(u)); }
  const pts = [a, ...mid, b];
  return pts.filter((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y) > 0.01);
}
const pathLen = pts => pts.reduce((s, p, i) => (i ? s + Math.abs(p.x - pts[i - 1].x) + Math.abs(p.y - pts[i - 1].y) : 0), 0);

function buildWorld() {
  buildGraph();
  S.garages = []; S.hosps = [];
  S.owned.forEach(od => {
    const d = DIST_BY[od.id];
    od.name = d.name;
    const gpt = { x: Math.round((vx(3 * od.gx + 1) + vx(3 * od.gx + 2)) / 2), y: hy(2 * od.gy + 1), h: true };
    const hpt = { x: Math.round((vx(3 * od.gx + 2) + vx(3 * od.gx + 3)) / 2), y: hy(2 * od.gy + 1), h: true };
    (d.garages || []).forEach(gr => S.garages.push({ id: 'g' + S.garages.length, did: od.id, name: gr.name, pt: gpt, cnt: { amb: gr.amb || 0, fire: gr.fire || 0, police: gr.police || 0 } }));
    (d.hosp || []).forEach(h => S.hosps.push({ id: 'h' + S.hosps.length, did: od.id, name: h.name, depts: h.depts, beds: h.beds, pt: hpt, occ: [], sim: [] }));
  });
  const gxs = S.owned.map(o => o.gx), gys = S.owned.map(o => o.gy);
  const cx0 = Math.min(...gxs), cx1 = Math.max(...gxs), cy0 = Math.min(...gys), cy1 = Math.max(...gys);
  const x0 = 3 * cx0 * PX, y0 = 2 * cy0 * PY, ww = 3 * (cx1 - cx0 + 1) * PX + ROAD, wh = 2 * (cy1 - cy0 + 1) * PY + ROAD;
  const s = Math.min(MAP.w / ww, MAP.h / wh);
  WORLD = { x0, y0, w: ww, h: wh, s, ox: MAP.x + (MAP.w - ww * s) / 2, oy: MAP.y + (MAP.h - wh * s) / 2, cv: null };
  renderWorld();
}
function renderWorld() {
  const [c, x] = mk(WORLD.w, WORLD.h);
  const r = (a, b, w, h, col) => { x.fillStyle = col; x.fillRect(Math.round(a - WORLD.x0), Math.round(b - WORLD.y0), Math.round(w), Math.round(h)); };
  for (const od of S.owned) {
    r(3 * od.gx * PX, 2 * od.gy * PY, 3 * PX + ROAD, 2 * PY + ROAD, C.road);
    const rng = slotRng(od.gx, od.gy);
    for (let n = 1; n <= 6; n++) {
      const b = blockRect(od, n);
      r(b.x, b.y, b.w, b.h, DCOL[od.id] || C.block);
      for (let yy = b.y + 16; yy < b.y + b.h - 8; yy += 11) for (let xx = b.x + 5; xx < b.x + b.w - 9; xx += 12) {
        if (rng() < 0.72) {
          const hx = xx + Math.floor(rng() * 3), lit = rng() < 0.25;
          r(hx, yy, 8, 6, C.house); r(hx, yy, 8, 1, '#3d5e48');
          if (lit) r(hx + 2, yy + 2, 2, 2, C.win);
        }
      }
    }
  }
  for (const k of EDGE) {
    const m = /^([hv])(\d+)_(\d+)$/.exec(k), i = +m[2], j = +m[3];
    if (m[1] === 'h') for (let q = 0; q < PX; q += 6) r(vx(i) + q, hy(j), 3, 1, C.roadLine);
    else for (let q = 0; q < PY; q += 6) r(vx(i), hy(j) + q, 1, 3, C.roadLine);
  }
  WORLD.cv = c;
}
const toScr = p => ({ x: Math.round(WORLD.ox + (p.x - WORLD.x0) * WORLD.s), y: Math.round(WORLD.oy + (p.y - WORLD.y0) * WORLD.s) });

// ---------- 音 ----------
let ac = null, muted = false;
function initAudio() {
  if (ac) return;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
}
function tone(freq, dur, type = 'square', vol = 0.04, when = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), gn = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  gn.gain.setValueAtTime(vol, t);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(gn).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function thud() {
  if (!ac || muted) return;
  const len = Math.floor(ac.sampleRate * 0.09);
  const buf = ac.createBuffer(1, len, ac.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain();
  src.buffer = buf; f.type = 'lowpass'; f.frequency.value = 600; gn.gain.value = 0.5;
  src.connect(f).connect(gn).connect(ac.destination); src.start();
}
// ペンタトニック (C D E G A)。コンボが5増えるごとに1オクターブ、3オクターブで頭打ち
const PENTA = [0, 2, 4, 7, 9];
function noteFreq(step) { return 261.63 * Math.pow(2, (Math.floor(step / 5) * 12 + PENTA[step % 5]) / 12); }
const sfx = {
  ring() { for (let i = 0; i < 2; i++) { tone(880, 0.06, 'square', 0.03, i * 0.16); tone(700, 0.06, 'square', 0.03, i * 0.16 + 0.07); } },
  stamp() { thud(); },
  chime(combo) {
    const t = performance.now();
    if (t - JC.lastChime < 80) return; JC.lastChime = t;
    JC.n.t1++; if (S) S.jn.t1++;
    const f = noteFreq(Math.min(14, Math.max(0, combo))) * (1 + (Math.random() - 0.5) * 0.012);
    tone(f, 0.11, 'triangle', 0.03); tone(f * 2, 0.07, 'square', 0.008, 0.02);
  },
  deflate() { tone(330, 0.09, 'square', 0.03); tone(247, 0.1, 'square', 0.03, 0.08); tone(165, 0.2, 'triangle', 0.035, 0.17); },
  arp() { [523, 659, 784].forEach((f, i) => tone(f, 0.09, 'square', 0.03, i * 0.065)); },
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.32 : 0.1, 'square', 0.035, i * 0.09)); tone(262, 0.4, 'triangle', 0.04, 0.27); },
  bad() { tone(140, 0.25, 'sawtooth', 0.04); },
  nope() { tone(220, 0.08, 'square', 0.03); tone(180, 0.1, 'square', 0.03, 0.09); },
  click() { tone(520, 0.03, 'square', 0.025); },
};
