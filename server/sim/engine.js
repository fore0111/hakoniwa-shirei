// シミュレーション本体。tick を進め、状態を持ち、イベントを発行する。
// LLM の出力は信用せず、すべて検証して、不正なら規則ベースで補う。止まらない・落ちないことを最優先にする。
import { EventEmitter } from 'node:events';
import { makeRng, pick } from '../rng.js';
import { withLabels } from '../llm/guard.js';
import {
  GRID,
  LOCATIONS,
  LOC_BY_ID,
  LOCATION_IDS,
  createInitialWorld,
  defaultDestination,
  isNight,
} from './world.js';
import { decidePrompt, conversePrompt, newspaperPrompt, RUMOR_MEMORY_PREFIX } from './prompts.js';
import { Store } from './store.js';

const MEMORY_LIMIT = 30;
const EVENT_BUFFER = 1000;
const SAVED_EVENTS = 300;
const NIGHT_TICK_MS = 150; // 夜の早送り時の待ち時間(LLM を呼ばないので短い)
const PAIR_COOLDOWN_HOURS = 3;
const TEXT_LIMIT = 100;

export class SimError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.name = 'SimError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) : t;
};
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- LLM 出力の検証(単体テストできるよう export) ----

const NAME_SUFFIX = /^(さん|ちゃん|くん|さま|様|が|は|に|と|の|を)/;
function mentionsName(text, name) {
  if (name.length >= 2) return text.includes(name);
  let i = text.indexOf(name);
  while (i >= 0) {
    if (NAME_SUFFIX.test(text.slice(i + name.length))) return true;
    i = text.indexOf(name, i + 1);
  }
  return false;
}

// 行動決定の出力を検証する。戻り値は Map(id → { go, thought, fallback })。
// - batch に無い id の要素は捨てる。重複した id・欠落した id はその住人をルールで補う(fallback)。
// - go が不正ならヒント(ふだんの行き先)で補う。
// - thought が、いま同じ場所にいない他の住人の名前を含んでいたら、無難な文に置き換える(文脈の混線対策)。
export function normalizeDecisions(raw, batch, { hints, allVillagers = batch, locationIds = LOCATION_IDS, locName = (id) => LOC_BY_ID[id]?.name ?? id }) {
  let items = [];
  if (Array.isArray(raw)) items = raw;
  else if (raw && typeof raw === 'object') {
    const arr = Object.values(raw).find((x) => Array.isArray(x));
    items = arr ?? (typeof raw.id === 'string' ? [raw] : []);
  }
  items = items.filter((x) => x && typeof x === 'object' && typeof x.id === 'string');
  const out = new Map();
  for (const v of batch) {
    const hint = hints[v.id] ?? v.workId;
    const mine = items.filter((x) => x.id === v.id);
    const neutral = `${locName(hint)}へ向かおう`;
    if (mine.length !== 1) {
      out.set(v.id, { go: hint, thought: neutral, fallback: true });
      continue;
    }
    const item = mine[0];
    let fallback = false;
    let go = item.go;
    if (typeof go !== 'string' || !locationIds.includes(go)) {
      go = hint;
      fallback = true;
    }
    let thought = typeof item.thought === 'string' ? clip(item.thought, 30) : '';
    if (!thought) {
      thought = `${locName(go)}へ向かおう`;
      fallback = true;
    } else {
      const leaked = allVillagers.some(
        (o) => o.id !== v.id && o.locationId !== v.locationId && mentionsName(thought, o.name),
      );
      if (leaked) {
        thought = `${locName(go)}へ向かおう`;
        fallback = true;
      }
    }
    out.set(v.id, { go, thought, fallback });
  }
  return out;
}

