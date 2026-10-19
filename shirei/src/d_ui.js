
// ---------- 描画ヘルパー ----------
let hits = [];
let hover = null;
const hit = (x, y, w, h, fn) => hits.push({ x, y, w, h, fn });
function txt(s, x, y, col, size = 16, align = 'left') {
  g.font = `${size}px ${FONT}`; g.fillStyle = col; g.textAlign = align; g.textBaseline = 'top';
  g.fillText(s, Math.round(x), Math.round(y));
}
function wrap(s, maxW, size = 16) {
  g.font = `${size}px ${FONT}`;
  const lines = []; let cur = '';
  for (const ch of s) {
    if (cur && g.measureText(cur + ch).width > maxW && !'、。!?」)〜'.includes(ch)) { lines.push(cur); cur = ch; }
    else cur += ch;
  }
  if (cur) lines.push(cur);
  return lines;
}
function rect(x, y, w, h, col) { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
function frame(x, y, w, h, fill, edge) { rect(x, y, w, h, edge); rect(x + 1, y + 1, w - 2, h - 2, fill); }
function clockStr(m) { const t = 22 * 60 + Math.floor(m); const hh = Math.floor(t / 60) % 24, mm = t % 60; return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); }
function halo(x, y, w, h, col, a) { g.globalAlpha = a; rect(x, y, w, h, col); g.globalAlpha = 1; }
const OUT4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
function otxt(s, x, y, col, size) { for (const o of OUT4) txt(s, x + o[0], y + o[1], '#06080c', size); txt(s, x, y, col, size); }
const shortDept = ds => ds.map(d => d[0]).join('');

function drawLED5(val, met) {
  const bx = 192, by = 1, bw = 73, bh = 20;
  rect(bx - 1, by - 1, bw + 2, bh + 2, '#3a3d46');
  rect(bx, by, bw, bh, '#050302');
  if (met) {
    rect(bx, by, bw, bh, '#0a2012');
    g.globalAlpha = 0.3; txt('達成', bx + bw / 2 + 1, by + 3, C.ledOnG, 16, 'center'); g.globalAlpha = 1;
    txt('達成', bx + bw / 2, by + 2, C.ledOnG, 16, 'center');
    return;
  }
  const s = String(Math.min(99999, val)).padStart(5, ' ').slice(-5);
  for (let i = 0; i < 5; i++) ledDigit(bx + 4 + i * 13, by + 2, s[i] === ' ' ? -1 : Number(s[i]), C.ledOn, C.ledOff);
}

// ---------- 画面部品 ----------
function drawDesk() {
  g.fillStyle = deskPat || C.desk; g.fillRect(0, 0, W, H);
  if (lightImg) g.drawImage(lightImg, 0, 0);
}
function drawHeader(now) {
  rect(0, 0, W, 22, C.bar);
  rect(0, 22, W, 1, '#3a2c1a');
  txt(`第${S.night}夜`, 8, 3, C.amber);
  txt(clockStr(S.clock || 0), 58, 3, C.text);
  const q = S.quota || 0, tgt = S.score || 0;
  const diff = tgt - S.disp;
  if (Math.abs(diff) < 1) S.disp = tgt; else S.disp += Math.sign(diff) * Math.max(1, Math.abs(diff) * 0.12);
  const shown = Math.round(S.disp);
  txt('ノルマまで', 108, 3, C.dim);
  drawLED5(Math.max(0, q - shown), shown >= q);
  txt('得点', 272, 3, C.dim);
  txt(`${shown}`, 304, 3, C.text);
  txt('失敗', 364, 3, C.dim);
  txt(`${S.fails || 0}`, 400, 3, (S.fails || 0) ? C.red : C.text);
  const prog = Math.min(1, (S.clock || 0) / NIGHT_LEN);
  rect(424, 8, 90, 6, '#20263a');
  rect(424, 8, Math.round(90 * prog), 6, C.amber);
  const ringing = S.state === 'night' && !S.paused && S.calls.some(c => c.status === 'waiting');
  drawPhone(524, 4, 1, ringing, now);
  txt(muted ? '音OFF' : '音ON', 632, 3, C.dim, 16, 'right');
}

