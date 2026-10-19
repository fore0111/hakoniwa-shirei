// ライブ通報: ローカルサーバ(shirei-server)が /api/status で有効と答えたときだけ、LLM 生成の通報文を混ぜる。
// 勝敗・重症度・診療科の決定は従来のまま。差し替えるのは caller と text だけで、待たずに、無ければテンプレートのまま。
// Artifact 公開版や file:// では LIVE.on が false のままで、何も起きない。
const LIVE = { on: false, buf: {}, asking: {}, used: 0, kept: 0, model: '' };
const LIVE_CELLS = ['fire.severe', 'medical.severe', 'medical.mild', 'crash_injury.severe', 'crash_injury.mild', 'crash_property.mild', 'suspicious.severe', 'suspicious.mild', 'absurd'];
function liveCellOf(c) {
  if (c.type === 'prank') return c.prankKind === 'absurd' ? 'absurd' : null;
  const cell = `${c.type}.${c.sev}`;
  return LIVE_CELLS.includes(cell) ? cell : null;
}
function liveFetch(cell, n) {
  if (!LIVE.on || n <= 0 || LIVE.asking[cell]) return;
  LIVE.asking[cell] = true;
  const [type, sev] = cell.split('.');
  fetch(`/api/calls?type=${type}${sev ? `&sev=${sev}` : ''}&n=${Math.min(20, n)}`)
    .then(r => r.json())
    .then(j => { (LIVE.buf[cell] = LIVE.buf[cell] || []).push(...(j.items || [])); })
    .catch(() => {})
    .then(() => { LIVE.asking[cell] = false; });
}
// 朝の画面で、その晩の計画に出てくる型×重症度の分を先読みする。
function livePrefetch(plan) {
  if (!LIVE.on || !plan) return;
  const need = {};
  for (const c of plan) { const cell = liveCellOf(c); if (cell) need[cell] = (need[cell] || 0) + 1; }
  for (const cell of Object.keys(need)) liveFetch(cell, need[cell] - (LIVE.buf[cell] || []).length);
}
// 夜の開始時に、貯まっている分だけ差し替える。診療科が変わる文は使わない(計画の病院判定とずらさないため)。
function liveApply(plan) {
  LIVE.used = 0; LIVE.kept = 0;
  if (!LIVE.on || !plan) return;
  for (const c of plan) {
    const cell = liveCellOf(c);
    if (!cell) continue;
    const q = LIVE.buf[cell] || [];
    let hit = null;
    while (q.length && !hit) {
      const it = q.shift();
      if (it && it[1] && (!c.patient || c.dept === deptOf(c.type, it[1]))) hit = it;
    }
    if (!hit) { LIVE.kept++; continue; }
    if (c.caller !== '酔った男性') c.caller = hit[0];
    c.text = hit[1]; c.live = true; LIVE.used++;
  }
}
function drawLiveBadge() {
  if (!LIVE.on) return;
  const n = Object.values(LIVE.buf).reduce((a, q) => a + q.length, 0);
  const s = S.state === 'night' ? `LIVE ${LIVE.used}/${LIVE.used + LIVE.kept}` : `LIVE 貯${n}`;
  txt(s, 4, H - 10, C.dim, 8);
}
(function liveInit() {
  try {
    const l = window.location;
    if (!l || !/^https?:$/.test(l.protocol) || !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(l.hostname) || typeof fetch !== 'function') return;
    fetch('/api/status').then(r => r.json()).then(j => {
      if (!j || !j.live) return;
      LIVE.on = true; LIVE.model = j.model || '';
      for (const cell of LIVE_CELLS) liveFetch(cell, 3); // 最初の夜の分を温めておく
    }).catch(() => {});
  } catch (e) { /* ライブなしで続行 */ }
})();