// 会話の出力を検証する。不正なら null(呼び出し側がルールベースで補う)。
// passable: [{ rumor, teller, receiver }]
export function normalizeConversation(raw, a, b, passable) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const resolve = (s) => {
    if (typeof s !== 'string') return null;
    const t = s.trim();
    if (t === a.id || t === a.name) return a.id;
    if (t === b.id || t === b.name) return b.id;
    return null;
  };
  const lines = [];
  if (Array.isArray(raw.lines)) {
    for (const l of raw.lines.slice(0, 8)) {
      const speaker = resolve(l?.speaker);
      const text = typeof l?.text === 'string' ? clip(l.text.replace(/^[「『]|[」』]$/g, ''), 80) : '';
      if (speaker && text) lines.push({ speaker, text });
    }
  }
  if (lines.length < 2) return null;
  const summary = clip(typeof raw.summary === 'string' ? raw.summary : '', 60) || `${a.name}と${b.name}が話した`;
  const d = Number(raw.relationship_delta);
  const delta = Number.isFinite(d) ? clamp(Math.round(d), -10, 10) : 0;
  let rumor_passed = null;
  const rp = raw.rumor_passed;
  if (rp && typeof rp === 'object' && typeof rp.rumorId === 'string') {
    const cand = passable.find((p) => p.rumor.id === rp.rumorId);
    if (cand) {
      const retold = typeof rp.retold_text === 'string' ? clip(rp.retold_text, TEXT_LIMIT) : '';
      rumor_passed = { rumorId: cand.rumor.id, teller: cand.teller, receiver: cand.receiver, text: retold || cand.rumor.text };
    }
  }
  return { lines, summary, delta, rumor_passed };
}

// 新聞の出力を検証する。不正なら null。
export function normalizeNewspaper(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const title = clip(typeof raw.title === 'string' ? raw.title : '', 40);
  const body = clip(typeof raw.body === 'string' ? raw.body : '', 700);
  if (!title || !body) return null;
  return { title, body };
}

function fallbackConversation(rng, a, b, loc, passable) {
  const lines = [
    { speaker: a.id, text: `やあ、${b.name}さん。` },
    { speaker: b.id, text: `こんにちは、${a.name}さん。${loc.name}で会うなんて奇遇だね。` },
    { speaker: a.id, text: `${a.job}の仕事は${pick(rng, ['順調だよ', 'ぼちぼちだね', 'なかなか大変だよ'])}。` },
    { speaker: b.id, text: 'そうか、お互い頑張ろう。' },
  ];
  let rumor_passed = null;
  if (passable.length && rng() < 0.5) {
    const p = pick(rng, passable);
    lines.push({ speaker: p.teller.id, text: `そういえば、${p.rumor.text}って知っているかい?` });
    lines.push({ speaker: p.receiver.id, text: 'へえ、そうなのかい。' });
    rumor_passed = { rumorId: p.rumor.id, teller: p.teller, receiver: p.receiver, text: p.rumor.text };
  }
  return { lines, summary: `${a.name}と${b.name}が${loc.name}で世間話をした`, delta: 1, rumor_passed };
}

function fallbackNewspaper(day, items) {
  let body = items.length ? `${day}日目の村のできごとをお伝えします。` : `${day}日目の村は静かな一日でした。`;
  for (const it of items) {
    if (body.length > 280) break;
    body += it.replace(/。$/, '') + '。';
  }
  return { title: `村だより 第${day}号`, body };
}

// ---- Simulation ----

export class Simulation extends EventEmitter {
  // opts: { config, llm, rng?, store?, load? }
  constructor({ config, llm, rng, store = null, load = true }) {
    super();
    this.config = config;
    this.llm = llm;
    this.rng = rng ?? makeRng(config.seed);
    this.store = store;
    this.intervalMs = config.tickIntervalMs;
    this.running = false;
    this._loopId = 0;
    this._wake = null;
    this._chain = Promise.resolve();
    this.lastTickNight = false;
    this._pending = [];
    this.pairLast = new Map();
    this._resetState();
    if (load && store) this._adopt(store.load());
  }

  _resetState() {
    const w = createInitialWorld();
    this.time = w.time;
    this.villagers = w.villagers;
    this.relationships = w.relationships;
    this.rumors = [];
    this.newspapers = [];
    this.worldEvents = [];
    this.events = [];
    // イベント id は reset しても重複しないよう、カウンタを引き継ぐ
    this.counters = { event: this.counters?.event ?? 0, rumor: 0, worldEvent: 0 };
    this.pairLast = new Map();
    this._pending = [];
  }

