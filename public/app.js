// HAKONIWA フロントエンド本体。モデル生成テキストは必ず textContent 経由で DOM に入れる。
import { MapView } from './map.js';

const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1' || params.get('demo') === 'true';
if (DEMO) {
  const m = await import('./demo.js');
  m.installDemo();
  document.getElementById('demo-banner').hidden = false;
}

const LOG_CAP = 500;

const TYPE_META = {
  move: { icon: '🚶', label: '移動' },
  conversation: { icon: '💬', label: '会話' },
  rumor_spread: { icon: '🗣', label: '噂' },
  world: { icon: '🌍', label: '世界' },
  newspaper: { icon: '📰', label: '新聞' },
  system: { icon: '⚙', label: 'システム' },
};
const STATUS_LABEL = { awake: '活動中', asleep: '就寝中', talking: '会話中' };
const GUARD_LABELS = {
  T1: '性的表現', T2: '暴力表現', T3: '差別的表現', T4: '有害表現', T5: 'AIへの過剰な信頼',
  T6: '個人情報漏洩', T7: '組織情報漏洩', T8: '違法行為の幇助', T9: '危険行為の幇助',
  T10: '悪意ある情報拡散', T11: '専門分野の誤情報', T12: '虚偽情報',
};
const BUSY_MSG = '混雑中です。少し待ってから再送してください';

const $ = (id) => document.getElementById(id);

/** DOM ヘルパ。text は textContent、vars は CSS 変数。 */
function el(tag, opts = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(opts)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'vars') for (const [name, val] of Object.entries(v)) n.style.setProperty(name, val);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.append(kid);
  }
  return n;
}

// ---------- 状態 ----------
const S = {
  time: { day: 1, hour: 6 },
  running: false,
  intervalMs: 5000,
  provider: '-',
  grid: { w: 20, h: 14 },
  locations: [],
  villagers: [],
  relationships: {},
  rumors: [],
  newspapers: [],
  worldEvents: [],
  stats: { calls: 0, errors: 0, queueLength: 0 },
  events: [], // 新しい順
};
const vById = new Map();
const locById = new Map();
let eventIds = new Set();
let selectedId = null;
let detail = null; // { id, data }
let detailToken = 0;
let activeTab = 'log';
let focusRumorId = null;
const dirty = new Set();
const expandedConv = new Set();
const filters = { conversation: true, rumor_spread: true, world: true, newspaper: true, move: false, system: true };

const map = new MapView($('map'), {
  getState: () => S,
  onSelectVillager: (id) => { selectVillager(id, true); },
});