function drawMap(now) {
  rect(4, 24, 328, 242, C.bezel);
  rect(4, 24, 328, 1, C.bezelHi); rect(4, 24, 1, 242, C.bezelHi);
  rect(4, 265, 328, 1, C.bezelLo); rect(331, 24, 1, 242, C.bezelLo);
  rect(6, 26, 324, 238, C.bezelLo);
  rect(MAP.x - 1, MAP.y - 1, MAP.w + 2, MAP.h + 2, '#000');
  rect(314, 263, 3, 2, Math.floor(now / 700) % 2 ? C.green : '#2c5a2a');
  rect(MAP.x, MAP.y, MAP.w, MAP.h, '#000');
  g.save();
  g.beginPath(); g.rect(MAP.x, MAP.y, MAP.w, MAP.h); g.clip();
  drawMapScene(now);
  g.restore();
  if (scanPat) { g.fillStyle = scanPat; g.fillRect(MAP.x, MAP.y, MAP.w, MAP.h); }
  if (crtImg) g.drawImage(crtImg, MAP.x, MAP.y);
  g.globalAlpha = 0.06;
  rect(MAP.x + 4, MAP.y + 4, 56, 2, '#ffffff'); rect(MAP.x + 4, MAP.y + 4, 2, 26, '#ffffff');
  g.globalAlpha = 1;
}
function mark(x, y, col, big) {
  halo(x - 7, y - 7, 15, 15, col, 0.2);
  rect(x - 1, y - 4, 3, 9, col); rect(x - 4, y - 1, 9, 3, col); rect(x - 2, y - 2, 5, 5, col);
  rect(x, y - 1, 1, 3, '#0e1410');
}
function drawMapScene(now) {
  if (!WORLD || !WORLD.cv) return;
  g.imageSmoothingEnabled = false;
  g.drawImage(WORLD.cv, 0, 0, WORLD.w, WORLD.h, WORLD.ox, WORLD.oy, WORLD.w * WORLD.s, WORLD.h * WORLD.s);
  // 地区名と丁目
  for (const od of S.owned) {
    const p = toScr({ x: 3 * od.gx * PX + ROAD, y: 2 * od.gy * PY + ROAD });
    if (WORLD.s >= 0.6) for (let n = 1; n <= 6; n++) { const b = toScr(blockRect(od, n)); txt(`${n}丁目`, b.x + 3, b.y + 1, '#4f6e58', 12); }
    otxt(od.name, p.x + 4, p.y + 2, '#b5d0bb', 12);
  }
  // 車庫と病院
  const blink = Math.floor(now / 400) % 2;
  for (const gr of S.garages) {
    const p = toScr(gr.pt);
    halo(p.x - 8, p.y - 8, 16, 16, C.amber, 0.14);
    rect(p.x - 5, p.y - 5, 10, 10, '#0e1410'); rect(p.x - 4, p.y - 4, 8, 8, C.amber); rect(p.x - 1, p.y - 1, 3, 3, '#0e1410');
    if (blink) rect(p.x, p.y - 8, 2, 2, C.red);
    if (S.units) {
      let k = 0;
      for (const u of S.units) if (u.gid === gr.id && u.state === 'idle') {
        if (!(S.perks.patrol && u.kind === 'police')) { rect(p.x - 8 + k * 4, p.y + 6, 3, 3, UCOL[u.kind]); k++; }
      }
    }
  }
  for (const h of S.hosps) {
    const p = toScr(h.pt);
    halo(p.x - 8, p.y - 8, 16, 16, '#ffffff', 0.1);
    rect(p.x - 5, p.y - 5, 10, 10, '#0e1410'); rect(p.x - 4, p.y - 4, 8, 8, '#e8e8f0');
    rect(p.x - 1, p.y - 3, 3, 7, C.red); rect(p.x - 3, p.y - 1, 7, 3, C.red);
  }
  if (S.state === 'title') return;
  // 選択中の搬送: 病院に番号
  const st = sel();
  if (isTask(st) && st.status === 'open') {
    hospOptions(st.pt).forEach((h, i) => { const p = toScr(h.pt); otxt(String(i + 1), p.x + 6, p.y - 16, '#ffffff', 12); });
  }
  // 防犯カメラの予告
  if (S.perks.cam && S.pending) for (const c of S.pending) {
    if (c.type === 'suspicious' && c.t - S.clock <= 10 && c.t > S.clock && !c.fake) {
      const p = toScr(c.pt); g.globalAlpha = 0.5; rect(p.x - 3, p.y - 3, 7, 7, '#7fb0ff'); g.globalAlpha = 1;
    }
  }
  if (!S.units) return;
  for (const u of S.units) {
    if (u.state !== 'going' && u.state !== 'carry') continue;
    g.fillStyle = UCOL[u.kind];
    let px = u.x, py = u.y;
    for (let i = u.pi; i < u.path.length; i++) {
      const p = u.path[i];
      const L = Math.abs(p.x - px) + Math.abs(p.y - py);
      const a = toScr({ x: px, y: py }), b = toScr(p), l = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      for (let s = 0; s < l; s += 4) { const k = s / (l || 1); g.fillRect(Math.round(a.x + (b.x - a.x) * k), Math.round(a.y + (b.y - a.y) * k), 1, 1); }
      px = p.x; py = p.y;
    }
  }
  for (const c of S.calls) {
    if (c.fake || (c.status !== 'waiting' && c.status !== 'dispatched' && c.status !== 'onscene')) continue;
    const p = toScr(c.pt);
    if (c.status === 'onscene') continue;
    const on = c.status === 'dispatched' || Math.floor(now / 300) % 2 === 0;
    const col = c.status === 'dispatched' ? C.amber : C.red;
    if (on) mark(p.x, p.y, col);
    if (c.id === S.selected) {
      g.fillStyle = C.text;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.fillRect(p.x + sx * 9 - (sx > 0 ? 2 : 0), p.y + sy * 9, 3, 1);
        g.fillRect(p.x + sx * 9, p.y + sy * 9 - (sy > 0 ? 2 : 0), 1, 3);
      }
    }
  }
  for (const t of S.tasks) {
    if (t.status !== 'open') continue;
    const p = toScr(t.pt);
    if (Math.floor(now / 300) % 2 === 0) { halo(p.x - 7, p.y - 7, 15, 15, '#5cc8ff', 0.25); rect(p.x - 4, p.y - 4, 9, 9, '#5cc8ff'); rect(p.x - 1, p.y - 3, 3, 7, '#0e1410'); rect(p.x - 3, p.y - 1, 7, 3, '#0e1410'); }
    if (t.id === S.selected) { g.fillStyle = C.text; g.fillRect(p.x - 8, p.y - 9, 17, 1); g.fillRect(p.x - 8, p.y + 9, 17, 1); }
  }
  for (const u of S.units) {
    let x, y;
    if (u.state === 'idle') {
      if (!(S.perks.patrol && u.kind === 'police')) continue;
      const p = toScr(u.home); x = p.x + Math.round(Math.sin(now / 900 + u.id.length * 2) * 9); y = p.y;
      halo(x - 5, y - 5, 10, 10, '#4f86e0', 0.2 + 0.1 * Math.sin(now / 300));
      rect(x - 2, y - 2, 5, 5, '#4f86e0');
      continue;
    }
    const p = toScr(u); x = p.x; y = p.y;
    halo(x - 6, y - 6, 12, 12, UCOL[u.kind], 0.16);
    rect(x - 4, y - 4, 8, 8, '#0b0e15');
    rect(x - 3, y - 3, 6, 6, UCOL[u.kind]);
    if (u.kind === 'amb') { rect(x - 1, y - 2, 2, 4, C.red); rect(x - 2, y - 1, 4, 2, C.red); }
    if ((u.state === 'scene' || u.state === 'wait') && Math.floor(now / 250) % 2) rect(x - 1, y - 7, 2, 2, u.kind === 'police' ? '#4f86e0' : C.red);
    if (u.state === 'returning') { g.globalAlpha = 0.5; rect(x - 3, y - 3, 6, 6, '#0b0e15'); g.globalAlpha = 1; }
    if (u.state === 'carry') rect(x - 1, y - 7, 3, 2, '#5cc8ff');
  }
}

