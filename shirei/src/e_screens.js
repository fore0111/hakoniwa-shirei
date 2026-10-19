
FACE['消防隊'] = { skin: '#dba97f', hair: '#2a1c14', hs: 'short', cap: '#c8382a', cloth: '#c8382a', bg: '#3a2a28' };

function drawTitle(now) {
  shade();
  txt('夜間指令センター', W / 2, 56, C.amber, 32, 'center');
  txt('SHIREI  22:00 - 06:00', W / 2, 98, C.dim, 16, 'center');
  const lines = [
    '夜の町の通報を、ひとりで受ける。',
    '救急・消防・警察を出し、病院へ搬送し、いたずらは切る。',
    '朝ごとに担当地区が広がり、支給品が組み合わさる。',
    '7晩のノルマを越えれば勤務明け。',
  ];
  lines.forEach((l, i) => txt(l, W / 2, 138 + i * 24, C.text, 16, 'center'));
  prompt(260, 'クリック / Enter で勤務開始');
  drawPhone(W / 2 - 40, 292, 4, true, now);
}
function drawBriefing() {
  shade();
  panel(30, 10, 580, 340);
  txt(`第${S.night}夜`, 50, 18, C.amber, 24);
  txt(`ノルマ ${S.quota} 点  ・  通報 ${S.plan ? S.plan.length : 0}件`, 590, 22, C.text, 16, 'right');
  // 担当地区
  txt('担当地区', 50, 56, C.dim, 12);
  S.owned.forEach((o, i) => txt(DIST_BY[o.id].name, 50, 72 + i * 18, C.text));
  // 車庫と病院
  txt('車庫', 190, 56, C.dim, 12);
  const cnt = unitCounts();
  let y = 72;
  for (const gr of S.garages) {
    const us = S.units.filter(u => u.gid === gr.id), c = { amb: 0, fire: 0, police: 0 };
    us.forEach(u => c[u.kind]++);
    const s = ['amb', 'fire', 'police'].filter(k => c[k]).map(k => UNAME[k] + c[k]).join(' ');
    txt(`${gr.name}  ${s}`, 190, y, C.text, 12); y += 14;
    if (y > 170) break;
  }
  txt(`計 救急${cnt.amb} 消防${cnt.fire} 警察${cnt.police}`, 190, y + 2, C.dim, 12);
  y += 24;
  txt('病院', 190, y, C.dim, 12); y += 14;
  for (const h of S.hosps) { txt(`${h.name}  ${h.depts.map(d => d[0]).join('')}  ${h.beds}床`, 190, y, C.text, 12); y += 14; }
  // タグと進化
  txt('支給品のタグ', 400, 56, C.dim, 12);
  TAGS.forEach((t, i) => {
    const k = tagCount(t), yy = 72 + i * 36;
    txt(t, 400, yy, TAGCOL[t], 16);
    for (let q = 0; q < 3; q++) { rect(470 + q * 14, yy + 4, 11, 9, q < k ? TAGCOL[t] : '#262c3a'); }
    txt(`${Math.min(3, k)}/3`, 520, yy + 2, C.dim, 12);
    if (k >= 3) txt('進化: ' + EVO[t].name, 400, yy + 18, '#ffd34a', 12);
  });
  txt('手順書', 50, 238, C.dim, 12);
  rules().forEach((r, i) => {
    const isNew = r.since === S.night && S.night > 1;
    txt(r.text, 50, 254 + i * 16, isNew ? C.amber : C.text, 14);
    if (isNew) txt('NEW', 590, 254 + i * 16, C.amber, 12, 'right');
  });
  prompt(326, 'クリック / Enter で勤務開始');
}
function drawResult() {
  shade();
  panel(150, 30, 340, 300);
  txt('06:00 勤務終了', W / 2, 42, C.text, 16, 'center');
  txt(`${S.score}`, W / 2, 68, S.passed ? C.green : C.red, 32, 'center');
  txt(`ノルマ ${S.quota}`, W / 2, 106, C.dim, 16, 'center');
  const rows = [['対応', S.saved], ['間に合わず・誤って切る', S.fails], ['いたずらを見抜く', S.caught], ['いたずらに出動', S.wasted], ['最大コンボ', S.maxCombo], ['最高倍率', '×' + S.peak.toFixed(1)]];
  rows.forEach(([k, v], i) => { txt(k, 180, 136 + i * 20, C.dim); txt(String(v), 460, 136 + i * 20, C.text, 16, 'right'); });
  txt(S.passed ? 'ノルマ達成' : 'ノルマ未達', W / 2, 266, S.passed ? C.green : C.red, 16, 'center');
  prompt(294);
}