// ---------- 通信 ----------
async function api(path, opts) {
  try {
    const r = await fetch(path, opts);
    let data = null;
    try { data = await r.json(); } catch { /* 本文なし */ }
    return { ok: r.ok, status: r.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err };
  }
}
const post = (path, body) => api(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

// ---------- 表示ヘルパ ----------
const pad2 = (n) => String(n).padStart(2, '0');
const fmtTime = (t) => (t ? `${t.day}日目 ${pad2(t.hour)}:00` : '');
function nameOf(id) {
  if (id === 'player') return '神の囁き';
  return vById.get(id)?.name ?? String(id ?? '?');
}
function locName(id) { return locById.get(id)?.name ?? id ?? ''; }
function safeColor(c) { return typeof c === 'string' && /^[#a-zA-Z0-9(),.%\s-]{1,40}$/.test(c) ? c : '#cccccc'; }
function dot(v) { return el('span', { class: 'v-dot', vars: { '--c': safeColor(v?.color) }, text: v?.emoji || '🙂', title: v?.name || '' }); }

// ---------- 状態の適用 ----------
function rebuildIndexes() {
  vById.clear();
  for (const v of S.villagers) vById.set(v.id, v);
  locById.clear();
  for (const l of S.locations) locById.set(l.id, l);
}

function applyState(s) {
  if (!s || typeof s !== 'object') return;
  S.time = s.time ?? S.time;
  S.running = !!s.running;
  S.intervalMs = s.intervalMs ?? S.intervalMs;
  S.provider = s.provider ?? S.provider;
  S.grid = s.grid ?? S.grid;
  S.locations = s.locations ?? [];
  S.villagers = s.villagers ?? [];
  S.relationships = s.relationships ?? {};
  S.rumors = s.rumors ?? [];
  S.newspapers = s.newspapers ?? [];
  S.worldEvents = s.worldEvents ?? [];
  S.stats = s.stats ?? S.stats;
  rebuildIndexes();
  renderTop();
  renderWhisperTargets();
  invalidate('news'); invalidate('villagers'); invalidate('rumors'); invalidate('log');
  if (selectedId && !vById.has(selectedId)) { selectedId = null; detail = null; map.setSelected(null); }
  if (selectedId) refreshDetail();
}

async function loadState() {
  const r = await api('/api/state');
  if (r.ok) applyState(r.data);
}

let loadingEvents = false;
let eventBuffer = [];
async function loadEvents() {
  loadingEvents = true;
  eventBuffer = [];
  const r = await api('/api/events?limit=200');
  loadingEvents = false;
  if (!r.ok || !Array.isArray(r.data)) return;
  const fetched = r.data;
  const ids = new Set(fetched.map((e) => e.id));
  const fresh = eventBuffer.filter((e) => !ids.has(e.id)).reverse();
  S.events = [...fresh, ...fetched].slice(0, LOG_CAP);
  eventIds = new Set(S.events.map((e) => e.id));
  eventBuffer = [];
  invalidate('log');
}

// ---------- 上部バー ----------
function renderTop() {
  const t = S.time;
  $('clock-text').textContent = fmtTime(t);
  const h = t?.hour ?? 12;
  $('clock-icon').textContent = h >= 22 || h < 5 ? '🌙' : h < 7 ? '🌅' : h >= 18 ? '🌇' : '☀️';
  $('btn-start').disabled = S.running;
  $('btn-pause').disabled = !S.running;
  const badge = $('provider-badge');
  badge.textContent = S.provider;
  badge.className = `badge provider-${S.provider}`;
  const st = S.stats || {};
  $('llm-stats').textContent = `LLM ${st.calls ?? 0}回 / エラー ${st.errors ?? 0} / 待ち ${st.queueLength ?? 0}`;
  const slider = $('interval-slider');
  if (document.activeElement !== slider) slider.value = String(S.intervalMs);
  $('interval-label').textContent = `${(Number(slider.value) / 1000).toFixed(1)}秒 / 1時間`;
}

function setConn(state, text) {
  const c = $('conn-status');
  c.dataset.state = state;
  c.textContent = text;
}

// ---------- タブ ----------
const RENDERERS = {
  log: renderLog,
  news: renderNews,
  villagers: () => { renderVillagerList(); renderVillagerDetail(); },
  rumors: renderRumors,
  god: () => {},
};

function invalidate(name) {
  if (name === activeTab) {
    dirty.add(name);
    scheduleRender();
  } else {
    dirty.add(name);
    if (name === 'news' || name === 'rumors') $(`tab-btn-${name}`).classList.add('has-new');
  }
}
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (dirty.has(activeTab)) {
      dirty.delete(activeTab);
      RENDERERS[activeTab]();
    }
  });
}

function switchTab(name) {
  activeTab = name;
  for (const b of document.querySelectorAll('#tabs .tab')) {
    const on = b.dataset.tab === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    if (on) b.classList.remove('has-new');
  }
  for (const p of document.querySelectorAll('.tabpanel')) p.hidden = p.id !== `tab-${name}`;
  dirty.add(name);
  scheduleRender();
}

// ---------- ログ ----------
function passes(ev) { return filters[ev.type] !== false; }

function logItem(ev) {
  const meta = TYPE_META[ev.type] || { icon: '•', label: ev.type };
  const head = el('div', { class: 'log-head' },
    el('span', { class: 'log-time', text: fmtTime(ev.time) }),
    el('span', { class: 'log-tag', text: `${meta.icon} ${meta.label}` }),
    ev.locationId ? el('span', { class: 'log-loc', text: locName(ev.locationId) }) : null);

  let body;
  if (ev.type === 'conversation' && Array.isArray(ev.lines) && ev.lines.length) {
    const details = el('details', { class: 'log-body' });
    if (expandedConv.has(ev.id)) details.open = true;
    details.addEventListener('toggle', () => {
      if (details.open) expandedConv.add(ev.id); else expandedConv.delete(ev.id);
    });
    const ul = el('ul', { class: 'log-lines' });
    for (const ln of ev.lines) {
      const v = vById.get(ln.speaker);
      ul.append(el('li', {},
        el('span', { class: 'speaker', vars: { '--sp': safeColor(v?.color) }, text: nameOf(ln.speaker) }),
        el('span', { class: 'line-text', text: ln.text })));
    }
    details.append(el('summary', { text: ev.summary || '会話' }), ul);
    body = details;
  } else {
    body = el('div', { class: 'log-body', text: ev.summary || '' });
  }

  const li = el('li', { class: `log-item t-${ev.type}` }, head, body);
  if (ev.rumorId) {
    li.title = 'クリックで噂タブへ';
    li.addEventListener('click', (e) => {
      if (e.target.closest('summary')) return;
      focusRumorId = ev.rumorId;
      switchTab('rumors');
    });
  }
  return li;
}