// 弾むポップ文字と火花・紙吹雪
const OUT12 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [-2, 0], [2, 0], [0, -2], [0, 2]];
function drawToasts() {
  const t0 = performance.now();
  if (S.toasts) {
    S.toasts = S.toasts.filter(t => t0 - t.at < 1600);
    for (const t of S.toasts) {
      const k = (t0 - t.at) / 1600, size = t.size || 20;
      const sc = Math.max(0.01, k < 0.1 ? (k / 0.1) * 1.3 : k < 0.2 ? 1.3 - 0.3 * ((k - 0.1) / 0.1) : 1);
      const rise = k < 0.2 ? 0 : (k - 0.2) / 0.8 * 24;
      g.font = `${size}px ${FONT}`;
      const w = g.measureText(t.text).width;
      const x = Math.round(Math.max(MAP.x + 4 + w / 2, Math.min(W - 6 - w / 2, t.x)));
      const y = Math.round(t.y - 18 - rise);
      g.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3;
      g.save(); g.translate(x, y); g.scale(sc, sc);
      for (const o of OUT12) txt(t.text, o[0], o[1] - size / 2, '#0b0e15', size, 'center');
      txt(t.text, 0, -size / 2, t.col, size, 'center');
      g.restore();
      g.globalAlpha = 1;
    }
  }
  FX.parts = FX.parts.filter(p => t0 - p.at < p.life);
  for (const p of FX.parts) {
    const t = (t0 - p.at) / 1000, k = (t0 - p.at) / p.life;
    const grav = p.kind === 'ink' ? 140 : p.kind === 'conf' ? 70 : 0;
    const x = Math.round(p.x + p.vx * t), y = Math.round(p.y + p.vy * t + grav * t * t);
    g.globalAlpha = Math.max(0, 1 - k * k);
    if (p.kind === 'spark') { rect(x - 1, y, 3, 1, p.col); rect(x, y - 1, 1, 3, p.col); }
    else if (p.kind === 'conf') rect(x, y, 3, 3, p.col);
    else rect(x, y, 2, 2, p.col);
    g.globalAlpha = 1;
  }
}

