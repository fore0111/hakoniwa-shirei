// 開発用デモ。?demo=1 で有効化。fetch と EventSource をブラウザ内の模擬実装に差し替える。
// サーバ(契約: docs/CONTRACT.md)と同じ形の JSON を返すので、app.js 側は本物との区別なく動く。
//
// 動作確認用トリガー(噂 / 自由記述の入力に含める):
//   「死ね」「殺」 → 400 unsafe T2 暴力表現   / 「住所」「電話番号」 → 400 unsafe T6 個人情報漏洩
//   「嘘」「デマ」 → 成功 + warnings ['T12']    / 「429」 → 429 混雑
// コンソールから window.__demo.dropStream() で SSE 切断→再接続を試せる。

const GUARD = {
  T1: '性的表現', T2: '暴力表現', T3: '差別的表現', T4: '有害表現', T5: 'AIへの過剰な信頼',
  T6: '個人情報漏洩', T7: '組織情報漏洩', T8: '違法行為の幇助', T9: '危険行為の幇助',
  T10: '悪意ある情報拡散', T11: '専門分野の誤情報', T12: '虚偽情報',
};

const LOCATIONS = [
  { id: 'bakery', name: 'パン屋', emoji: '🥖', kind: 'bakery', x: 1, y: 1, w: 4, h: 3 },
  { id: 'well', name: '井戸', emoji: '🪣', kind: 'well', x: 6, y: 1, w: 3, h: 3 },
  { id: 'tavern', name: '酒場', emoji: '🍺', kind: 'tavern', x: 10, y: 1, w: 4, h: 3 },
  { id: 'smithy', name: '鍛冶屋', emoji: '🔨', kind: 'smithy', x: 15, y: 1, w: 4, h: 3 },
  { id: 'field', name: '畑', emoji: '🌾', kind: 'field', x: 1, y: 5, w: 5, h: 4 },
  { id: 'plaza', name: '広場', emoji: '⛲', kind: 'plaza', x: 7, y: 5, w: 6, h: 3 },
  { id: 'shrine', name: '神社', emoji: '⛩️', kind: 'shrine', x: 14, y: 5, w: 5, h: 4 },
  { id: 'clinic', name: '診療所', emoji: '🏥', kind: 'clinic', x: 1, y: 10, w: 4, h: 3 },
  { id: 'housing', name: '住宅地', emoji: '🏘️', kind: 'housing', x: 6, y: 9, w: 8, h: 4 },
];

const VILLAGERS = [
  ['v01', 'さくら', 24, 'パン職人', '明るくて世話焼き', '🌸', '#f7b6c2', 'bakery'],
  ['v02', '源さん', 68, '隠居', '昔話が好きな頑固者', '👴', '#c9b79c', 'well'],
  ['v03', 'たろう', 31, '鍛冶屋', '無口だが仲間思い', '🔨', '#b7c4d1', 'smithy'],
  ['v04', 'はなこ', 45, '酒場の主人', '噂話に目がない', '🍶', '#f3c98b', 'tavern'],
  ['v05', 'けんじ', 52, '農夫', '働き者で天気に詳しい', '🌾', '#cfe0a0', 'field'],
  ['v06', 'みお', 19, '神社の巫女', '真面目で少し怖がり', '🎐', '#d9c5f0', 'shrine'],
  ['v07', 'ごろう', 58, '医者', '穏やかで博識', '🩺', '#b8e0d2', 'clinic'],
  ['v08', 'ゆき', 9, '子ども', '好奇心旺盛ないたずらっ子', '🧒', '#ffe08a', 'plaza'],
  ['v09', 'そうた', 27, '見習い鍛冶', 'おっちょこちょい', '⚒️', '#e6b8a2', 'smithy'],
  ['v10', 'おりん', 36, '井戸端の語り部', '話を盛りがち', '🗣️', '#f0a8a0', 'well'],
].map(([id, name, age, job, personality, emoji, color, workId]) => ({
  id, name, age, job, personality, emoji, color, homeId: 'housing', workId,
  locationId: 'housing', status: 'asleep', thought: 'ぐっすり眠っている', memories: [],
}));