  // 保存データを(検証しながら)取り込む。壊れていれば初期世界のまま。
  _adopt(data) {
    try {
      if (!data || data.version !== 1) return;
      const t = data.time;
      if (!t || !Number.isInteger(t.day) || !Number.isInteger(t.hour) || t.hour < 0 || t.hour > 23) return;
      if (!Array.isArray(data.villagers)) return;
      const villagers = this.villagers.map((fresh) => {
        const saved = data.villagers.find((x) => x?.id === fresh.id);
        if (!saved) return fresh;
        return {
          ...fresh,
          locationId: LOC_BY_ID[saved.locationId] ? saved.locationId : fresh.locationId,
          status: saved.status === 'asleep' ? 'asleep' : 'awake',
          thought: typeof saved.thought === 'string' ? saved.thought : fresh.thought,
          memories: Array.isArray(saved.memories)
            ? saved.memories
                .filter((m) => m && typeof m.text === 'string' && m.time)
                .slice(-MEMORY_LIMIT)
            : [],
        };
      });
      this.time = { day: t.day, hour: t.hour };
      this.villagers = villagers;
      for (const a of villagers) {
        for (const b of villagers) {
          const v = data.relationships?.[a.id]?.[b.id];
          if (a.id !== b.id && Number.isFinite(v)) this.relationships[a.id][b.id] = clamp(v, -100, 100);
        }
      }
      if (Array.isArray(data.rumors)) this.rumors = data.rumors;
      if (Array.isArray(data.newspapers)) this.newspapers = data.newspapers;
      if (Array.isArray(data.worldEvents)) this.worldEvents = data.worldEvents;
      if (Array.isArray(data.events)) this.events = data.events.slice(-EVENT_BUFFER);
      this.counters = { event: 0, rumor: 0, worldEvent: 0, ...(data.counters ?? {}) };
    } catch {
      this._resetState();
    }
  }

  _serialize() {
    return {
      version: 1,
      time: this.time,
      villagers: this.villagers,
      relationships: this.relationships,
      rumors: this.rumors,
      newspapers: this.newspapers,
      worldEvents: this.worldEvents,
      events: this.events.slice(-SAVED_EVENTS),
      counters: this.counters,
    };
  }

  _persist() {
    if (!this.store) return;
    try {
      this.store.save(this._serialize());
      this.store.appendEvents(this._pending);
      this._pending = [];
    } catch (e) {
      console.warn(`[store] 保存に失敗しました: ${e?.message}`);
    }
  }

  // ---- 参照 ----
  villager(id) {
    return this.villagers.find((v) => v.id === id);
  }

  stats() {
    return this.llm.stats();
  }

  snapshot() {
    return {
      time: { ...this.time },
      running: this.running,
      intervalMs: this.intervalMs,
      provider: this.stats().provider,
      grid: GRID,
      locations: LOCATIONS,
      villagers: this.villagers.map(({ memories, ...rest }) => rest),
      relationships: this.relationships,
      rumors: this.rumors,
      newspapers: this.newspapers,
      worldEvents: this.worldEvents,
      stats: (({ calls, errors, queueLength }) => ({ calls, errors, queueLength }))(this.stats()),
    };
  }

  tickPayload() {
    return {
      time: { ...this.time },
      villagers: this.villagers.map((v) => ({ id: v.id, locationId: v.locationId, status: v.status, thought: v.thought })),
      stats: this.snapshot().stats,
      running: this.running,
    };
  }

  villagerDetail(id) {
    const v = this.villager(id);
    if (!v) return null;
    const relationships = this.villagers
      .filter((o) => o.id !== id)
      .map((o) => ({ id: o.id, name: o.name, value: this.relationships[id]?.[o.id] ?? 0 }));
    const knownRumors = this.rumors.filter((r) => r.knownBy.includes(id));
    return { ...v, relationships, knownRumors };
  }

  getEvents(limit = 200) {
    const n = clamp(Number.isFinite(limit) ? Math.floor(limit) : 200, 1, EVENT_BUFFER);
    return this.events.slice(-n).reverse();
  }