// ---------- 操作盤 ----------
function remLen(u) {
  let L = 0, px = u.x, py = u.y;
  for (let i = u.pi; i < u.path.length; i++) { L += Math.abs(u.path[i].x - px) + Math.abs(u.path[i].y - py); px = u.path[i].x; py = u.path[i].y; }
  return L;
}
function drawCombo(now) {
  const x = 8, y = 266, w = 320, h = 26;
  frame(x, y, w, h, '#131826', '#2a3142');
  const gm = globalMult();
  const ca = now - S.comboAt, cr = now - S.crackAt;
  const punch = !REDUCE && ca >= 0 && ca < 260 ? 1 + 0.3 * (1 - ca / 260) : 1;
  const cracked = cr >= 0 && cr < 600;
  const sx = cracked && !REDUCE ? Math.round(Math.sin(cr / 20) * (2 * (1 - cr / 600))) : 0;
  txt('コンボ', x + 8 + sx, y + 6, cracked ? C.red : C.dim, 12);
  g.save();
  g.translate(x + 80 + sx, y + 13); g.scale(punch, punch);
  txt(String(S.combo), 0, -10, cracked ? C.red : S.combo >= 10 ? '#ffd34a' : C.text, 20, 'left');
  g.restore();
  const mcol = gm >= 10 ? '#ff8a4a' : gm >= 3 ? '#ffd34a' : C.green;
  g.save();
  g.translate(x + 150 + sx, y + 13); g.scale(punch, punch);
  txt(`×${gm.toFixed(1)}`, 0, -10, cracked ? C.red : mcol, 20, 'left');
  g.restore();
  if (cracked) { rect(x + 70, y + 4, 1, 8, C.red); rect(x + 71, y + 11, 1, 6, C.red); rect(x + 69, y + 16, 1, 6, C.red); }
  let ex = '';
  if (S.nm.global > 0) ex += `夜+${S.nm.global.toFixed(1)} `;
  if (S.nm.prod > 1) ex += `夜×${S.nm.prod.toFixed(1)} `;
  if (S.nm.amb > 0) ex += `救+${S.nm.amb.toFixed(1)}`;
  if (ex) txt(ex, x + w - 6, y + 7, '#9ab0d0', 12, 'right');
}
function drawRoster() {
  const SJ = { idle: '待機', going: '出動', scene: '現場', wait: '搬送待', carry: '搬送', returning: '帰還' };
  const SC = { idle: C.green, going: C.amber, scene: C.red, wait: '#5cc8ff', carry: '#5cc8ff', returning: C.dim };
  const sp = spd();
  S.units.slice(0, 16).forEach((u, i) => {
    const x = 8 + (i % 4) * 80, y = 295 + Math.floor(i / 4) * 16;
    frame(x, y, 78, 15, '#151a26', '#2a3142');
    rect(x + 3, y + 5, 5, 5, UCOL[u.kind]);
    txt(u.label, x + 11, y + 1, C.text, 12);
    let st = SJ[u.state];
    if (u.state === 'going' || u.state === 'carry' || u.state === 'returning') st += Math.ceil(remLen(u) / sp);
    else if (u.state === 'scene') st += Math.ceil(u.sceneLeft);
    txt(st, x + 75, y + 1, SC[u.state], 12, 'right');
  });
}
const QX = 336, QY = 28, QW = 296;
function drawQueue(now) {
  frame(QX, QY, QW, 92, '#0f131c', '#2a3142');
  const list = active();
  const rows = list.slice(0, 5);
  if (!rows.length) txt('着信なし', QX + QW / 2, QY + 37, C.dim, 16, 'center');
  rows.forEach((c, i) => {
    const y = QY + 1 + i * 18;
    const selected = c.id === S.selected;
    if (selected) rect(QX + 1, y, QW - 2, 18, '#2a3346');
    if (i === 4 && list.length > 5) { txt(`ほか ${list.length - 4} 件が待っている`, QX + 8, y + 1, C.amber); return; }
    const bw = 90;
    if (c.isTask) {
      rect(QX + 4, y + 3, 28, 12, '#5cc8ff'); txt('搬送', QX + 18, y + 3, '#06202c', 12, 'center');
      txt(`${c.unitId ? (S.units.find(u => u.id === c.unitId) || {}).label : ''}  ${c.dept}`, QX + 38, y + 1, selected ? C.text : '#b7b09c');
      const left = Math.max(0, 1 - (S.clock - c.t) / 45);
      rect(QX + QW - bw - 8, y + 7, bw, 5, '#20263a');
      rect(QX + QW - bw - 8, y + 7, Math.round(bw * left), 5, left > 0.67 ? '#5cc8ff' : left > 0.33 ? C.amber : C.red);
    } else {
      if (c.status === 'waiting') { if (Math.floor(now / 300) % 2 === 0) rect(QX + 6, y + 6, 6, 6, C.red); }
      else { const u = S.units.find(k => k.id === c.unit); rect(QX + 6, y + 6, 6, 6, u ? UCOL[u.kind] : C.amber); }
      txt(c.addr, QX + 18, y + 1, selected ? C.text : '#b7b09c');
      if (showSev() && c.sev === 'severe') { rect(QX + 182, y + 4, 3, 7, C.red); rect(QX + 182, y + 13, 3, 2, C.red); }
      const left = Math.max(0, 1 - (S.clock - c.t) / c.deadline);
      rect(QX + QW - bw - 8, y + 7, bw, 5, '#20263a');
      rect(QX + QW - bw - 8, y + 7, Math.round(bw * left), 5, left > 0.5 ? C.green : left > 0.25 ? C.amber : C.red);
    }
    hit(QX + 1, y, QW - 2, 18, () => { S.selected = c.id; sfx.click(); });
  });
}

