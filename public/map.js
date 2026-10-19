// Canvas 2D の地図描画。状態(S)は app.js が持ち、ここは読み取り専用で参照する。

const FONT = '"Hiragino Sans","Yu Gothic UI","Meiryo","Noto Sans JP","Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
const MOVE_MS = 600;
const BUBBLE_MS = 6000;

// [塗り, 縁]
const KIND_STYLE = {
  plaza: ['#f3e2b3', '#c9a45c'],
  bakery: ['#f6d2a8', '#cf8f55'],
  smithy: ['#d9d3cf', '#8d8680'],
  tavern: ['#efc0a0', '#b9704b'],
  well: ['#bfdcec', '#6f9db8'],
  field: ['#d9e59a', '#98a94f'],
  farm: ['#d9e59a', '#98a94f'],
  shrine: ['#f2c4c4', '#bf7373'],
  clinic: ['#d7ecd9', '#7fb48a'],
  housing: ['#e7d5bd', '#b09373'],
  home: ['#e7d5bd', '#b09373'],
};
const PALETTE = [
  ['#f3e2b3', '#c9a45c'], ['#f6d2a8', '#cf8f55'], ['#bfdcec', '#6f9db8'],
  ['#d9e59a', '#98a94f'], ['#f2c4c4', '#bf7373'], ['#d7ecd9', '#7fb48a'],
  ['#e0d0ee', '#9a82b5'], ['#e7d5bd', '#b09373'],
];

