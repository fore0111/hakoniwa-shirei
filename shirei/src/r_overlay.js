let deskPat = null, vigImg = null, lightImg = null, scanPat = null, crtImg = null;
function makeOverlays() {
  let a = mk(4, 4);
  a[1].fillStyle = C.desk; a[1].fillRect(0, 0, 4, 4);
  a[1].fillStyle = C.desk2; a[1].fillRect(0, 0, 1, 1); a[1].fillRect(2, 2, 1, 1);
  deskPat = g.createPattern(a[0], 'repeat');
  // 周辺減光 + 影のディザ
  a = mk(W, H);
  let gr = a[1].createRadialGradient(W / 2, H / 2 - 10, 140, W / 2, H / 2, 400);
  gr.addColorStop(0, 'rgba(4,6,13,0)'); gr.addColorStop(0.55, 'rgba(4,6,13,0.28)'); gr.addColorStop(1, 'rgba(4,6,13,0.62)');
  a[1].fillStyle = gr; a[1].fillRect(0, 0, W, H);
  const d1 = mk(2, 2); d1[1].fillStyle = 'rgba(2,3,8,0.5)'; d1[1].fillRect(0, 0, 1, 1); d1[1].fillRect(1, 1, 1, 1);
  const d2 = mk(2, 2); d2[1].fillStyle = 'rgba(2,3,8,0.45)'; d2[1].fillRect(0, 0, 1, 1);
  const pa = a[1].createPattern(d1[0], 'repeat'), pb = a[1].createPattern(d2[0], 'repeat');
  a[1].fillStyle = pb;
  a[1].fillRect(0, 0, W, 12); a[1].fillRect(0, H - 12, W, 12); a[1].fillRect(0, 0, 12, H); a[1].fillRect(W - 12, 0, 12, H);
  a[1].fillStyle = pa;
  a[1].fillRect(0, 0, W, 5); a[1].fillRect(0, H - 5, W, 5); a[1].fillRect(0, 0, 5, H); a[1].fillRect(W - 5, 0, 5, H);
  vigImg = a[0];
  // 暖色のナトリウム灯
  a = mk(W, H);
  gr = a[1].createRadialGradient(170, 130, 10, 170, 130, 330);
  gr.addColorStop(0, 'rgba(255,170,70,0.14)'); gr.addColorStop(1, 'rgba(255,170,70,0)');
  a[1].fillStyle = gr; a[1].fillRect(0, 0, W, H);
  lightImg = a[0];
  // CRT: 走査線と画面隅の暗がり
  a = mk(1, 2); a[1].fillStyle = 'rgba(0,0,0,0.2)'; a[1].fillRect(0, 1, 1, 1);
  scanPat = g.createPattern(a[0], 'repeat');
  a = mk(MAP.w, MAP.h);
  gr = a[1].createRadialGradient(MAP.w / 2, MAP.h / 2, 90, MAP.w / 2, MAP.h / 2, 215);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.5)');
  a[1].fillStyle = gr; a[1].fillRect(0, 0, MAP.w, MAP.h);
  crtImg = a[0];
}