const MX = 336, MY = 124, MW = 296, MH = 136;
function drawMemo(now) {
  rect(MX + 3, MY + 3, MW, MH, '#05070b');
  rect(MX, MY, MW, MH, C.paper);
  rect(MX + MW / 2 - 22, MY - 4, 44, 9, 'rgba(224,160,64,0.55)');
  const c = sel();
  if (!c) { txt('着信待ち', MX + MW / 2, MY + MH / 2 - 8, C.inkDim, 16, 'center'); return; }
  if (c.isTask) { drawTaskMemo(c, now); return; }
  for (const yy of [MY + 82, MY + 100, MY + 118]) rect(MX + 56, yy, MW - 62, 1, C.paperLine);
  txt(`通報 No.${String(c.id).padStart(4, '0')}`, MX + 10, MY + 6, C.inkDim);
  txt(clockStr(c.t), MX + MW - 10, MY + 6, C.inkDim, 16, 'right');
  if (showSev()) {
    g.font = `16px ${FONT}`;
    const cw = Math.ceil(g.measureText(clockStr(c.t)).width), bx = MX + MW - 10 - cw - 10 - 36, sv = c.sev === 'severe';
    rect(bx, MY + 5, 36, 18, sv ? C.red : '#8a826e');
    txt(sv ? '重症' : '軽症', bx + 18, MY + 6, '#fff6e8', 16, 'center');
  }
  txt('住所', MX + 10, MY + 26, C.inkDim);
  txt(c.addr, MX + 48, MY + 26, C.ink);
  txt(c.number, MX + MW - 6, MY + 29, c.number === '非通知' ? C.inkDim : C.ink, 12, 'right');
  drawPortrait(c, MX + 8, MY + 46, now);
  txt(c.caller + 'より', MX + 56, MY + 44, C.inkDim);
  const lines = wrap('「' + c.text + '」', MW - 66);
  lines.slice(0, 3).forEach((ln, i) => txt(ln, MX + 56, MY + 64 + i * 18, C.ink));
  if (c.traced && c.status === 'waiting') txt('逆探知: 発信地不審', MX + 10, MY + MH - 20, C.red);
  if (c.result) txt(c.result.text, MX + 10, MY + MH - 20, c.result.col === C.green ? '#3f7a36' : c.result.col);
  if (c.stamp) drawStamp(c.stamp, MX + MW - 78, MY + 92);
  if (S.heliLeft > 0 && c.status === 'waiting') {
    const bx = MX + MW - 106, by = MY + MH - 21;
    frame(bx, by, 96, 19, '#d7c9a0', '#8a7a52');
    txt(`ヘリ ${S.heliLeft}/3 (5)`, bx + 48, by + 1, C.ink, 16, 'center');
    hit(bx, by, 96, 19, heli);
  }
}
function drawTaskMemo(t, now) {
  const u = S.units.find(x => x.id === t.unitId);
  txt(`搬送 ${u ? u.label : ''}`, MX + 10, MY + 6, C.inkDim);
  txt(clockStr(t.t), MX + MW - 10, MY + 6, C.inkDim, 16, 'right');
  txt(`患者 ${t.caller}  ${t.sev === 'severe' ? '重症' : '軽症'}`, MX + 10, MY + 24, C.ink);
  txt(`必要: ${t.dept}`, MX + MW - 10, MY + 24, C.red, 16, 'right');
  const age = S.clock - t.t;
  const note = age <= 15 ? `満点まであと${Math.ceil(15 - age)}分` : age < 45 ? `容体悪化中 ×${(1 - 0.5 * (age - 15) / 30).toFixed(2)}` : '限界。自動で決まる';
  txt(note, MX + 10, MY + 43, age <= 15 ? '#3f7a36' : C.red, 12);
  const sp = spd();
  hospOptions(t.pt).forEach((h, i) => {
    const y = MY + 58 + i * 19;
    const ok = accepts(h, t.dept) && freeBeds(h) > 0;
    rect(MX + 4, y, MW - 8, 18, i % 2 ? '#efe6cc' : '#e9dfc2');
    txt(String(i + 1), MX + 8, y + 1, C.red);
    txt(h.name, MX + 22, y + 1, ok ? C.ink : '#8a826e');
    h.depts.forEach((d, k) => txt(d[0], MX + 126 + k * 12, y + 4, d === t.dept ? C.red : C.inkDim, 12));
    txt(`空${Math.max(0, freeBeds(h))}/${h.beds}`, MX + 170, y + 1, freeBeds(h) > 0 ? '#3f7a36' : C.red);
    txt(`${Math.ceil(rlen(t.pt, h.pt) / sp)}分`, MX + MW - 8, y + 1, C.ink, 16, 'right');
    hit(MX + 4, y, MW - 8, 18, () => { S.selected = t.id; chooseHospital(i); S.pressed = { k: 'h' + i, at: performance.now() }; });
  });
}