const NIGHT_TABLE = [
  .55, .55, .55, .55, .55, .5, .3, .1,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  .05, .18, .32, .42, .5, .55, .55,
];
const nightTarget = (h) => NIGHT_TABLE[((Math.floor(h) % 24) + 24) % 24];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeInOutCubic = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function hash2(x, y) {
  let h = (Math.imul(x + 101, 374761393) + Math.imul(y + 211, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function styleFor(loc, idx) {
  return KIND_STYLE[loc.kind] || KIND_STYLE[loc.id] || PALETTE[idx % PALETTE.length];
}

export class MapView {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ getState: () => any, onSelectVillager: (id: string) => void }} opts
   */
  constructor(canvas, { getState, onSelectVillager }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getState = getState;
    this.onSelectVillager = onSelectVillager;
    this.selectedId = null;
    this.sprites = new Map();
    this.bubbles = new Map();
    this.hits = [];
    this.labelRects = [];
    this.nameFs = 11;
    this.night = 0;
    this.W = 0; this.H = 0; this.dpr = 1;
    this.ground = null;
    this.groundKey = '';
    this.last = performance.now();
    this.reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    this.frame = this.frame.bind(this);
    this.onResize = this.onResize.bind(this);

    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(this.onResize);
      this.ro.observe(canvas.parentElement);
    }
    window.addEventListener('resize', this.onResize);

    canvas.addEventListener('click', (e) => {
      const id = this.hitTest(e);
      if (id) this.onSelectVillager(id);
    });
    canvas.addEventListener('pointermove', (e) => {
      canvas.style.cursor = this.hitTest(e) ? 'pointer' : 'default';
    });

    this.onResize();
    requestAnimationFrame(this.frame);
  }

  setSelected(id) { this.selectedId = id; }

  showBubble(villagerId, text, ms = BUBBLE_MS) {
    this.bubbles.set(villagerId, { text: String(text ?? ''), until: performance.now() + ms, ms });
  }

  clearTransient() {
    this.bubbles.clear();
    this.sprites.clear();
  }

  hitTest(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best = null;
    let bestD = Infinity;
    for (const h of this.hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d <= h.r + 4 && d < bestD) { best = h.id; bestD = d; }
    }
    return best;
  }

  onResize() {
    const wrap = this.canvas.parentElement;
    const rect = wrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(rect.width));
    const H = Math.max(1, Math.round(rect.height));
    if (W === this.W && H === this.H && dpr === this.dpr) return;
    this.W = W; this.H = H; this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    this.groundKey = '';
  }

  metrics(cell) {
    return { r: clamp(cell * 0.34, 10, 28), nameFs: clamp(cell * 0.3, 11, 20) };
  }

  geometry() {
    const S = this.getState();
    const gw = S.grid?.w || 20;
    const gh = S.grid?.h || 14;
    const pad = 14;
    const cell = Math.max(8, Math.min((this.W - pad * 2) / gw, (this.H - pad * 2) / gh));
    const ox = (this.W - cell * gw) / 2;
    const oy = (this.H - cell * gh) / 2;
    const fw = clamp(cell * 0.22, 5, 11);
    return { gw, gh, cell, ox, oy, fw };
  }

  renderGround(geo) {
    const { gw, gh, cell, ox, oy, fw } = geo;
    const key = [this.W, this.H, this.dpr, gw, gh].join('x');
    if (key === this.groundKey && this.ground) return;
    this.groundKey = key;
    const g = document.createElement('canvas');
    g.width = Math.round(this.W * this.dpr);
    g.height = Math.round(this.H * this.dpr);
    const c = g.getContext('2d');
    c.scale(this.dpr, this.dpr);

    // 木の枠
    const frameGrad = c.createLinearGradient(0, oy - fw, 0, oy + gh * cell + fw);
    frameGrad.addColorStop(0, '#c99a69');
    frameGrad.addColorStop(1, '#a87a4e');
    c.save();
    c.shadowColor = 'rgba(80,50,20,.35)';
    c.shadowBlur = 12;
    c.shadowOffsetY = 3;
    roundRectPath(c, ox - fw, oy - fw, gw * cell + fw * 2, gh * cell + fw * 2, fw + 6);
    c.fillStyle = frameGrad;
    c.fill();
    c.restore();
    c.strokeStyle = 'rgba(90,60,30,.55)';
    c.lineWidth = 1.5;
    roundRectPath(c, ox - fw, oy - fw, gw * cell + fw * 2, gh * cell + fw * 2, fw + 6);
    c.stroke();

    // 地面
    c.save();
    roundRectPath(c, ox, oy, gw * cell, gh * cell, 8);
    c.clip();
    const grass = c.createLinearGradient(0, oy, 0, oy + gh * cell);
    grass.addColorStop(0, '#cfe6ac');
    grass.addColorStop(1, '#bcd98f');
    c.fillStyle = grass;
    c.fillRect(ox, oy, gw * cell, gh * cell);

    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        if ((x + y) % 2 === 0) {
          c.fillStyle = 'rgba(255,255,255,.07)';
          c.fillRect(ox + x * cell, oy + y * cell, cell, cell);
        }
      }
    }
    c.strokeStyle = 'rgba(70,110,50,.14)';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 0; x <= gw; x++) { c.moveTo(ox + x * cell + .5, oy); c.lineTo(ox + x * cell + .5, oy + gh * cell); }
    for (let y = 0; y <= gh; y++) { c.moveTo(ox, oy + y * cell + .5); c.lineTo(ox + gw * cell, oy + y * cell + .5); }
    c.stroke();

    // 草の房と花
    const flowerColors = ['#fff7d6', '#f7c6d0', '#fbe08a', '#d9d1f5'];
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const h1 = hash2(x, y);
        const h2 = hash2(y + 77, x + 31);
        const px = ox + (x + .15 + h2 * .7) * cell;
        const py = oy + (y + .2 + hash2(x + 9, y + 5) * .7) * cell;
        if (h1 < .22) {
          c.strokeStyle = 'rgba(80,130,60,.45)';
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(px - 3, py); c.lineTo(px - 4, py - 5);
          c.moveTo(px, py); c.lineTo(px, py - 6);
          c.moveTo(px + 3, py); c.lineTo(px + 4, py - 5);
          c.stroke();
        } else if (h1 > .95) {
          c.fillStyle = flowerColors[Math.floor(h2 * flowerColors.length) % flowerColors.length];
          c.beginPath(); c.arc(px, py, 2.4, 0, Math.PI * 2); c.fill();
          c.fillStyle = 'rgba(200,130,40,.8)';
          c.beginPath(); c.arc(px, py, 0.9, 0, Math.PI * 2); c.fill();
        }
      }
    }
    c.restore();
    this.ground = g;
  }

  drawLocation(ctx, loc, idx, geo) {
    const { cell, ox, oy } = geo;
    const [fill, stroke] = styleFor(loc, idx);
    const x = ox + loc.x * cell + 2;
    const y = oy + loc.y * cell + 2;
    const w = loc.w * cell - 4;
    const h = loc.h * cell - 4;

    ctx.save();
    ctx.shadowColor = 'rgba(80,60,30,.28)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    roundRectPath(ctx, x, y, w, h, clamp(cell * 0.3, 6, 14));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    roundRectPath(ctx, x, y, w, h, clamp(cell * 0.3, 6, 14));
    ctx.stroke();

    // ラベル(絵文字 + 名前)
    const emojiSize = clamp(cell * 0.5, 14, 34);
    const nameSize = clamp(cell * 0.3, 11, 20);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `${emojiSize}px ${FONT}`;
    const ew = ctx.measureText(loc.emoji || '').width;
    ctx.font = `bold ${nameSize}px ${FONT}`;
    const nw = ctx.measureText(loc.name || '').width;
    const total = ew + 5 + nw;
    const ly = y + clamp(cell * 0.38, 12, 26);
    let lx = x + (w - total) / 2;
    if (lx < x + 4) lx = x + 4;
    ctx.font = `${emojiSize}px ${FONT}`;
    ctx.fillStyle = '#000';
    ctx.fillText(loc.emoji || '', lx, ly);
    ctx.font = `bold ${nameSize}px ${FONT}`;
    ctx.fillStyle = '#5a4630';
    ctx.fillText(loc.name || '', lx + ew + 5, ly + 1, Math.max(10, w - ew - 14));
    const lhh = Math.max(emojiSize, nameSize) + 4;
    this.labelRects.push({ x: lx - 3, y: ly - lhh / 2, w: Math.min(total, w - 8) + 6, h: lhh });
  }

  computeSlots(S, geo) {
    const { cell, ox, oy } = geo;
    const byLoc = new Map();
    for (const v of S.villagers) {
      const k = v.locationId;
      if (!byLoc.has(k)) byLoc.set(k, []);
      byLoc.get(k).push(v);
    }
    const locById = new Map(S.locations.map((l) => [l.id, l]));
    const slots = new Map();
    const { r: baseR, nameFs } = this.metrics(cell);

    for (const [locId, list] of byLoc) {
      list.sort((a, b) => (a.id < b.id ? -1 : 1));
      const loc = locById.get(locId);
      const n = list.length;
      if (!loc) {
        // 不明な場所: 地図の中央に並べる
        list.forEach((v, i) => {
          slots.set(v.id, { gx: geo.gw / 2 + (i - (n - 1) / 2) * 0.8, gy: geo.gh / 2, sc: 1 });
        });
        continue;
      }
      const lx = ox + loc.x * cell;
      const ly = oy + loc.y * cell;
      const lw = loc.w * cell;
      const lh = loc.h * cell;
      const labelH = clamp(cell * 0.8, 24, 46);
      const availX = lx + 6;
      const availW = lw - 12;
      const availY = ly + labelH;
      const availH = lh - labelH - 4;

      let sc = 1;
      let cols = 1;
      let rows = n;
      let colW = 50;
      let rowH = 2 * baseR + nameFs + 4;
      for (let guard = 0; guard < 8; guard++) {
        colW = Math.max(2 * baseR * sc + 6, nameFs * 4.6 * sc);
        rowH = (2 * baseR + nameFs + 4) * sc;
        cols = Math.max(1, Math.floor(availW / colW));
        rows = Math.ceil(n / cols);
        if (rows * rowH <= availH || sc <= 0.62) break;
        sc -= 0.07;
      }
      const blockH = rows * rowH;
      const offY = Math.max(0, (availH - blockH) / 2);
      list.forEach((v, i) => {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const count = Math.min(cols, n - row * cols);
        const cx = availX + availW / 2 + (col - (count - 1) / 2) * colW;
        const cy = availY + offY + row * rowH + baseR * sc;
        slots.set(v.id, { gx: (cx - ox) / cell, gy: (cy - oy) / cell, sc });
      });
    }
    return slots;
  }

  syncSprites(S, slots, now, dt) {
    const alive = new Set();
    const k = 1 - Math.exp(-dt / 110);
    for (const v of S.villagers) {
      alive.add(v.id);
      const slot = slots.get(v.id);
      if (!slot) continue;
      let sp = this.sprites.get(v.id);
      if (!sp) {
        sp = { gx: slot.gx, gy: slot.gy, loc: v.locationId, moving: false, hop: 0, fromX: 0, fromY: 0, t0: 0 };
        this.sprites.set(v.id, sp);
      } else if (sp.loc !== v.locationId) {
        sp.loc = v.locationId;
        if (this.reduceMotion) {
          sp.gx = slot.gx; sp.gy = slot.gy; sp.moving = false;
        } else {
          sp.fromX = sp.gx; sp.fromY = sp.gy; sp.t0 = now; sp.moving = true;
        }
      }
      if (sp.moving) {
        const t = (now - sp.t0) / MOVE_MS;
        if (t >= 1) {
          sp.moving = false;
          sp.hop = 0;
        } else {
          const e = easeInOutCubic(t);
          sp.gx = sp.fromX + (slot.gx - sp.fromX) * e;
          sp.gy = sp.fromY + (slot.gy - sp.fromY) * e;
          sp.hop = Math.sin(Math.PI * t);
          sp.sc = slot.sc;
          continue;
        }
      }
      sp.gx += (slot.gx - sp.gx) * k;
      sp.gy += (slot.gy - sp.gy) * k;
      sp.sc = slot.sc;
    }
    for (const id of [...this.sprites.keys()]) if (!alive.has(id)) this.sprites.delete(id);
  }

  frame(now) {
    requestAnimationFrame(this.frame);
    const dt = Math.min(100, now - this.last);
    this.last = now;
    try {
      this.draw(now, dt);
    } catch (err) {
      // 描画エラーでループを止めない
      console.error('map draw error', err);
    }
  }

  draw(now, dt) {
    const S = this.getState();
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    const geo = this.geometry();
    this.renderGround(geo);
    ctx.drawImage(this.ground, 0, 0, this.W, this.H);

    this.labelRects = [];
    S.locations.forEach((loc, i) => this.drawLocation(ctx, loc, i, geo));

    // 夜の暗さ
    const target = nightTarget(S.time?.hour ?? 12);
    this.night += (target - this.night) * (1 - Math.exp(-dt / 500));
    if (this.night > 0.01) {
      ctx.save();
      roundRectPath(ctx, geo.ox - geo.fw, geo.oy - geo.fw, geo.gw * geo.cell + geo.fw * 2, geo.gh * geo.cell + geo.fw * 2, geo.fw + 6);
      ctx.fillStyle = `rgba(16,22,68,${this.night.toFixed(3)})`;
      ctx.fill();
      ctx.restore();
    }

    // 住人
    const slots = this.computeSlots(S, geo);
    this.syncSprites(S, slots, now, dt);
    const order = S.villagers
      .filter((v) => this.sprites.has(v.id))
      .sort((a, b) => this.sprites.get(a.id).gy - this.sprites.get(b.id).gy);
    this.hits = [];
    const { r: baseR, nameFs } = this.metrics(geo.cell);
    this.nameFs = nameFs;
    const positions = new Map();
    for (const v of order) {
      const sp = this.sprites.get(v.id);
      const sc = sp.sc || 1;
      const r = baseR * sc;
      const px = geo.ox + sp.gx * geo.cell;
      const py = geo.oy + sp.gy * geo.cell - sp.hop * 7;
      positions.set(v.id, { x: px, y: py, r });
      this.hits.push({ id: v.id, x: px, y: py, r });
      this.drawVillager(ctx, v, px, py, r, sc, now);
    }

    // 吹き出し(最前面)。重ならないよう貪欲に配置する。
    this.drawBubbles(ctx, positions, now);
  }

  drawVillager(ctx, v, px, py, r, sc, now) {
    const asleep = v.status === 'asleep';
    const talking = v.status === 'talking';
    const selected = v.id === this.selectedId;

    ctx.save();
    if (asleep) ctx.globalAlpha = 0.8;

    // 影
    ctx.fillStyle = 'rgba(60,40,20,.22)';
    ctx.beginPath();
    ctx.ellipse(px, py + r * 0.9, r * 0.85, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    if (selected || talking) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);
      ctx.beginPath();
      ctx.arc(px, py, r + 3 + (talking ? pulse * 2 : 0), 0, Math.PI * 2);
      ctx.strokeStyle = selected ? '#e0562a' : 'rgba(79,126,163,.9)';
      ctx.lineWidth = selected ? 3 : 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = v.color || '#cccccc';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(r * 1.25)}px ${FONT}`;
    ctx.fillStyle = '#000';
    ctx.fillText(v.emoji || '🙂', px, py + 1);

    if (asleep) {
      ctx.font = `${Math.round(r * 0.9)}px ${FONT}`;
      ctx.fillText('💤', px + r * 0.9, py - r * 0.8);
    }

    // 名前ラベル
    const fs = Math.max(9, Math.round((this.nameFs || 11) * sc));
    ctx.font = `bold ${fs}px ${FONT}`;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, fs / 4);
    ctx.strokeStyle = 'rgba(255,250,235,.92)';
    ctx.strokeText(v.name || '', px, py + r + 2);
    ctx.fillStyle = '#4a3b2a';
    ctx.fillText(v.name || '', px, py + r + 2);
    ctx.restore();
  }

  wrapText(ctx, text, maxW, maxLines) {
    const lines = [];
    let cur = '';
    for (const ch of Array.from(text)) {
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      if (ctx.measureText(cur + ch).width > maxW && cur) {
        lines.push(cur);
        cur = ch;
      } else {
        cur += ch;
      }
      if (lines.length >= maxLines) break;
    }
    if (lines.length < maxLines && cur) lines.push(cur);
    const consumed = lines.join('').length;
    if (consumed < Array.from(text).filter((c) => c !== '\n').length) {
      const last = lines.length - 1;
      let s = lines[last];
      while (s && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
      lines[last] = s + '…';
    }
    return lines;
  }

  /** 矩形同士の重なり判定 */
  static overlaps(a, b, gap = 0) {
    return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
  }

  drawBubbles(ctx, positions, now) {
    const fs = clamp(this.nameFs + 1, 12, 18);
    ctx.font = `${fs}px ${FONT}`;
    const maxW = clamp(this.W * 0.2, 120, 240);
    const items = [];
    for (const [id, b] of [...this.bubbles]) {
      if (now >= b.until) { this.bubbles.delete(id); continue; }
      const pos = positions.get(id);
      if (!pos) continue;
      const lines = this.wrapText(ctx, b.text, maxW, 2);
      if (!lines.length) continue;
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const lh = fs + 3;
      const remain = b.until - now;
      items.push({ pos, lines, lh, fs, w: tw + 16, h: lines.length * lh + 10, alpha: remain < 600 ? remain / 600 : 1 });
    }
    // 上にいる住人から順に置くと下方向への押し出しが少なくなる
    items.sort((a, b) => a.pos.y - b.pos.y);
    const placed = [];
    const W = this.W;
    const H = this.H;
    const fit = (r) => {
      r.x = clamp(r.x, 4, W - r.w - 4);
      r.y = clamp(r.y, 4, H - r.h - 4);
      return r;
    };
    for (const it of items) {
      const { pos, w, h } = it;
      const labelGap = pos.r + this.nameFs + 6;
      const cands = [
        { x: pos.x - w / 2, y: pos.y - pos.r - 10 - h },       // 上
        { x: pos.x - w / 2, y: pos.y + labelGap },              // 下(名前の下)
        { x: pos.x + pos.r + 10, y: pos.y - h / 2 },            // 右
        { x: pos.x - pos.r - 10 - w, y: pos.y - h / 2 },        // 左
      ];
      let rect = null;
      for (const c of cands) {
        const r = fit({ x: c.x, y: c.y, w, h });
        if (placed.some((p) => MapView.overlaps(r, p, 3))) continue;
        if (this.labelRects.some((p) => MapView.overlaps(r, p, 0))) continue;
        rect = r;
        break;
      }
      if (!rect) {
        // 全候補が塞がっている: 上の候補から他の吹き出しだけを避けて縦にずらす
        rect = fit({ x: cands[0].x, y: cands[0].y, w, h });
        for (let i = 0; i < 12; i++) {
          const hit = placed.find((p) => MapView.overlaps(rect, p, 3));
          if (!hit) break;
          rect.y = hit.y - h - 4;
          if (rect.y < 4) { rect.y = hit.y + hit.h + 4; if (rect.y + h > H - 4) { rect.y = H - h - 4; break; } }
        }
      }
      it.rect = rect;
      placed.push(rect);
    }
    for (const it of items) this.drawBubble(ctx, it);
  }

  drawBubble(ctx, it) {
    const { rect, pos, lines, lh, fs, alpha } = it;
    const { x, y, w, h } = rect;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `${fs}px ${FONT}`;
    ctx.shadowColor = 'rgba(60,40,20,.25)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = 'rgba(255,253,246,.94)';
    roundRectPath(ctx, x, y, w, h, 9);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // しっぽ: 住人に最も近い辺から出す
    const ax = clamp(pos.x, x + 12, x + w - 12);
    const ay = clamp(pos.y, y + 10, y + h - 10);
    ctx.beginPath();
    if (pos.y - pos.r >= y + h - 1) { ctx.moveTo(ax - 5, y + h - 0.5); ctx.lineTo(ax, y + h + 7); ctx.lineTo(ax + 5, y + h - 0.5); }
    else if (pos.y + pos.r <= y + 1) { ctx.moveTo(ax - 5, y + 0.5); ctx.lineTo(ax, y - 7); ctx.lineTo(ax + 5, y + 0.5); }
    else if (pos.x > x + w) { ctx.moveTo(x + w - 0.5, ay - 5); ctx.lineTo(x + w + 7, ay); ctx.lineTo(x + w - 0.5, ay + 5); }
    else { ctx.moveTo(x + 0.5, ay - 5); ctx.lineTo(x - 7, ay); ctx.lineTo(x + 0.5, ay + 5); }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d9c6a2';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x, y, w, h, 9);
    ctx.stroke();

    ctx.fillStyle = '#4a3b2a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, x + 8, y + 5 + i * lh));
    ctx.restore();
  }
}