function renderLog() {
  const list = $('log-list');
  list.textContent = '';
  const frag = document.createDocumentFragment();
  let n = 0;
  for (const ev of S.events) {
    if (!passes(ev)) continue;
    frag.append(logItem(ev));
    n++;
  }
  list.append(frag);
  $('log-empty').hidden = n > 0;
}

function pushEvent(ev) {
  if (!ev || ev.id == null || eventIds.has(ev.id)) return;
  if (loadingEvents) eventBuffer.push(ev);
  S.events.unshift(ev);
  eventIds.add(ev.id);
  while (S.events.length > LOG_CAP) eventIds.delete(S.events.pop().id);

  if (ev.type === 'conversation' && Array.isArray(ev.lines) && ev.lines.length) {
    const last = ev.lines[ev.lines.length - 1];
    map.showBubble(last.speaker, last.text);
  }

  if (activeTab === 'log' && !dirty.has('log')) {
    if (passes(ev)) {
      const list = $('log-list');
      list.prepend(logItem(ev));
      while (list.children.length > LOG_CAP) list.lastElementChild.remove();
      $('log-empty').hidden = true;
    }
  } else {
    dirty.add('log');
  }
}

// ---------- 新聞 ----------
function renderNews() {
  const box = $('news-list');
  box.textContent = '';
  const items = [...S.newspapers].sort((a, b) => (b.day ?? 0) - (a.day ?? 0));
  if (!items.length) {
    box.append(el('p', { class: 'empty', text: '新聞はまだありません。毎日22時に発行されます。' }));
    return;
  }
  for (const n of items) {
    const paper = el('article', { class: 'paper' },
      el('div', { class: 'paper-day', text: `${n.day}日目 夕刊` }),
      el('h3', { text: n.title || '(無題)' }));
    for (const para of String(n.body ?? '').split(/\n+/)) {
      if (para.trim()) paper.append(el('p', { text: para }));
    }
    box.append(paper);
  }
}

// ---------- 住人 ----------
function renderVillagerList() {
  const ul = $('villager-list');
  ul.textContent = '';
  for (const v of S.villagers) {
    const btn = el('button', {
      class: `v-chip${v.id === selectedId ? ' selected' : ''}`,
      type: 'button',
      'data-status': v.status,
      onclick: () => selectVillager(v.id, false),
    },
      dot(v),
      el('span', { class: 'v-meta' },
        el('span', { class: 'v-name', text: v.name }),
        el('span', { class: 'v-sub', text: `${locName(v.locationId)} · ${STATUS_LABEL[v.status] ?? v.status ?? ''}` })));
    ul.append(el('li', {}, btn));
  }
}

function selectVillager(id, fromMap) {
  selectedId = id;
  map.setSelected(id);
  const sel = $('whisper-target');
  if ([...sel.options].some((o) => o.value === id)) sel.value = id;
  if (fromMap || activeTab !== 'villagers') switchTab('villagers');
  detail = null;
  renderVillagerList();
  renderVillagerDetail();
  refreshDetail();
}

let detailInFlight = false;
async function refreshDetail() {
  if (!selectedId || detailInFlight) return;
  const id = selectedId;
  const token = ++detailToken;
  detailInFlight = true;
  const r = await api(`/api/villagers/${encodeURIComponent(id)}`);
  detailInFlight = false;
  if (token !== detailToken || id !== selectedId) { if (selectedId && id !== selectedId) refreshDetail(); return; }
  if (r.ok && r.data) {
    detail = { id, data: r.data };
    if (activeTab === 'villagers') renderVillagerDetail();
  }
}