function drawButtons(now) {
  const c = sel();
  const can = actionable(c);
  const bw = (QW - 18) / 4;
  const task = isTask(c);
  const opts = task && c.status === 'open' ? hospOptions(c.pt) : [];
  ['amb', 'fire', 'police', 'cut'].forEach((k0, i) => {
    const k = task ? 'h' + i : k0;
    const x = Math.round(QX + i * (bw + 6)), y = 262, w = Math.round(bw), h = 26;
    let label, ok, chip;
    if (task) {
      const hh = opts[i];
      ok = !!hh; label = hh ? `${i + 1} ${hh.name}` : '';
      chip = hh && accepts(hh, c.dept) && freeBeds(hh) > 0 ? C.green : C.red;
    } else if (k === 'cut') { label = 'いたずら'; ok = can; chip = C.red; }
    else {
      const tot = S.units.filter(u => u.kind === k).length;
      const av = available(k).length;
      label = `${UNAME[k]} ${av}/${tot}`; ok = can && av > 0; chip = UCOL[k];
    }
    const age = S.pressed && S.pressed.k === k ? now - S.pressed.at : 999;
    let fx = x, fy = y, fw = w, fh = h;
    if (age < 70) { fx = x - 1; fw = w + 2; fy = y + 3; fh = h - 2; }
    else if (age < 150) { fx = x + 1; fw = w - 2; fy = y - 1; fh = h + 1; }
    if (ok) {
      rect(x, y + 2, w, h, C.btnLo);
      rect(fx, fy, fw, fh, C.btn);
      rect(fx, fy, fw, 1, C.btnHi);
      rect(fx + 3, fy + 4, 3, fh - 8, chip);
    } else rect(x, y + 2, w, h, C.btnOff);
    if (task) {
      if (opts[i]) { txt(String(i + 1), fx + 8, (ok ? fy : y + 2) + 7, ok ? '#ffffff' : '#555c6c', 12); txt(opts[i].name, fx + 18, (ok ? fy : y + 2) + 7, ok ? C.text : '#555c6c', 12); }
    } else txt(label, fx + fw / 2 + 2, ok ? fy + 5 : y + 7, ok ? C.text : '#555c6c', 16, 'center');
    if (ok || !task) hit(x, y, w, h + 2, () => press(k));
  });
}
function press(k) {
  S.pressed = { k, at: performance.now() };
  if (k === 'cut') cutCall();
  else if (k[0] === 'h') chooseHospital(Number(k[1]));
  else dispatch(k);
}
function pressNum(n) {
  if (isTask(sel())) chooseHospital(n - 1);
  else if (n === 1) press('amb'); else if (n === 2) press('fire'); else if (n === 3) press('police'); else if (n === 4) press('cut');
  else if (n === 5) heli();
}
function drawManual() {
  frame(QX, 291, QW, 68, '#1a2420', '#2b3a30');
  rules().forEach((r, i) => {
    txt(r.text, QX + 4, 294 + i * 16, r.since === S.night && S.night > 1 ? C.amber : '#a9b7a2', 14);
  });
}
