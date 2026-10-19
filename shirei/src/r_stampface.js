function drawStamp(st, cx, cy) {
  const age = performance.now() - st.at;
  const k = age < 130 ? 1.7 - 0.7 * (age / 130) : 1;
  g.save();
  g.translate(cx, cy); g.rotate(-0.12); g.scale(k, k);
  g.globalAlpha = 0.85;
  g.font = `16px ${FONT}`;
  const w = Math.ceil(g.measureText(st.label).width) + 18;
  g.fillStyle = st.col;
  g.fillRect(-w / 2, -15, w, 2); g.fillRect(-w / 2, 13, w, 2); g.fillRect(-w / 2, -15, 2, 30); g.fillRect(w / 2 - 2, -15, 2, 30);
  g.fillRect(-w / 2 + 4, -11, w - 8, 1); g.fillRect(-w / 2 + 4, 10, w - 8, 1);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(st.label, 0, 0);
  g.restore();
}
// ---------- 通報者の顔 ----------
const FACE = {
  '年配の男性': { skin: '#d9aa84', hair: '#b9bcc2', hs: 'short', cloth: '#5b6a52', glasses: true, bg: '#2c3a40' },
  '若い女性': { skin: '#f0c7a0', hair: '#6b3a22', hs: 'long', cloth: '#c9577a', bg: '#3a2c3c' },
  '子ども': { skin: '#f3cfa8', hair: '#2a1c14', hs: 'short', cloth: '#e2c43a', kid: true, bg: '#2c3a50' },
  '配達員': { skin: '#e2b58c', hair: '#2a1c14', hs: 'short', cap: '#2f6fb0', cloth: '#2f6fb0', bg: '#2a3040' },
  '中年の男性': { skin: '#dba97f', hair: '#3a2a1c', hs: 'short', cloth: '#7a5c3c', bg: '#2e3340' },
  '中年の女性': { skin: '#efc29a', hair: '#4a2c1c', hs: 'bob', cloth: '#8a5fa0', bg: '#33303f' },
  '若い男性': { skin: '#efc29a', hair: '#1e1e28', hs: 'spiky', cloth: '#3a5a8a', bg: '#2a3646' },
  '年配の女性': { skin: '#e6bd98', hair: '#c8c8cc', hs: 'bun', cloth: '#7a4a5a', bg: '#36303a' },
  '店員': { skin: '#efc29a', hair: '#2a1c14', hs: 'short', cloth: '#d8d4c4', apron: '#3a8a5a', bg: '#2a3a36' },
  '運転手': { skin: '#dba97f', hair: '#2a1c14', hs: 'short', cap: '#3a3f4a', cloth: '#4a4f5a', bg: '#2a2e38' },
  '通行人': { skin: '#e8b890', hair: '#5a3a22', hs: 'short', cloth: '#8a8a6a', bg: '#2e3a34' },
  'タクシー運転手': { skin: '#dba97f', hair: '#2a2a2a', hs: 'short', cap: '#d8b030', cloth: '#e8e0c0', bg: '#3a3426' },
  '学生': { skin: '#f0c7a0', hair: '#1e1e28', hs: 'short', cloth: '#1f2a4a', collar: true, glasses: true, bg: '#2a3248' },
  '店主': { skin: '#dba97f', hair: '#8a8a8a', hs: 'bald', cloth: '#d8d4c4', apron: '#6a4a2a', stache: true, bg: '#3a3028' },
  '会社員': { skin: '#e8b890', hair: '#1e1e28', hs: 'short', cloth: '#3a3f4a', collar: true, tie: '#cc3b2e', bg: '#2a2e3a' },
  '酔った男性': { skin: '#e8a888', hair: '#4a3a2a', hs: 'short', cloth: '#6a5a4a', cheeks: true, bg: '#38303a' },
};
const FACE_DEF = { skin: '#e8b890', hair: '#2a1c14', hs: 'short', cloth: '#5a5a6a', bg: '#2a3040' };