const OPENERS = ['こんにちは、{b}さん。', 'やあ{b}、元気かい?', 'おや、{b}さん。ちょうどよかった。', '{b}さん、お疲れさまです。'];
const REPLIES = ['ええ、おかげさまで。', 'まあまあですよ。', 'あら、{a}さん。今日はいい日ですね。', '聞いてくださいよ、{a}さん。'];
const TOPICS = [
  '最近、畑の調子はどうですか?', 'パンの焼ける匂いがしてきましたね。', '夜は少し冷えるようになりました。',
  '神社の掃除を手伝ってくれませんか。', '井戸の水がいつもより澄んでいる気がします。', '今度の祭りが楽しみですね。',
];
const CLOSERS = ['それじゃ、また。', 'そろそろ行かなくちゃ。', 'また話しましょう。', '気をつけてね。'];
const SUBS = [['らしい', 'って噂'], ['大きな', 'とても大きな'], ['見た', '見かけた'], ['昨夜', '夜中'], ['光る', 'ぴかぴか光る'], ['人がいる', '人が何人もいる']];
const SUFFIX = ['…と聞きました', '…らしいですよ', '…とか?', '、たぶん本当です'];
const THOUGHTS = {
  housing: 'うちが一番落ち着く', bakery: 'いい匂いだなあ', well: '水汲みのついでにおしゃべり', tavern: '一杯やりたい気分',
  smithy: 'カンカン、いい音だ', field: '作物の具合が気になる', plaza: '誰かいないかな', shrine: '静かで気持ちが落ち着く', clinic: '体の調子はどうだろう',
};

