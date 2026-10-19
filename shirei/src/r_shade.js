// ---------- オーバーレイ ----------
function shade() { rect(0, 0, W, H, C.shade); }
function panel(x, y, w, h) { frame(x, y, w, h, '#10141d', '#5a4630'); rect(x, y + h, w, 2, '#07090d'); }
function prompt(y, s = 'クリック / Enter で進む') {
  if (Math.floor(performance.now() / 500) % 2 === 0) txt(s, W / 2, y, C.amber, 16, 'center');
  hit(0, 0, W, H, advance);
}
