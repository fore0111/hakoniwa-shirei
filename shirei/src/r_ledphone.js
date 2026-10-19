// ---------- 画面部品 ----------
// 7セグメントLED
const SEG = [0x7e, 0x30, 0x6d, 0x79, 0x33, 0x5b, 0x5f, 0x70, 0x7f, 0x7b];
const SEGR = [[0x40, 1, 0, 8, 2], [0x20, 8, 2, 2, 6], [0x10, 8, 9, 2, 6], [0x08, 1, 14, 8, 2], [0x04, 0, 9, 2, 6], [0x02, 0, 2, 2, 6], [0x01, 1, 7, 8, 2]];
function ledDigit(x, y, d, on, off) {
  const m = d < 0 ? 0 : SEG[d];
  for (const s of SEGR) if (!(m & s[0])) rect(x + s[1], y + s[2], s[3], s[4], off);
  for (const s of SEGR) {
    if (!(m & s[0])) continue;
    g.globalAlpha = 0.22; rect(x + s[1] - 1, y + s[2] - 1, s[3] + 2, s[4] + 2, on); g.globalAlpha = 1;
    rect(x + s[1], y + s[2], s[3], s[4], on);
  }
}
// 赤い電話
const PH_PAL = { D: '#5a0e0a', R: '#c8281e', H: '#f0705a', K: '#1a1214', w: '#e8d8b0' };
const PH = [
  '..DDDDDDDDDDDDDDDD..',
  '.DRRRRRRRRRRRRRRRRD.',
  '.DRHHRRRRRRRRRRRRRD.',
  '..DDDDDDDDDDDDDDDD..',
  '....DD........DD....',
  '...DRRDDDDDDDDRRD...',
  '..DRRRRRRRRRRRRRRD..',
  '.DRRRRKKKKKKKKRRRRD.',
  '.DRRRRKwKwKwKKRRRRD.',
  '.DRRRRKKKKKKKKRRRRD.',
  '.DRRRRKwKwKKKKRRRRD.',
  '.DRRRRKKKKKKKKRRRRD.',
  '..DRRRRRRRRRRRRRRD..',
  '..DDDDDDDDDDDDDDDD..',
];
function drawPhone(x, y, s, ringing, now) {
  const ph = Math.floor(now / 50) % 2 ? 1 : -1;
  const mag = Math.max(1, Math.round(s / 2));
  const hx = ringing ? ph * mag : 0;
  const hy = ringing && Math.floor(now / 100) % 3 === 0 ? -mag : 0;
  const bx = ringing && s >= 3 ? -ph : 0;
  rect(x + s, y + 14 * s, 18 * s, Math.max(1, s >> 1), 'rgba(0,0,0,0.45)');
  const rows = (r0, r1, ox, oy) => {
    for (let r = r0; r < r1; r++) {
      const row = PH[r]; let c = 0;
      while (c < row.length) {
        const ch = row[c]; let e = c;
        while (e < row.length && row[e] === ch) e++;
        if (ch !== '.') rect(x + c * s + ox, y + r * s + oy, (e - c) * s, s, PH_PAL[ch]);
        c = e;
      }
    }
  };
  rows(4, 14, bx, 0);
  rows(0, 4, hx, hy);
  const lit = ringing && Math.floor(now / 250) % 2 === 0;
  if (lit) { g.globalAlpha = 0.35; rect(x + 14 * s + hx, y + hy, 4 * s, 3 * s, '#ffe14a'); g.globalAlpha = 1; }
  rect(x + 15 * s + hx, y + s + hy, 2 * s, s, lit ? '#ffe14a' : '#5a3a10');
  if (ringing && Math.floor(now / 120) % 2) {
    rect(x - 2 * s, y + s + hy, s, 2 * s, '#ffd34a'); rect(x - 4 * s, y + hy, s, 4 * s, '#ffd34a');
    rect(x + 21 * s, y + s + hy, s, 2 * s, '#ffd34a'); rect(x + 23 * s, y + hy, s, 4 * s, '#ffd34a');
  }
}