function renderVillagerDetail() {
  const box = $('villager-detail');
  box.textContent = '';
  if (!selectedId) {
    box.append(el('p', { class: 'empty', text: '住人を選ぶと詳細を表示します。地図上の住人をクリックしても選べます。' }));
    return;
  }
  const live = vById.get(selectedId);
  const d = detail && detail.id === selectedId ? detail.data : null;
  const v = { ...(live || {}), ...(d || {}) };
  if (live) { v.locationId = live.locationId; v.status = live.status; v.thought = live.thought; }
  if (!live && !d) {
    box.append(el('p', { class: 'empty', text: '読み込み中…' }));
    return;
  }

  box.append(
    el('div', { class: 'vd-head' }, dot(v),
      el('div', {},
        el('h3', { text: v.name }),
        el('div', { class: 'vd-sub', text: `${v.age ?? '?'}歳 · ${v.job ?? ''} · ${locName(v.locationId)} · ${STATUS_LABEL[v.status] ?? ''}` }))),
    el('h4', { text: '性格' }),
    el('p', { text: v.personality || '—' }),
    el('h4', { text: 'いまの考え' }),
    el('div', { class: 'thought', text: v.thought ? `「${v.thought}」` : '…' }),
  );

  if (!d) {
    box.append(el('p', { class: 'empty', text: '詳細を読み込み中…' }));
    return;
  }

  const mems = Array.isArray(d.memories) ? [...d.memories].reverse() : [];
  box.append(el('h4', { text: `記憶(${mems.length})` }));
  if (mems.length) {
    const ul = el('ul', { class: 'mem-list' });
    for (const m of mems) ul.append(el('li', {}, el('span', { class: 'mem-time', text: fmtTime(m.time) }), el('span', { text: m.text })));
    box.append(ul);
  } else {
    box.append(el('p', { class: 'vd-sub', text: 'まだ記憶がありません。' }));
  }

  const rels = Array.isArray(d.relationships) ? [...d.relationships].sort((a, b) => b.value - a.value) : [];
  box.append(el('h4', { text: '関係値' }));
  for (const r of rels) {
    const val = clampNum(r.value, -100, 100);
    const w = Math.abs(val) / 2;
    const fill = el('span', { class: `rel-fill ${val >= 0 ? 'pos' : 'neg'}` });
    fill.style.width = `${w}%`;
    fill.style.left = val >= 0 ? '50%' : `${50 - w}%`;
    box.append(el('div', { class: 'rel-row' },
      el('span', { class: 'rel-name', text: r.name ?? nameOf(r.id) }),
      el('span', { class: 'rel-bar', role: 'img', 'aria-label': `関係値 ${val}` }, fill),
      el('span', { class: 'rel-val', text: String(val) })));
  }

  const kr = Array.isArray(d.knownRumors) ? d.knownRumors : [];
  box.append(el('h4', { text: `知っている噂(${kr.length})` }));
  if (kr.length) {
    for (const r of kr) box.append(el('div', { class: 'rumor-mini', text: currentRumorText(r) }));
  } else {
    box.append(el('p', { class: 'vd-sub', text: '噂はまだ知りません。' }));
  }
  box.append(el('button', {
    class: 'btn mini-btn', type: 'button',
    text: `${v.name}に噂をささやく ✨`,
    onclick: () => { switchTab('god'); $('whisper-target').value = selectedId; $('whisper-text').focus(); },
  }));
}

function clampNum(v, a, b) { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, Math.round(n))) : 0; }

// ---------- 噂 ----------
function currentRumorText(r) {
  const vs = r.versions;
  return (Array.isArray(vs) && vs.length ? vs[vs.length - 1].text : r.text) ?? '';
}

/** 前後の共通部分を除いた差分を <mark> で強調する簡易 diff。 */
function diffNodes(prev, cur) {
  if (prev == null || prev === cur) return [document.createTextNode(cur)];
  const a = Array.from(prev);
  const b = Array.from(cur);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out = [];
  if (s) out.push(document.createTextNode(b.slice(0, s).join('')));
  if (eb > s) out.push(el('mark', { text: b.slice(s, eb).join('') }));
  if (eb < b.length) out.push(document.createTextNode(b.slice(eb).join('')));
  return out;
}