function drawPortrait(c, px, py, now) {
  const f = FACE[c.caller] || FACE_DEF;
  const live = c.status === 'waiting' || c.status === 'dispatched';
  const left = Math.max(0, 1 - (S.clock - c.t) / c.deadline);
  let ex = 0; // 0 平静 1 不安 2 パニック 3 にやり
  if (c.type === 'prank' && c.prankKind === 'absurd') ex = 3;
  else if (c.status === 'failed') ex = 2;
  else if (live) ex = left < 0.25 ? 2 : left < 0.5 ? 1 : 0;
  let jx = 0, jy = 0;
  if (ex === 2 && live) { jx = Math.floor(now / 60) % 2 ? 1 : -1; jy = Math.floor(now / 90) % 3 === 0 ? 1 : 0; }
  const X = px + jx, Y = py + jy;
  const r = (x, y, w, h, col) => rect(X + x, Y + y, w, h, col);
  const kid = !!f.kid;
  const hx = kid ? 11 : 10, hy = kid ? 15 : 8, hw = kid ? 18 : 20, hh = kid ? 16 : 22;
  const mx = hx + hw / 2;
  const ey = hy + (kid ? 7 : 10), my = hy + hh - (kid ? 5 : 6);
  const eL = hx + (kid ? 4 : 5), eR = hx + hw - (kid ? 4 : 5) - 2;
  const ink = '#1c1620', brow = '#3a2a22', mouth = '#8a3a30';
  frame(X - 1, Y - 1, 42, 42, f.bg, '#6a5a3a');
  r(0, 28, 40, 12, 'rgba(0,0,0,0.22)');
  // 後ろ髪
  if (f.hs === 'long' || f.hs === 'bob') r(hx - 2, hy - 1, hw + 4, hh + (f.hs === 'long' ? 8 : 0), f.hair);
  // 首と肩
  r(17, hy + hh - 2, 6, 4, f.skin); r(17, hy + hh, 6, 1, 'rgba(0,0,0,0.2)');
  if (kid) { r(9, 34, 22, 6, f.cloth); r(11, 33, 18, 1, f.cloth); }
  else { r(5, 33, 30, 7, f.cloth); r(8, 32, 24, 1, f.cloth); }
  if (f.collar) r(16, 32, 8, 2, '#e8e4d4');
  if (f.tie) r(19, 33, 2, 6, f.tie);
  if (f.apron) { r(12, 34, 16, 6, f.apron); r(13, 32, 2, 3, f.apron); r(25, 32, 2, 3, f.apron); }
  // 頭
  r(hx + 1, hy, hw - 2, hh, f.skin); r(hx, hy + 1, hw, hh - 2, f.skin);
  r(hx - 1, hy + (hh >> 1) - 2, 1, 4, f.skin); r(hx + hw, hy + (hh >> 1) - 2, 1, 4, f.skin);
  // 髪・帽子
  if (f.cap) {
    r(hx - 1, hy + 3, 2, 4, f.hair); r(hx + hw - 1, hy + 3, 2, 4, f.hair);
    r(hx + 1, hy - 4, hw - 2, 1, f.cap); r(hx - 1, hy - 3, hw + 2, 6, f.cap);
    r(hx, hy + 2, hw + 5, 2, '#14161e'); r(hx + 8, hy - 2, 4, 3, '#e8d890');
  } else if (f.hs === 'bald') {
    r(hx - 1, hy + 3, 2, 7, f.hair); r(hx + hw - 1, hy + 3, 2, 7, f.hair); r(hx + 3, hy + 1, 4, 1, 'rgba(255,255,255,0.35)');
  } else {
    r(hx + 1, hy - 3, hw - 2, 1, f.hair); r(hx - 1, hy - 2, hw + 2, 5, f.hair);
    if (f.hs === 'long' || f.hs === 'bob') { r(hx - 1, hy + 3, 3, 8, f.hair); r(hx + hw - 2, hy + 3, 3, 8, f.hair); }
    else { r(hx - 1, hy + 3, 2, 4, f.hair); r(hx + hw - 1, hy + 3, 2, 4, f.hair); }
    r(hx + 1, hy + 3, 7, 1, f.hair);
    if (f.hs === 'spiky') { r(hx + 3, hy - 5, 3, 3, f.hair); r(hx + 8, hy - 6, 4, 4, f.hair); r(hx + 14, hy - 5, 3, 3, f.hair); }
    if (f.hs === 'bun') r(mx - 4, hy - 8, 8, 6, f.hair);
  }
  // 頬
  if (f.cheeks || kid) {
    const cc = f.cheeks ? '#e0605a' : '#f0a090';
    r(hx + 2, my - 3, 3, 2, cc); r(hx + hw - 5, my - 3, 3, 2, cc);
  }
  // 目
  for (const x of [eL, eR]) {
    if (ex === 2) { r(x - 1, ey - 1, 4, 4, '#f4f0e8'); r(x, ey, 2, 2, ink); }
    else if (ex === 3) { r(x, ey + 1, 2, 2, ink); r(x - 1, ey, 4, 1, 'rgba(0,0,0,0.3)'); }
    else { r(x, ey, 2, 3, ink); if (kid) r(x, ey, 1, 1, '#ffffff'); }
  }
  if (f.glasses) {
    for (const x of [eL, eR]) { r(x - 2, ey - 1, 6, 1, '#222'); r(x - 2, ey + 3, 6, 1, '#222'); r(x - 2, ey - 1, 1, 5, '#222'); r(x + 3, ey - 1, 1, 5, '#222'); }
    r(eL + 4, ey, eR - eL - 6, 1, '#222');
  }
  // 眉と口
  if (ex === 1 || ex === 2) {
    const o = ex === 2 ? 1 : 0;
    r(eL - 1, ey - 2 - o, 1, 1, brow); r(eL, ey - 3 - o, 1, 1, brow); r(eL + 1, ey - 4 - o, 1, 1, brow);
    r(eR + 2, ey - 2 - o, 1, 1, brow); r(eR + 1, ey - 3 - o, 1, 1, brow); r(eR, ey - 4 - o, 1, 1, brow);
  } else if (ex === 3) {
    r(eL - 1, ey - 2, 3, 1, brow); r(eR, ey - 4, 3, 1, brow);
  }
  if (f.stache) r(mx - 4, my - 2, 8, 2, f.hair);
  if (ex === 0) r(mx - 2, my + 1, 4, 1, mouth);
  else if (ex === 1) { r(mx - 2, my + 1, 4, 1, mouth); r(mx - 3, my + 2, 1, 1, mouth); r(mx + 2, my + 2, 1, 1, mouth); }
  else if (ex === 2) { r(mx - 2, my, 5, 4, '#4a1410'); r(mx - 2, my, 5, 1, '#f4f0e8'); r(mx - 1, my + 2, 3, 1, '#c85050'); }
  else { r(mx - 2, my + 2, 4, 1, mouth); r(mx + 2, my + 1, 1, 1, mouth); r(mx + 3, my, 1, 1, mouth); }
  // 汗
  if (ex === 1) r(hx + hw - 4, hy + 2, 1, 2, '#8fd0ff');
  if (ex === 2) {
    r(hx + hw + 1, hy + 2, 1, 1, '#8fd0ff'); r(hx + hw, hy + 3, 3, 3, '#8fd0ff'); r(hx + hw + 1, hy + 4, 1, 1, '#ffffff');
    if (Math.floor(now / 220) % 2) { r(hx - 3, hy + 6, 2, 3, '#8fd0ff'); }
  }
}