  // ---- イベント・記憶 ----
  _emitEvent({ type, locationId, actors = [], summary, lines, rumorId }) {
    const ev = { id: `e${++this.counters.event}`, time: { ...this.time }, type, actors, summary };
    if (locationId) ev.locationId = locationId;
    if (lines) ev.lines = lines;
    if (rumorId) ev.rumorId = rumorId;
    this.events.push(ev);
    if (this.events.length > EVENT_BUFFER) this.events.splice(0, this.events.length - EVENT_BUFFER);
    this._pending.push(ev);
    this.emit('event', ev);
    return ev;
  }

  _system(summary) {
    return this._emitEvent({ type: 'system', actors: [], summary });
  }

  _remember(v, text) {
    v.memories.push({ time: { ...this.time }, text: clip(text, 200) });
    if (v.memories.length > MEMORY_LIMIT) v.memories.splice(0, v.memories.length - MEMORY_LIMIT);
  }

  _todayWorldEvents() {
    return this.worldEvents.filter((w) => w.time.day === this.time.day);
  }

  // ---- 時間・tick ----
  _advanceTime() {
    this.time.hour += 1;
    if (this.time.hour >= 24) {
      this.time.hour = 0;
      this.time.day += 1;
    }
  }

  // tick を 1 回進める。同時に 2 つの tick は走らない(順番に実行される)。
  step() {
    const run = this._chain.then(() => this._tick());
    this._chain = run.catch(() => {});
    return run;
  }

  async _tick() {
    this._advanceTime();
    const { hour } = this.time;
    this.lastTickNight = isNight(hour);
    try {
      if (isNight(hour)) this._sleepAll();
      else {
        this._wakeUp();
        await this._decideAndMove();
        await this._converse();
      }
      if (hour === 22) await this._newspaper();
    } catch (e) {
      this._system(`内部エラーを回避して続行しました: ${e?.message ?? e}`);
    }
    this._persist();
    this.emit('tick', this.tickPayload());
    return { time: { ...this.time }, night: this.lastTickNight };
  }

  _sleepAll() {
    for (const v of this.villagers) {
      if (v.locationId !== v.homeId) {
        const from = LOC_BY_ID[v.locationId]?.name ?? v.locationId;
        v.locationId = v.homeId;
        this._emitEvent({
          type: 'move',
          locationId: v.homeId,
          actors: [v.id],
          summary: `${v.name}は${from}から家へ帰って眠りについた`,
        });
      }
      if (v.status !== 'asleep') v.thought = 'ぐっすり眠っている';
      v.status = 'asleep';
    }
  }

  _wakeUp() {
    for (const v of this.villagers) {
      if (v.status === 'asleep') v.thought = 'おはよう、今日も始まるな';
      v.status = 'awake';
    }
  }

  _hints() {
    const worldKinds = new Set(this._todayWorldEvents().map((w) => w.kind));
    const hints = {};
    for (const v of this.villagers) hints[v.id] = defaultDestination(v, this.time.hour, { rng: this.rng, worldKinds });
    return hints;
  }

  async _decideAndMove() {
    const hints = this._hints();
    const todayEvents = this._todayWorldEvents().map((w) => w.text);
    const size = Math.max(1, this.config.batchSize);
    const batches = [];
    for (let i = 0; i < this.villagers.length; i += size) batches.push(this.villagers.slice(i, i + size));
    const results = await Promise.all(batches.map((b) => this._decideBatch(b, hints, todayEvents)));
    const decisions = new Map();
    let fallbacks = 0;
    for (const map of results) {
      for (const [id, d] of map) {
        decisions.set(id, d);
        if (d.fallback) fallbacks++;
      }
    }
    if (fallbacks > 0) this._system(`行動決定のうち${fallbacks}人分をルールで補いました`);
    // 判断はすべて tick 開始時点の位置に基づいて行い、その後でまとめて動かす
    for (const v of this.villagers) {
      const d = decisions.get(v.id);
      if (!d) continue;
      v.thought = d.thought;
      if (d.go !== v.locationId) {
        const from = LOC_BY_ID[v.locationId]?.name ?? v.locationId;
        v.locationId = d.go;
        this._emitEvent({
          type: 'move',
          locationId: d.go,
          actors: [v.id],
          summary: `${v.name}は${from}から${LOC_BY_ID[d.go].name}へ向かった`,
        });
      }
    }
  }