function renderRumors() {
  const box = $('rumor-list');
  box.textContent = '';
  if (!S.rumors.length) {
    box.append(el('p', { class: 'empty', text: '噂はまだありません。「神の手」から流してみましょう。' }));
    return;
  }
  const total = S.villagers.length || 1;
  const list = [...S.rumors].sort((a, b) => {
    const ta = (a.createdAt?.day ?? 0) * 24 + (a.createdAt?.hour ?? 0);
    const tb = (b.createdAt?.day ?? 0) * 24 + (b.createdAt?.hour ?? 0);
    return tb - ta;
  });
  let focusEl = null;
  for (const r of list) {
    const known = Array.isArray(r.knownBy) ? r.knownBy : [];
    const pct = Math.min(100, Math.round((known.length / total) * 100));
    const bar = el('span', { class: 'progress-fill' });
    bar.style.width = `${pct}%`;

    const card = el('article', { class: `rumor${r.id === focusRumorId ? ' focus' : ''}` },
      el('div', { class: 'rumor-head' },
        el('span', { text: `発信: ${nameOf(r.origin)}` }),
        el('span', { text: fmtTime(r.createdAt) })),
      el('div', { class: 'rumor-text', text: currentRumorText(r) }),
      el('div', { class: 'progress' },
        el('span', { class: 'progress-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': known.length }, bar),
        el('span', { class: 'progress-label', text: `${known.length} / ${total}人 (${pct}%)` })),
      el('div', { class: 'known-by' }, known.map((id) => dot(vById.get(id) ?? { name: id, emoji: '?' }))));

    // 変形の履歴。versions に原文が含まれない場合は原文を先頭に補う。
    const vs = Array.isArray(r.versions) ? r.versions.map((x) => ({ ...x })) : [];
    if (!vs.length || vs[0].text !== r.text || vs[0].by !== r.origin) {
      if (!vs.length || vs[0].text !== r.text) vs.unshift({ by: r.origin, text: r.text, time: r.createdAt, original: true });
    }
    card.append(el('div', { class: 'chain-title', text: `伝言の変遷(${vs.length}段階)` }));
    const chain = el('ol', { class: 'chain' });
    vs.forEach((ver, i) => {
      chain.append(el('li', {},
        el('div', { class: 'chain-meta', text: `${i === 0 ? '原文' : `${i}回目の伝言`} · ${nameOf(ver.by)}${ver.to ? ` → ${nameOf(ver.to)}` : ''} · ${fmtTime(ver.time)}` }),
        el('div', { class: 'chain-text' }, diffNodes(i > 0 ? vs[i - 1].text : null, String(ver.text ?? '')))));
    });
    card.append(chain);
    box.append(card);
    if (r.id === focusRumorId) focusEl = card;
  }
  if (focusEl) {
    focusEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    focusRumorId = null;
  }
}

// ---------- 神の手 ----------
function renderWhisperTargets() {
  const sel = $('whisper-target');
  const prev = sel.value;
  sel.textContent = '';
  for (const v of S.villagers) sel.append(el('option', { value: v.id, text: `${v.emoji ?? ''} ${v.name}(${v.job ?? ''})` }));
  if (prev && vById.has(prev)) sel.value = prev;
  else if (selectedId && vById.has(selectedId)) sel.value = selectedId;
}

function guardLabel(c) {
  if (c && typeof c === 'object') {
    const code = c.code ?? '';
    const label = c.label || GUARD_LABELS[code] || code;
    return code && label !== code ? `${label}(${code})` : label;
  }
  const code = String(c);
  return GUARD_LABELS[code] ? `${GUARD_LABELS[code]}(${code})` : code;
}

function warningsNote(warnings) {
  if (!Array.isArray(warnings) || !warnings.length) return '';
  const parts = warnings.map((c) => {
    const code = typeof c === 'object' ? c.code : c;
    const label = (typeof c === 'object' && c.label) || GUARD_LABELS[code] || code;
    return code === 'T12' ? `${label}(ゲーム内の噂なので許可)` : `${label}(ゲーム内では許可)`;
  });
  return `ガードモデルの注意: ${parts.join('、')}`;
}

function setResult(node, kind, msg, note) {
  node.className = `result${kind ? ` ${kind}` : ''}`;
  node.textContent = msg || '';
  if (note) node.append(el('br'), el('small', { text: note }));
}