// ---------- メール (スマホ風) ----------
function phoneFrame(now, subject, time, body, nth) {
  shade();
  rect(6, 2, 628, 356, '#05070b'); rect(8, 4, 624, 352, '#2a2f3a'); rect(10, 6, 620, 348, '#14171f');
  rect(14, 10, 612, 340, '#e6e9ee');
  rect(14, 10, 612, 14, '#c9ced8');
  txt('06:12', 20, 9, '#3a4050', 12);
  for (let i = 0; i < 4; i++) rect(560 + i * 4, 20 - i * 2, 3, 2 + i * 2, '#3a4050');
  frame(590, 12, 28, 10, '#e6e9ee', '#3a4050'); rect(592, 14, 18, 6, '#4aa060'); rect(618, 15, 2, 4, '#3a4050');
  rect(14, 24, 612, 22, '#2f5a8a');
  frame(20, 29, 16, 12, '#ffffff', '#ffffff'); rect(21, 30, 14, 1, '#2f5a8a'); rect(22, 31, 4, 1, '#2f5a8a'); rect(30, 31, 4, 1, '#2f5a8a'); rect(25, 33, 6, 1, '#2f5a8a');
  txt('メール  受信箱', 44, 26, '#ffffff', 16);
  rect(580, 31, 8, 8, '#e0603a'); txt(String(nth), 584, 29, '#ffffff', 12, 'center');
  rect(22, 52, 24, 24, '#8a5a3a'); txt('上', 34, 55, '#ffffff', 16, 'center');
  txt('上司', 54, 50, '#1b2230', 16);
  txt('件名: ' + subject, 54, 68, '#1b3a6a', 16);
  txt(time, 616, 52, '#667080', 12, 'right');
  wrap(body, 590, 16).slice(0, 3).forEach((l, i) => txt(l, 22, 94 + i * 18, '#2a2f3a'));
}
function drawTagChip(t, x, y) {
  g.font = `12px ${FONT}`;
  const w = Math.ceil(g.measureText(t).width) + 8;
  rect(x, y, w, 14, '#2a3040'); rect(x, y, 3, 14, TAGCOL[t]);
  txt(t, x + 6, y + 1, '#ffffff', 12);
  return w + 4;
}
function drawDistCard(d, i, x, y, w, h, hov, tt) {
  const py = y - (hov ? 4 : 0);
  rect(x + 3, py + 3, w, h, 'rgba(0,0,0,0.25)');
  frame(x, py, w, h, '#f7f4ea', hov ? '#e0a040' : '#9aa0ae');
  txt(d.name, x + 8, py + 6, '#1b2c4a', 20);
  let cx = x + 8;
  const tags = d.tags.length ? d.tags : [];
  for (const t of tags) cx += drawTagChip(t, cx, py + 34);
  if (!tags.length) txt('標準', x + 8, py + 34, '#667080', 12);
  if (tt && d.tags.includes(tt)) { rect(x + w - 62, py + 34, 56, 14, '#e0a040'); txt('方針に合う', x + w - 34, py + 35, '#2b1c00', 12, 'center'); }
  wrap(d.desc, w - 16, 12).slice(0, 3).forEach((l, k) => txt(l, x + 8, py + 54 + k * 14, '#3a4150', 12));
  let yy = py + 98;
  txt('車庫', x + 8, yy, '#667080', 12); yy += 14;
  for (const gr of d.garages) { txt(`${gr.name} ${['amb', 'fire', 'police'].filter(k => gr[k]).map(k => UNAME[k] + gr[k]).join(' ')}`, x + 8, yy, '#1b2230', 12); yy += 14; }
  if (d.hosp) { txt('病院', x + 8, yy, '#667080', 12); yy += 14; for (const hh of d.hosp) { txt(`${hh.name} ${hh.depts.map(q => q[0]).join('')} ${hh.beds}床`, x + 8, yy, '#1b2230', 12); yy += 14; } }
  txt(String(i + 1), x + w - 10, py + h - 22, C.red, 16, 'right');
}
function drawMail1(now) {
  phoneFrame(now, '担当範囲の拡大について', '06:12', MAIL_TXT[Math.min(MAIL_TXT.length - 1, S.night - 1)], 2);
  const w = 186, y = 154, h = 190;
  S.dChoices.forEach((id, i) => {
    const x = 29 + i * (w + 12);
    const hov = hover && hover.x >= x && hover.x < x + w && hover.y >= y && hover.y < y + h;
    drawDistCard(DIST_BY[id], i, x, y, w, h, hov, S.mailTT);
    hit(x, y - 4, w, h + 4, () => chooseDistrict(id));
  });
}
function drawPerkTag(p, i, x, y, w, h, hov, now, tt) {
  const cx = x + w / 2, py = y - (hov ? 5 : 0);
  const ang = Math.sin(now / 900 + i * 1.9) * (hov ? 0.006 : 0.02);
  g.save();
  g.translate(cx, 138); g.rotate(REDUCE ? 0 : ang); g.translate(-cx, -138);
  rect(cx, 138, 1, py - 138 + 10, '#6a6048');
  if (hov) { halo(x - 8, py - 8, w + 16, h + 16, C.glow, 0.18); }
  rect(x + 4, py + 4, w, h, 'rgba(0,0,0,0.35)');
  rect(x + 6, py, w - 12, 2, C.paper); rect(x + 3, py + 2, w - 6, 2, C.paper); rect(x, py + 4, w, h - 4, C.paper);
  rect(x + 4, py + 8, w - 8, 1, '#b9a878');
  rect(cx - 4, py + 7, 9, 9, '#8a7a52'); rect(cx - 2, py + 9, 5, 5, '#2a2218');
  wrap(p.name, w - 20).slice(0, 2).forEach((l, k) => txt(l, x + 10, py + 20 + k * 18, C.ink));
  drawTagChip(p.tag, x + 10, py + 58);
  wrap(p.desc, w - 18, 12).slice(0, 4).forEach((l, k) => txt(l, x + 10, py + 78 + k * 14, '#5b5240', 12));
  const k = tagCount(p.tag);
  if (k + 1 === 3) {
    txt('進化: ' + EVO[p.tag].name, x + 10, py + 136, '#b02a1a', 12);
    wrap(EVO[p.tag].desc, w - 18, 12).slice(0, 2).forEach((l, q) => txt(l, x + 10, py + 150 + q * 13, '#7a2a1a', 12));
  } else txt(`${p.tag} ${k}/3  進化まで あと${3 - k}`, x + 10, py + 138, C.inkDim, 12);
  if (tt && p.tag === tt) { rect(x + w - 52, py + 22, 44, 14, '#e0a040'); txt('方針', x + w - 30, py + 23, '#2b1c00', 12, 'center'); }
  txt(String(i + 1), x + w - 12, py + h - 22, C.red, 16, 'right');
  g.restore();
}
function drawMail2(now) {
  phoneFrame(now, '支給品の申請', '06:20', '担当が広がるなら備えも要るだろう。倉庫の支給品から、使えそうなものを1つ選んでくれ。', 1);
  rect(22, 138, 596, 2, '#8a7a52');
  const w = 186, y = 154, h = 190;
  S.pChoices.forEach((id, i) => {
    const x = 29 + i * (w + 12);
    const hov = hover && hover.x >= x && hover.x < x + w && hover.y >= y - 6 && hover.y < y + h;
    drawPerkTag(PERK_BY[id], i, x, y, w, h, hov, now, S.mailTT);
    hit(x, y - 6, w, h + 6, () => choosePerk(id));
  });
}
function drawEvo(now) {
  shade();
  const tag = S.evoNew, col = TAGCOL[tag], age = now - (S.evoAt || now);
  panel(80, 40, 480, 280);
  const k = age < 220 ? 3 - 2 * (age / 220) : 1;
  g.save(); g.translate(W / 2, 100); g.rotate(-0.08); g.scale(k, k);
  g.globalAlpha = 0.95; g.fillStyle = col;
  g.fillRect(-90, -30, 180, 4); g.fillRect(-90, 26, 180, 4); g.fillRect(-90, -30, 4, 60); g.fillRect(86, -30, 4, 60);
  txt('進化', 0, -22, col, 40, 'center');
  g.restore();
  txt(`${tag} のタグが3つそろった`, W / 2, 150, C.text, 16, 'center');
  txt(EVO[tag].name, W / 2, 178, '#ffd34a', 24, 'center');
  wrap(EVO[tag].desc, 400).forEach((l, i) => txt(l, W / 2, 218 + i * 20, C.text, 16, 'center'));
  prompt(286);
}
function drawEnd(clear) {
  shade();
  panel(130, 20, 380, 320);
  txt(clear ? '7晩を守り切った' : `第${S.night}夜で配置換え`, W / 2, 32, clear ? C.green : C.red, 24, 'center');
  txt(`累計 ${S.total} 点`, W / 2, 66, C.text, 16, 'center');
  S.history.forEach((h, i) => {
    const y = 96 + i * 20;
    txt(`第${h.night}夜`, 160, y, C.dim);
    txt(`最高 ×${h.peak.toFixed(1)}`, 250, y, '#ffd34a', 12);
    txt(`${h.score} / ${h.quota}`, 480, y, h.score >= h.quota ? C.text : C.red, 16, 'right');
  });
  prompt(300, 'クリック / Enter で最初から');
}
function drawPause() {
  shade();
  txt('一時停止中', W / 2, 150, C.amber, 24, 'center');
  txt('Space か クリックで再開', W / 2, 186, C.text, 16, 'center');
  hit(0, 0, W, H, () => { S.paused = false; });
}