  async _decideBatch(batch, hints, todayEvents) {
    const messages = decidePrompt({ time: this.time, batch, locations: LOCATIONS, todayEvents, hints });
    let raw = null;
    try {
      raw = await this.llm.chat({
        task: 'decide',
        model: 'nano',
        messages,
        json: true,
        maxTokens: Math.min(2000, 100 * batch.length + 100),
        temperature: 0.6,
      });
    } catch (e) {
      this._system(`行動決定の LLM 呼び出しに失敗したため、ルールで補いました(${e?.message ?? e})`);
    }
    return normalizeDecisions(raw, batch, { hints, allVillagers: this.villagers });
  }

  // ---- 会話 ----
  _rel(a, b) {
    return this.relationships[a.id]?.[b.id] ?? 0;
  }

  _passable(a, b) {
    const out = [];
    for (const r of this.rumors) {
      const ka = r.knownBy.includes(a.id);
      const kb = r.knownBy.includes(b.id);
      if (ka && !kb) out.push({ rumor: r, teller: a, receiver: b });
      else if (kb && !ka) out.push({ rumor: r, teller: b, receiver: a });
    }
    return out;
  }

  _pickPairs() {
    const byLoc = new Map();
    for (const v of this.villagers) {
      if (v.status === 'asleep') continue;
      if (!byLoc.has(v.locationId)) byLoc.set(v.locationId, []);
      byLoc.get(v.locationId).push(v);
    }
    const nowIdx = this.time.day * 24 + this.time.hour;
    const cands = [];
    for (const [locationId, list] of byLoc) {
      if (list.length < 2) continue;
      const pairs = [];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          const rel = this._rel(a, b);
          let w = 1 + Math.max(0, rel) / 40 + (rel < 0 ? 0.2 : 0);
          if (this._passable(a, b).length) w += 1.5;
          const last = this.pairLast.get([a.id, b.id].sort().join('|'));
          if (last !== undefined && nowIdx - last < PAIR_COOLDOWN_HOURS) w *= 0.3;
          pairs.push({ a, b, w, locationId });
        }
      }
      // 重み付きで 1 組選ぶ
      const total = pairs.reduce((s, p) => s + p.w, 0);
      let r = this.rng() * total;
      let chosen = pairs[pairs.length - 1];
      for (const p of pairs) {
        r -= p.w;
        if (r <= 0) {
          chosen = p;
          break;
        }
      }
      cands.push({ ...chosen, key: this.rng() ** (1 / chosen.w) });
    }
    cands.sort((x, y) => y.key - x.key);
    return cands.slice(0, this.config.maxConversationsPerTick);
  }

  async _converse() {
    const pairs = this._pickPairs();
    if (!pairs.length) return;
    const todayEvents = this._todayWorldEvents().map((w) => w.text);
    const results = await Promise.all(pairs.map((p) => this._generateConversation(p, todayEvents)));
    let relChanged = false;
    pairs.forEach((p, i) => {
      if (this._applyConversation(p, results[i])) relChanged = true;
    });
    if (relChanged) this.emit('relationships', this.relationships);
  }

  async _generateConversation({ a, b, locationId }, todayEvents) {
    const loc = LOC_BY_ID[locationId];
    const passable = this._passable(a, b);
    const messages = conversePrompt({
      time: this.time,
      location: loc,
      a,
      b,
      relation: this._rel(a, b),
      todayEvents,
      passableAtoB: passable.filter((p) => p.teller === a).map((p) => p.rumor),
      passableBtoA: passable.filter((p) => p.teller === b).map((p) => p.rumor),
    });
    try {
      const raw = await this.llm.chat({
        task: 'converse',
        model: this.config.converseModel ?? 'nano',
        messages,
        json: true,
        maxTokens: 700,
        temperature: 0.8,
      });
      const norm = normalizeConversation(raw, a, b, passable);
      if (norm) return norm;
      this._system(`${a.name}と${b.name}の会話の出力が不正だったため、定型文で補いました`);
    } catch (e) {
      this._system(`${a.name}と${b.name}の会話生成に失敗したため、定型文で補いました(${e?.message ?? e})`);
    }
    return fallbackConversation(this.rng, a, b, loc, passable);
  }

  _applyConversation({ a, b, locationId }, res) {
    a.status = 'talking';
    b.status = 'talking';
    this.pairLast.set([a.id, b.id].sort().join('|'), this.time.day * 24 + this.time.hour);
    this._emitEvent({
      type: 'conversation',
      locationId,
      actors: [a.id, b.id],
      summary: res.summary,
      lines: res.lines,
    });
    let relChanged = false;
    if (res.delta !== 0) {
      this.relationships[a.id][b.id] = clamp(this._rel(a, b) + res.delta, -100, 100);
      this.relationships[b.id][a.id] = clamp(this._rel(b, a) + res.delta, -100, 100);
      relChanged = true;
    }
    this._remember(a, `${b.name}と話した: ${res.summary}`);
    this._remember(b, `${a.name}と話した: ${res.summary}`);
    const rp = res.rumor_passed;
    if (rp) {
      const rumor = this.rumors.find((r) => r.id === rp.rumorId);
      if (rumor && rumor.knownBy.includes(rp.teller.id) && !rumor.knownBy.includes(rp.receiver.id)) {
        rumor.knownBy.push(rp.receiver.id);
        rumor.versions.push({ by: rp.teller.id, to: rp.receiver.id, text: rp.text, time: { ...this.time } });
        this._remember(rp.receiver, `${RUMOR_MEMORY_PREFIX}${rp.teller.name}から聞いた: 「${rp.text}」`);
        this._emitEvent({
          type: 'rumor_spread',
          locationId,
          actors: [rp.teller.id, rp.receiver.id],
          summary: `${rp.teller.name}が${rp.receiver.name}に噂を伝えた: 「${rp.text}」`,
          rumorId: rumor.id,
        });
        this.emit('rumor', rumor);
      }
    }
    return relChanged;
  }

  // ---- 新聞 ----
  async _newspaper() {
    const day = this.time.day;
    const todays = this.events.filter((e) => e.time.day === day && e.type !== 'move' && e.type !== 'system' && e.type !== 'newspaper');
    const priority = (e) => (e.type === 'world' ? 0 : e.type === 'rumor_spread' ? 1 : 2);
    const items = [...todays].sort((x, y) => priority(x) - priority(y)).slice(0, 12).map((e) => e.summary);
    let paper = null;
    try {
      const raw = await this.llm.chat({
        task: 'newspaper',
        model: 'mini',
        messages: newspaperPrompt({ day, items }),
        json: true,
        maxTokens: 900,
        temperature: 0.7,
      });
      paper = normalizeNewspaper(raw);
      if (!paper) this._system('新聞の出力が不正だったため、定型文で補いました');
    } catch (e) {
      this._system(`新聞の生成に失敗したため、定型文で補いました(${e?.message ?? e})`);
    }
    if (!paper) paper = fallbackNewspaper(day, items);
    const np = { day, title: paper.title, body: paper.body };
    this.newspapers.push(np);
    this._emitEvent({ type: 'newspaper', actors: [], summary: np.title });
    this.emit('newspaper', np);
  }

  // ---- プレイヤー操作 ----
  async _checkGuard(text) {
    if (!this.config.guardEnabled) return [];
    const g = await this.llm.guard(text);
    if (!g.safe) {
      const blocked = g.blocked?.length ? g.blocked : g.categories ?? [];
      throw new SimError(400, 'unsafe', { categories: withLabels(blocked) });
    }
    return g.warnings ?? [];
  }

  async injectRumor({ villagerId, text }) {
    const t = typeof text === 'string' ? text.trim() : '';
    if (t.length < 1 || t.length > TEXT_LIMIT) throw new SimError(400, 'invalid_text');
    const v = typeof villagerId === 'string' ? this.villager(villagerId) : null;
    if (!v) throw new SimError(404, 'villager_not_found');
    const warnings = await this._checkGuard(t);
    const rumor = {
      id: `r${++this.counters.rumor}`,
      text: t,
      origin: 'player',
      createdAt: { ...this.time },
      knownBy: [v.id],
      versions: [{ by: 'player', to: v.id, text: t, time: { ...this.time } }],
    };
    this.rumors.push(rumor);
    this._remember(v, `${RUMOR_MEMORY_PREFIX}旅人から聞いた: 「${t}」`);
    this._emitEvent({
      type: 'rumor_spread',
      actors: [v.id],
      locationId: v.locationId,
      summary: `旅人が${v.name}に噂を囁いた: 「${t}」`,
      rumorId: rumor.id,
    });
    this.emit('rumor', rumor);
    this._persist();
    return { ok: true, rumor, warnings };
  }

  async addWorldEvent({ kind, text }) {
    const presets = {
      storm: '嵐がやってきた。強い風と雨で、外を歩くのは危ない。',
      festival: '広場でお祭りが始まった。村じゅうが浮き立っている。',
      traveler: '見知らぬ旅人が村にやってきた。',
    };
    let body;
    let warnings = [];
    if (kind in presets) body = presets[kind];
    else if (kind === 'custom') {
      const t = typeof text === 'string' ? text.trim() : '';
      if (t.length < 1 || t.length > TEXT_LIMIT) throw new SimError(400, 'invalid_text');
      warnings = await this._checkGuard(t);
      body = t;
    } else throw new SimError(400, 'invalid_kind');
    const we = { id: `w${++this.counters.worldEvent}`, time: { ...this.time }, kind, text: body };
    this.worldEvents.push(we);
    for (const v of this.villagers) this._remember(v, `今日の出来事: ${body}`);
    this._emitEvent({ type: 'world', actors: [], summary: body });
    this._persist();
    return { ok: true, worldEvent: we, warnings };
  }

  // ---- 実行制御 ----
  setInterval(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n)) return;
    this.intervalMs = clamp(Math.round(n), 0, 600000);
    this._wakeLoop();
    this.emit('control', { running: this.running, intervalMs: this.intervalMs });
  }

  start() {
    if (this.running) return;
    this.running = true;
    const id = ++this._loopId;
    this._run(id);
    this.emit('control', { running: true, intervalMs: this.intervalMs });
  }

  pause() {
    if (!this.running) return;
    this.running = false;
    this._loopId++;
    this._wakeLoop();
    this.emit('control', { running: false, intervalMs: this.intervalMs });
  }

  _wakeLoop() {
    const w = this._wake;
    this._wake = null;
    if (w) w();
  }

  _wait(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._wake = null;
        resolve();
      }, ms);
      this._wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  // 前の tick が終わり、かつ intervalMs が経ってから次の tick を始める。
  async _run(id) {
    while (this.running && this._loopId === id) {
      const t0 = Date.now();
      try {
        await this.step();
      } catch (e) {
        console.warn(`[engine] tick で例外: ${e?.message}`);
      }
      if (!this.running || this._loopId !== id) break;
      const base = this.lastTickNight ? Math.min(this.intervalMs, NIGHT_TICK_MS) : this.intervalMs;
      const wait = Math.max(0, base - (Date.now() - t0));
      if (wait > 0) await this._wait(wait);
    }
  }

  async reset() {
    this.running = false;
    this._loopId++;
    this._wakeLoop();
    await this._chain;
    this._resetState();
    if (this.store) {
      try {
        this.store.reset();
        this.store.save(this._serialize());
      } catch (e) {
        console.warn(`[store] リセット時の保存に失敗しました: ${e?.message}`);
      }
    }
    this.emit('control', { running: false, intervalMs: this.intervalMs });
    this.emit('state', this.snapshot());
  }

  async shutdown() {
    this.pause();
    await this._chain;
  }

  async control({ action, intervalMs }) {
    if (intervalMs !== undefined && intervalMs !== null) this.setInterval(intervalMs);
    switch (action) {
      case 'start':
        this.start();
        break;
      case 'pause':
        this.pause();
        break;
      case 'step':
        await this.step();
        break;
      case 'reset':
        await this.reset();
        break;
      case undefined:
      case null:
        if (intervalMs === undefined) throw new SimError(400, 'invalid_action');
        break;
      default:
        throw new SimError(400, 'invalid_action');
    }
    return { ok: true, running: this.running, intervalMs: this.intervalMs };
  }
}

export function createSimulation({ config, llm, rng, dataDir, load = true, persist = true }) {
  const store = persist ? new Store(dataDir ?? config.dataDir) : null;
  return new Simulation({ config, llm, rng, store, load });
}