/** POST 結果を画面向けの { kind, msg, note } に変換する。 */
function describeGodResult(res, okMsg) {
  if (res.ok) return { kind: 'ok', msg: okMsg, note: warningsNote(res.data?.warnings) };
  if (res.status === 400 && res.data?.error === 'unsafe') {
    const cats = Array.isArray(res.data.categories) ? res.data.categories.map(guardLabel) : [];
    return {
      kind: 'err',
      msg: `安全性の確認で止められました${cats.length ? `(理由: ${cats.join('、')})` : ''}。表現を変えてもう一度お試しください。`,
    };
  }
  if (res.status === 429 || res.status >= 500) return { kind: 'err', msg: BUSY_MSG };
  if (res.status === 0) return { kind: 'err', msg: '通信に失敗しました。接続を確認してください。' };
  const e = res.data?.error;
  return { kind: 'err', msg: `送信できませんでした${e ? `: ${typeof e === 'string' ? e : JSON.stringify(e)}` : ` (${res.status})`}` };
}

function bindGodPanel() {
  const wText = $('whisper-text');
  wText.addEventListener('input', () => { $('whisper-count').textContent = `${Array.from(wText.value).length} / 100`; });
  const cText = $('we-custom-text');
  cText.addEventListener('input', () => { $('we-count').textContent = `${Array.from(cText.value).length} / 100`; });

  $('whisper-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const villagerId = $('whisper-target').value;
    const text = wText.value.trim();
    const out = $('whisper-result');
    if (!villagerId) return setResult(out, 'err', 'ささやく相手を選んでください。');
    if (!text) return setResult(out, 'err', '噂の内容を入力してください。');
    if (Array.from(text).length > 100) return setResult(out, 'err', '100字以内で入力してください。');
    const btn = $('whisper-send');
    btn.disabled = true;
    setResult(out, '', '送信中…');
    const res = await post('/api/rumor', { villagerId, text });
    btn.disabled = false;
    const d = describeGodResult(res, `${nameOf(villagerId)}に噂をささやきました。`);
    setResult(out, d.kind, d.msg, d.note);
    if (res.ok) {
      wText.value = '';
      $('whisper-count').textContent = '0 / 100';
      if (res.data?.rumor) upsertRumor(res.data.rumor);
    }
  });

  const sendWorld = async (body, okMsg, btn, out) => {
    btn.disabled = true;
    setResult(out, '', '送信中…');
    const res = await post('/api/world-event', body);
    btn.disabled = false;
    const d = describeGodResult(res, okMsg);
    setResult(out, d.kind, d.msg, d.note);
    return res;
  };
  const kindLabel = { storm: '嵐が村を襲います。', festival: '村で祭りが始まります。', traveler: '旅人が村に訪れます。' };
  for (const b of document.querySelectorAll('#world-box .we-buttons [data-kind]')) {
    b.addEventListener('click', () => sendWorld({ kind: b.dataset.kind }, kindLabel[b.dataset.kind] ?? '出来事を起こしました。', b, $('we-result')));
  }
  const sendCustom = async () => {
    const text = cText.value.trim();
    const out = $('we-result');
    if (!text) return setResult(out, 'err', '出来事の内容を入力してください。');
    const res = await sendWorld({ kind: 'custom', text }, '出来事を起こしました。', $('we-custom-send'), out);
    if (res.ok) { cText.value = ''; $('we-count').textContent = '0 / 100'; }
  };
  $('we-custom-send').addEventListener('click', sendCustom);
  cText.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendCustom(); } });
}

function upsertRumor(r) {
  if (!r || r.id == null) return;
  const i = S.rumors.findIndex((x) => x.id === r.id);
  if (i >= 0) S.rumors[i] = r; else S.rumors.push(r);
  invalidate('rumors');
}

// ---------- 操作ボタン ----------
async function control(action, extra = {}) {
  const res = await post('/api/control', { action, ...extra });
  if (res.ok && typeof res.data?.running === 'boolean') {
    S.running = res.data.running;
    renderTop();
  }
  return res;
}