// ---------- ループ ----------
function draw(now) {
  hits = [];
  const t0 = performance.now();
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  let ox = 0, oy = 0;
  if (!REDUCE && FX.shakeDur) {
    const age = t0 - FX.shakeAt;
    if (age >= 0 && age < FX.shakeDur) {
      const a = FX.shakeMag * (1 - age / FX.shakeDur);
      ox = Math.round((Math.random() * 2 - 1) * a); oy = Math.round((Math.random() * 2 - 1) * a);
    }
  }
  g.save();
  g.translate(ox, oy);
  drawDesk();
  drawHeader(now);
  drawMap(now);
  drawCombo(now);
  drawRoster();
  drawQueue(now);
  drawMemo(now);
  drawButtons(now);
  drawManual();
  if (S.state === 'title') drawTitle(now);
  else if (S.state === 'briefing') drawBriefing();
  else if (S.state === 'result') drawResult();
  else if (S.state === 'mail1') drawMail1(now);
  else if (S.state === 'mail2') drawMail2(now);
  else if (S.state === 'evo') drawEvo(now);
  else if (S.state === 'gameover') drawEnd(false);
  else if (S.state === 'clear') drawEnd(true);
  else if (S.paused) drawPause();
  drawToasts();
  drawLiveBadge();
  g.restore();
  if (lightImg) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5; g.drawImage(lightImg, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  if (vigImg) g.drawImage(vigImg, 0, 0);
  if (!REDUCE) {
    if (!FX.flickNext) FX.flickNext = t0 + 5000 + Math.random() * 6000;
    if (t0 >= FX.flickNext) { FX.flickAt = t0; FX.flickDur = 110 + Math.random() * 90; FX.flickNext = t0 + 8000 + Math.random() * 12000; }
    const age = t0 - FX.flickAt;
    if (age >= 0 && age < FX.flickDur) {
      const ph = age / FX.flickDur;
      g.globalAlpha = 0.2 * (ph < 0.25 ? 1 : ph < 0.45 ? 0.25 : ph < 0.65 ? 0.9 : 0.4);
      g.fillStyle = '#02030a'; g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
    const fa = t0 - JC.flashAt;
    if (fa >= 0 && fa < 260) { g.globalAlpha = 0.12 * (1 - fa / 260); g.fillStyle = JC.flashCol; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  }
}
let last = 0;
function loop(ts) {
  try {
    const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
    last = ts;
    if (S.state === 'night' && !S.paused && performance.now() >= JC.hitUntil) update(dt);
    draw(ts);
  } catch (e) {
    console.error(e);
    try { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; } catch (e2) { /* 描画状態の復旧のみ */ }
  }
  requestAnimationFrame(loop);
}

function toLocal(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
cv.addEventListener('pointerdown', e => {
  initAudio(); if (ac && ac.state === 'suspended') ac.resume();
  cv.focus();
  const p = toLocal(e);
  if (p.x > 590 && p.y < 22) { muted = !muted; return; }
  if (S.state === 'night' && !S.paused && p.y < 22 && p.x < 590) { S.paused = true; return; }
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (p.x >= h.x && p.x < h.x + h.w && p.y >= h.y && p.y < h.y + h.h) { h.fn(); return; }
  }
});
cv.addEventListener('pointermove', e => {
  hover = toLocal(e);
  const on = hits.some(h => hover.x >= h.x && hover.x < h.x + h.w && hover.y >= h.y && hover.y < h.y + h.h);
  cv.style.cursor = on ? 'pointer' : 'default';
});
cv.addEventListener('pointerleave', () => { hover = null; });
window.addEventListener('keydown', e => {
  initAudio(); if (ac && ac.state === 'suspended') ac.resume();
  const k = e.key;
  if (k === 'm' || k === 'M') { muted = !muted; return; }
  if (S.state === 'night') {
    if (k === ' ') { e.preventDefault(); S.paused = !S.paused; return; }
    if (S.paused) return;
    if (k >= '1' && k <= '5') pressNum(Number(k));
    else if (k === 'x' || k === 'X') press('cut');
    else if (k === 'ArrowUp') { e.preventDefault(); moveSel(-1); }
    else if (k === 'ArrowDown') { e.preventDefault(); moveSel(1); }
    return;
  }
  if (S.state === 'mail1') { const i = Number(k) - 1; if (S.dChoices[i]) chooseDistrict(S.dChoices[i]); return; }
  if (S.state === 'mail2') { const i = Number(k) - 1; if (S.pChoices[i]) choosePerk(S.pChoices[i]); return; }
  if (k === 'Enter' || k === ' ') { e.preventDefault(); advance(); }
});
window.addEventListener('blur', () => { if (S && S.state === 'night') S.paused = true; });

function fit() {
  const availW = cv.parentElement.clientWidth;
  const availH = Math.max(240, window.innerHeight - 150);
  let s = Math.min(availW / W, availH / H);
  if (s >= 2) s = Math.floor(s);
  else if (s >= 1) s = Math.floor(s * 2) / 2;
  cv.style.width = Math.floor(W * s) + 'px';
  cv.style.height = Math.floor(H * s) + 'px';
}
window.addEventListener('resize', fit);

newRun();
buildWorld();
makeOverlays();
fit();
const fontReady = document.fonts && document.fonts.load ? document.fonts.load(`16px DotGothic16`, '夜間') : Promise.resolve();
Promise.race([fontReady, new Promise(r => setTimeout(r, 1500))]).finally(() => requestAnimationFrame(loop));
})();
</script>