function createSim() {
  const rnd = Math.random;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const fill = (s, a, b) => s.replaceAll('{a}', a).replaceAll('{b}', b);

  const sim = {
    time: { day: 1, hour: 6 }, running: false, intervalMs: 2500, provider: 'mock',
    villagers: [], relationships: {}, rumors: [], newspapers: [], worldEvents: [], events: [],
    stats: { calls: 0, errors: 0, queueLength: 0 },
    seq: 0, timer: null, clients: new Set(), dayEvents: [],
  };

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const byId = (id) => sim.villagers.find((v) => v.id === id);

  function init() {
    sim.time = { day: 1, hour: 6 };
    sim.villagers = clone(VILLAGERS);
    sim.rumors = []; sim.newspapers = []; sim.worldEvents = []; sim.events = []; sim.dayEvents = [];
    sim.stats = { calls: 0, errors: 0, queueLength: 0 };
    sim.seq = 0;
    sim.relationships = {};
    for (const a of sim.villagers) {
      sim.relationships[a.id] = {};
      for (const b of sim.villagers) if (a.id !== b.id) sim.relationships[a.id][b.id] = Math.floor(rnd() * 50) - 10;
    }
    for (const v of sim.villagers) { v.status = 'awake'; v.locationId = v.homeId; v.thought = '朝だ、起きなきゃ'; }
  }

  function emit(type, data) {
    for (const c of sim.clients) c.dispatch(type, data);
  }

  function snapshot() {
    return clone({
      time: sim.time, running: sim.running, intervalMs: sim.intervalMs, provider: sim.provider,
      grid: { w: 20, h: 14 }, locations: LOCATIONS,
      villagers: sim.villagers.map(({ memories, ...rest }) => rest),
      relationships: sim.relationships, rumors: sim.rumors, newspapers: sim.newspapers,
      worldEvents: sim.worldEvents, stats: sim.stats,
    });
  }

  function addEvent(partial) {
    const ev = { id: `e${++sim.seq}`, time: { ...sim.time }, actors: [], ...partial };
    sim.events.unshift(ev);
    if (sim.events.length > 1000) sim.events.length = 1000;
    sim.dayEvents.push(ev);
    emit('event', ev);
    return ev;
  }

  function remember(v, text) {
    v.memories.push({ time: { ...sim.time }, text });
    if (v.memories.length > 30) v.memories.shift();
  }

  function destination(v, h) {
    const r = rnd();
    if (h <= 6) return v.homeId;
    if (h <= 11) return r < 0.15 ? 'plaza' : v.workId;
    if (h <= 13) return pick(['plaza', 'tavern', v.workId]);
    if (h <= 17) return r < 0.2 ? pick(['well', 'plaza']) : v.workId;
    return pick(['tavern', 'plaza', 'shrine', 'well', v.homeId]);
  }

  function mutate(text) {
    const cand = SUBS.filter(([from]) => text.includes(from));
    if (cand.length && rnd() < 0.7) {
      const [from, to] = pick(cand);
      return text.replace(from, to);
    }
    if (Array.from(text).length < 90) return text + pick(SUFFIX);
    return text;
  }

  function writeNewspaper() {
    const lines = sim.dayEvents.filter((e) => e.type === 'conversation' || e.type === 'world' || e.type === 'rumor_spread').slice(-4);
    const body = lines.length
      ? `本日の村の様子をお伝えします。${lines.map((e) => e.summary).join(' ')} 明日も良い一日になりますように。`
      : '本日は穏やかな一日でした。村人たちはそれぞれの持ち場で静かに過ごしていたようです。';
    const paper = { day: sim.time.day, title: `村だより 第${sim.time.day}号`, body };
    sim.newspapers.push(paper);
    emit('newspaper', paper);
    addEvent({ type: 'newspaper', summary: `${paper.day}日目の新聞が発行された` });
    sim.dayEvents = [];
  }

  function converse(a, b, locationId) {
    const lines = [
      { speaker: a.id, text: fill(pick(OPENERS), a.name, b.name) },
      { speaker: b.id, text: fill(pick(REPLIES), a.name, b.name) },
    ];
    const known = sim.rumors.filter((r) => r.knownBy.includes(a.id) && !r.knownBy.includes(b.id));
    let passed = null;
    if (known.length && rnd() < 0.7) {
      const r = pick(known);
      const retold = mutate(r.versions.at(-1)?.text ?? r.text);
      lines.push({ speaker: a.id, text: `ここだけの話、「${retold}」だそうですよ。` });
      lines.push({ speaker: b.id, text: 'へえ、それは初耳です!' });
      passed = { rumor: r, retold };
    } else {
      lines.push({ speaker: a.id, text: pick(TOPICS) });
      lines.push({ speaker: b.id, text: pick(TOPICS) });
    }
    lines.push({ speaker: a.id, text: pick(CLOSERS) });
    sim.stats.calls++;
    const delta = Math.floor(rnd() * 11) - 3;
    sim.relationships[a.id][b.id] = Math.max(-100, Math.min(100, sim.relationships[a.id][b.id] + delta));
    sim.relationships[b.id][a.id] = Math.max(-100, Math.min(100, sim.relationships[b.id][a.id] + delta));
    const summary = passed
      ? `${a.name}が${b.name}に噂を伝えた`
      : `${a.name}と${b.name}が世間話をした`;
    addEvent({ type: 'conversation', locationId, actors: [a.id, b.id], summary, lines });
    remember(a, `${b.name}と${summary.includes('噂') ? '噂話をした' : '世間話をした'}`);
    remember(b, `${a.name}と${summary.includes('噂') ? '噂話をした' : '世間話をした'}`);
    if (passed) {
      const { rumor, retold } = passed;
      rumor.knownBy.push(b.id);
      rumor.versions.push({ by: a.id, to: b.id, text: retold, time: { ...sim.time } });
      remember(b, `${a.name}から「${retold}」という噂を聞いた`);
      addEvent({ type: 'rumor_spread', locationId, actors: [a.id, b.id], rumorId: rumor.id, summary: `噂が ${a.name} から ${b.name} へ伝わった` });
      emit('rumor', clone(rumor));
    }
    emit('relationships', sim.relationships);
  }

  function tickOnce() {
    // 時刻を進める。深夜(23〜4時)は早送りして 5 時へ。
    const advance = () => { sim.time.hour++; if (sim.time.hour >= 24) { sim.time.hour = 0; sim.time.day++; } };
    advance();
    while (sim.time.hour >= 23 || sim.time.hour < 5) advance();
    const h = sim.time.hour;

    if (h >= 22) {
      for (const v of sim.villagers) {
        const from = v.locationId;
        v.locationId = v.homeId; v.status = 'asleep'; v.thought = 'おやすみなさい…';
        if (from !== v.locationId) addEvent({ type: 'move', locationId: v.homeId, actors: [v.id], summary: `${v.name}が家に帰って眠った` });
      }
      writeNewspaper();
    } else {
      const talking = new Set();
      for (const v of sim.villagers) {
        const to = destination(v, h);
        if (to !== v.locationId) addEvent({ type: 'move', locationId: to, actors: [v.id], summary: `${v.name}が${LOCATIONS.find((l) => l.id === to).name}へ向かった` });
        v.locationId = to; v.status = 'awake'; v.thought = THOUGHTS[to] ?? '…';
        sim.stats.calls += 0;
      }
      sim.stats.calls++; // 行動決定バッチのつもり
      let convs = 0;
      const groups = new Map();
      for (const v of sim.villagers) { if (v.locationId === v.homeId && h < 7) continue; (groups.get(v.locationId) ?? groups.set(v.locationId, []).get(v.locationId)).push(v); }
      for (const [loc, list] of groups) {
        if (convs >= 3 || list.length < 2 || rnd() < 0.35) continue;
        const a = list.splice(Math.floor(rnd() * list.length), 1)[0];
        const b = list.splice(Math.floor(rnd() * list.length), 1)[0];
        converse(a, b, loc);
        talking.add(a.id); talking.add(b.id);
        convs++;
      }
      for (const v of sim.villagers) if (talking.has(v.id)) v.status = 'talking';
    }
    emit('tick', {
      time: sim.time, running: sim.running, stats: sim.stats,
      villagers: sim.villagers.map((v) => ({ id: v.id, locationId: v.locationId, status: v.status, thought: v.thought })),
    });
  }

  function schedule() {
    clearTimeout(sim.timer);
    if (!sim.running) return;
    sim.timer = setTimeout(() => { tickOnce(); schedule(); }, sim.intervalMs);
  }

  function guard(text) {
    if (/死ね|殺/.test(text)) return { unsafe: [{ code: 'T2', label: GUARD.T2 }] };
    if (/住所|電話番号/.test(text)) return { unsafe: [{ code: 'T6', label: GUARD.T6 }] };
    if (/嘘|デマ/.test(text)) return { warnings: ['T12'] };
    return {};
  }

  // ---- 疑似 REST ----
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

  async function route(method, path, query, body) {
    await new Promise((r) => setTimeout(r, 40 + rnd() * 80));
    if (method === 'GET' && path === '/api/state') return json(snapshot());
    if (method === 'GET' && path === '/api/events') return json(sim.events.slice(0, Number(query.get('limit') || 200)));
    let m;
    if (method === 'GET' && (m = path.match(/^\/api\/villagers\/(.+)$/))) {
      const v = byId(decodeURIComponent(m[1]));
      if (!v) return json({ error: 'not found' }, 404);
      const relationships = sim.villagers.filter((o) => o.id !== v.id)
        .map((o) => ({ id: o.id, name: o.name, value: sim.relationships[v.id][o.id] }));
      const knownRumors = clone(sim.rumors.filter((r) => r.knownBy.includes(v.id)));
      return json({ ...clone(v), relationships, knownRumors });
    }
    if (method === 'POST' && path === '/api/control') {
      if (typeof body.intervalMs === 'number') sim.intervalMs = Math.max(200, body.intervalMs);
      if (body.action === 'start') sim.running = true;
      else if (body.action === 'pause') sim.running = false;
      else if (body.action === 'step') tickOnce();
      else if (body.action === 'reset') { sim.running = false; init(); emit('state', snapshot()); }
      schedule();
      emit('control', { running: sim.running, intervalMs: sim.intervalMs });
      return json({ ok: true, running: sim.running });
    }
    if (method === 'POST' && path === '/api/rumor') {
      const text = String(body.text ?? '');
      const v = byId(body.villagerId);
      const len = Array.from(text).length;
      if (!v || len < 1 || len > 100) return json({ error: 'villagerId と 1〜100 字の text が必要です' }, 400);
      if (/429/.test(text)) return json({ error: 'rate limited' }, 429);
      const g = guard(text);
      if (g.unsafe) return json({ error: 'unsafe', categories: g.unsafe }, 400);
      const rumor = {
        id: `r${sim.rumors.length + 1}`, text, origin: 'player', createdAt: { ...sim.time },
        knownBy: [v.id], versions: [{ by: 'player', to: v.id, text, time: { ...sim.time } }],
      };
      sim.rumors.push(rumor);
      remember(v, `旅人から「${text}」という噂を聞いた`);
      emit('rumor', clone(rumor));
      addEvent({ type: 'rumor_spread', actors: [v.id], rumorId: rumor.id, summary: `旅人が${v.name}に噂を囁いた` });
      return json({ ok: true, rumor, ...(g.warnings ? { warnings: g.warnings } : {}) });
    }
    if (method === 'POST' && path === '/api/world-event') {
      const labels = { storm: '嵐が村を襲った', festival: '村で祭りが始まった', traveler: '旅人が村を訪れた' };
      let text;
      let warnings;
      if (body.kind === 'custom') {
        text = String(body.text ?? '').trim();
        if (!text || Array.from(text).length > 100) return json({ error: 'text は 1〜100 字で指定してください' }, 400);
        if (/429/.test(text)) return json({ error: 'rate limited' }, 429);
        const g = guard(text);
        if (g.unsafe) return json({ error: 'unsafe', categories: g.unsafe }, 400);
        warnings = g.warnings;
      } else if (labels[body.kind]) {
        text = labels[body.kind];
      } else {
        return json({ error: 'unknown kind' }, 400);
      }
      sim.worldEvents.push({ kind: body.kind, text, time: { ...sim.time } });
      for (const v of sim.villagers) remember(v, `出来事: ${text}`);
      addEvent({ type: 'world', actors: [], summary: text });
      return json({ ok: true, ...(warnings ? { warnings } : {}) });
    }
    return json({ error: 'not found' }, 404);
  }

  init();
  sim.running = true;
  schedule();
  return { sim, route, snapshot, init };
}

class FakeEventSource {
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    this.onopen = null;
    this.onerror = null;
    FakeEventSource.sim.clients.add(this);
    setTimeout(() => {
      if (this.readyState === 2) return;
      this.readyState = 1;
      this.onopen?.({ type: 'open' });
      this.dispatch('state', FakeEventSource.snapshot());
    }, 30);
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }

  dispatch(type, data) {
    if (this.readyState !== 1) return;
    const e = { type, data: JSON.stringify(data) };
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }

  close() {
    this.readyState = 2;
    FakeEventSource.sim.clients.delete(this);
  }
}

export function installDemo() {
  const demo = createSim();
  FakeEventSource.sim = demo.sim;
  FakeEventSource.snapshot = demo.snapshot;
  const realFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch { /* 無視 */ }
    return demo.route((init.method || 'GET').toUpperCase(), url.pathname, url.searchParams, body);
  };
  window.EventSource = FakeEventSource;

  window.__demo = {
    sim: demo.sim,
    /** SSE を切断し、2 秒後に再接続させる(再接続処理の確認用)。 */
    dropStream() {
      for (const c of [...demo.sim.clients]) { c.readyState = 2; demo.sim.clients.delete(c); c.onerror?.({ type: 'error' }); }
    },
  };
}