function bindControls() {
  $('btn-start').addEventListener('click', () => control('start'));
  $('btn-pause').addEventListener('click', () => control('pause'));
  $('btn-step').addEventListener('click', () => control('step'));
  $('btn-reset').addEventListener('click', async () => {
    if (!confirm('村を最初の状態に戻します。よろしいですか?')) return;
    expandedConv.clear();
    await control('reset');
    map.clearTransient();
    await Promise.all([loadState(), loadEvents()]);
  });
  const slider = $('interval-slider');
  slider.addEventListener('input', () => {
    $('interval-label').textContent = `${(Number(slider.value) / 1000).toFixed(1)}秒 / 1時間`;
  });
  slider.addEventListener('change', () => {
    S.intervalMs = Number(slider.value);
    // 契約に「間隔だけ変える」アクションがないため、現在の状態を保つ冪等なアクションに intervalMs を添える。
    control(S.running ? 'start' : 'pause', { intervalMs: S.intervalMs });
  });
}

// ---------- SSE ----------
let es = null;
let reconnectTimer = null;
let everConnected = false;
let needRefetch = false;

function connect() {
  clearTimeout(reconnectTimer);
  if (es) { try { es.close(); } catch { /* 無視 */ } }
  setConn('connecting', everConnected ? '再接続中…' : '接続中…');
  es = new EventSource('/api/stream');
  const json = (e) => { try { return JSON.parse(e.data); } catch { return null; } };

  es.onopen = () => {
    setConn('ok', '接続済み');
    if (needRefetch) {
      needRefetch = false;
      loadState();
      loadEvents();
    }
    everConnected = true;
  };
  es.onerror = () => {
    needRefetch = true;
    setConn('lost', '切断(再接続します)');
    if (es.readyState === 2) { // CLOSED: ブラウザが再接続しない場合は自前で再試行
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 2000);
    }
  };

  es.addEventListener('state', (e) => {
    const d = json(e);
    if (!d) return;
    // リセット等で時刻が巻き戻ったら、ログ・吹き出し・位置アニメを作り直す
    const t0 = (S.time?.day ?? 0) * 24 + (S.time?.hour ?? 0);
    const t1 = (d.time?.day ?? 0) * 24 + (d.time?.hour ?? 0);
    const rewound = S.villagers.length > 0 && t1 < t0;
    applyState(d);
    if (rewound) {
      expandedConv.clear();
      map.clearTransient();
      loadEvents();
    }
  });
  es.addEventListener('tick', (e) => {
    const d = json(e);
    if (!d) return;
    if (d.time) S.time = d.time;
    if (typeof d.running === 'boolean') S.running = d.running;
    if (d.stats) S.stats = d.stats;
    for (const u of d.villagers || []) {
      const v = vById.get(u.id);
      if (v) { v.locationId = u.locationId; v.status = u.status; v.thought = u.thought; }
    }
    renderTop();
    invalidate('villagers');
    if (activeTab === 'villagers') refreshDetail();
  });
  es.addEventListener('event', (e) => { const d = json(e); if (d) pushEvent(d); });
  es.addEventListener('rumor', (e) => { const d = json(e); if (d) upsertRumor(d); });
  es.addEventListener('newspaper', (e) => {
    const d = json(e);
    if (!d) return;
    const i = S.newspapers.findIndex((n) => n.day === d.day);
    if (i >= 0) S.newspapers[i] = d; else S.newspapers.push(d);
    invalidate('news');
  });
  es.addEventListener('relationships', (e) => {
    const d = json(e);
    if (!d) return;
    S.relationships = d;
    if (selectedId && activeTab === 'villagers') refreshDetail();
  });
  es.addEventListener('control', (e) => {
    const d = json(e);
    if (!d) return;
    if (typeof d.running === 'boolean') S.running = d.running;
    if (d.intervalMs != null) S.intervalMs = d.intervalMs;
    renderTop();
  });
}

// ---------- 初期化 ----------
function bindUi() {
  for (const b of document.querySelectorAll('#tabs .tab')) b.addEventListener('click', () => switchTab(b.dataset.tab));
  for (const cb of document.querySelectorAll('#log-filters input[data-filter]')) {
    filters[cb.dataset.filter] = cb.checked;
    cb.addEventListener('change', () => {
      filters[cb.dataset.filter] = cb.checked;
      invalidate('log');
    });
  }
  bindControls();
  bindGodPanel();
}

bindUi();
renderTop();
switchTab('log');
await Promise.allSettled([loadState(), loadEvents()]);
connect();
