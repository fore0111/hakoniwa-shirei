import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mockConfig, makeSim, stepUntil } from './helpers.js';
import { normalizeDecisions, normalizeConversation, Simulation, SimError } from '../server/sim/engine.js';
import { createLLM } from '../server/llm/index.js';
import { createInitialWorld, LOCATION_IDS } from '../server/sim/world.js';
import { decidePrompt } from '../server/sim/prompts.js';
import { LOCATIONS } from '../server/sim/world.js';

test('mock で 3 日間動く: 例外なし・移動・会話・噂の伝播・22時の新聞', async () => {
  const { sim } = makeSim();
  const seenEvents = [];
  const ticks = [];
  sim.on('event', (e) => seenEvents.push(e));
  sim.on('tick', (t) => ticks.push(t));

  const starts = new Map(sim.villagers.map((v) => [v.id, v.locationId]));
  const visited = new Map(sim.villagers.map((v) => [v.id, new Set([v.locationId])]));

  // 噂を複数の住人に仕込む
  const ids = sim.villagers.map((v) => v.id);
  await sim.injectRumor({ villagerId: ids[1], text: 'パン屋の裏で光る石が見つかったらしい' });
  await sim.injectRumor({ villagerId: ids[5], text: '神社の鈴が夜中にひとりでに鳴るそうだ' });
  await sim.injectRumor({ villagerId: ids[0], text: '旅の商人が村に住み着くらしい' });

  for (let i = 0; i < 24 * 3; i++) {
    await sim.step();
    for (const v of sim.villagers) visited.get(v.id).add(v.locationId);
  }

  assert.equal(ticks.length, 72);
  assert.equal(sim.time.day, 4); // 6:00 から 72 時間後 = 4 日目 6:00
  assert.equal(sim.time.hour, 6);

  const moved = [...visited.values()].filter((s) => s.size > 1).length;
  assert.ok(moved >= 8, `移動した住人が少ない: ${moved}`);

  const convs = seenEvents.filter((e) => e.type === 'conversation');
  assert.ok(convs.length >= 20, `会話が少ない: ${convs.length}`);
  for (const c of convs.slice(0, 10)) {
    assert.equal(c.actors.length, 2);
    assert.ok(c.lines.length >= 2);
    assert.ok(c.lines.every((l) => c.actors.includes(l.speaker)));
  }

  // 噂が 2 人以上に広まっている
  const maxKnown = Math.max(...sim.rumors.map((r) => r.knownBy.length));
  assert.ok(maxKnown > 1, `噂が広まっていない: ${maxKnown}`);
  const spread = seenEvents.filter((e) => e.type === 'rumor_spread');
  assert.ok(spread.length >= 4); // 仕込み 3 + 伝播
  const r = sim.rumors.find((x) => x.knownBy.length > 1);
  assert.equal(r.versions[0].by, 'player');
  assert.equal(r.versions[0].text, r.text);
  assert.ok(r.versions.length >= 2);

  // 新聞は 22 時に毎日 1 部
  assert.equal(sim.newspapers.length, 3);
  assert.deepEqual(sim.newspapers.map((n) => n.day), [1, 2, 3]);
  assert.ok(sim.newspapers.every((n) => n.title && n.body));
  const paperEvents = seenEvents.filter((e) => e.type === 'newspaper');
  assert.ok(paperEvents.every((e) => e.time.hour === 22));

  // 夜は全員就寝・自宅
  const night = ticks.find((t) => t.time.hour === 2);
  assert.ok(night.villagers.every((v) => v.status === 'asleep' && v.locationId === 'housing'));

  // イベント id は一意、記憶は 30 件以内かつ古い順
  assert.equal(new Set(seenEvents.map((e) => e.id)).size, seenEvents.length);
  for (const v of sim.villagers) {
    assert.ok(v.memories.length <= 30);
    for (let i = 1; i < v.memories.length; i++) {
      const a = v.memories[i - 1].time;
      const b = v.memories[i].time;
      assert.ok(a.day * 24 + a.hour <= b.day * 24 + b.hour);
    }
  }
  for (const a of ids) for (const b of ids) if (a !== b) assert.ok(Math.abs(sim.relationships[a][b]) <= 100);
  void starts;
});

test('夜(22〜5時)は LLM を呼ばない', async () => {
  const { sim, llm } = makeSim();
  await stepUntil(sim, (s) => s.time.hour === 22);
  const afterPaper = llm.stats().calls;
  for (let i = 0; i < 7; i++) {
    await sim.step(); // 23,0,1,2,3,4 時 + 5 時の手前
    if (sim.time.hour === 4) break;
  }
  assert.equal(sim.time.hour, 4);
  assert.equal(llm.stats().calls, afterPaper);
});

test('シード固定で展開が再現する', async () => {
  const run = async () => {
    const { sim } = makeSim();
    for (let i = 0; i < 30; i++) await sim.step();
    return JSON.stringify([sim.villagers.map((v) => [v.locationId, v.thought]), sim.relationships]);
  };
  assert.equal(await run(), await run());
});

test('LLM が壊れていても止まらない(ルールで補う)', async () => {
  const config = mockConfig();
  const llm = {
    chat: async () => {
      throw new Error('boom');
    },
    guard: async () => ({ safe: true, categories: [], blocked: [], warnings: [] }),
    stats: () => ({ calls: 0, errors: 0, queueLength: 0, provider: 'mock' }),
  };
  const sim = new Simulation({ config, llm, store: null });
  const events = [];
  sim.on('event', (e) => events.push(e));
  await sim.injectRumor({ villagerId: 'sakura', text: 'テストの噂' });
  for (let i = 0; i < 30; i++) await sim.step();
  assert.equal(sim.time.hour, 12);
  assert.ok(events.some((e) => e.type === 'system'));
  assert.ok(events.some((e) => e.type === 'move'));
  assert.ok(events.some((e) => e.type === 'conversation'), '定型文の会話が発生する');
  await stepUntil(sim, (s) => s.time.hour === 22);
  assert.equal(sim.newspapers.length, 2); // 1 日目と 2 日目
});

test('BATCH_SIZE=1 でも動き、呼び出し回数が住人数分になる', async () => {
  const { sim, llm } = makeSim({ config: mockConfig({ batchSize: 1, maxConversationsPerTick: 0 }) });
  await sim.step();
  assert.equal(llm.stats().calls, 10);
  const { sim: sim5, llm: llm5 } = makeSim({ config: mockConfig({ batchSize: 5, maxConversationsPerTick: 0 }) });
  await sim5.step();
  assert.equal(llm5.stats().calls, 2);
});

test('決定プロンプトに噂・他の住人の記憶が混ざらない', () => {
  const w = createInitialWorld();
  const [a, b] = w.villagers;
  a.memories.push({ time: { day: 1, hour: 6 }, text: '【噂】旅人から聞いた: 「秘密のうわさ」' });
  a.memories.push({ time: { day: 1, hour: 7 }, text: 'さくらと話した: 世間話' });
  b.memories.push({ time: { day: 1, hour: 7 }, text: 'bだけの記憶XYZ' });
  const hints = Object.fromEntries(w.villagers.map((v) => [v.id, v.workId]));
  const msgs = decidePrompt({ time: w.time, batch: [a], locations: LOCATIONS, todayEvents: [], hints });
  const text = msgs.map((m) => m.content).join('\n');
  assert.ok(!text.includes('秘密のうわさ'));
  assert.ok(!text.includes('XYZ'));
  assert.ok(text.includes('【id: kenji / 健二】'));
  assert.ok(text.includes('さくらと話した'));
});

test('normalizeDecisions: 不正な id・重複・欠落・go・混線した thought をルールで補う', () => {
  const w = createInitialWorld();
  const [k, s, g] = w.villagers; // kenji, sakura, genzo
  k.locationId = 'smithy';
  s.locationId = 'bakery';
  g.locationId = 'farm';
  const batch = [k, s, g];
  const hints = { kenji: 'smithy', sakura: 'bakery', genzo: 'farm' };
  const raw = [
    { id: 'kenji', go: 'plaza', thought: 'さくらさんと話したい' }, // さくらは別の場所 → thought 置換
    { id: 'sakura', go: 'パン屋', thought: '焼き上がりを見よう' }, // go 不正 → hint
    { id: 'sakura', go: 'plaza', thought: '重複' }, // 重複 → sakura は fallback
    { id: 'ghost', go: 'plaza', thought: '存在しない住人' }, // batch に無い id → 無視
    // genzo は欠落
  ];
  const out = normalizeDecisions(raw, batch, { hints, allVillagers: w.villagers });
  assert.equal(out.size, 3);
  assert.ok(!out.has('ghost'));
  assert.equal(out.get('kenji').go, 'plaza');
  assert.ok(!out.get('kenji').thought.includes('さくら'));
  assert.equal(out.get('kenji').fallback, true);
  assert.deepEqual([out.get('sakura').go, out.get('sakura').fallback], ['bakery', true]);
  assert.deepEqual([out.get('genzo').go, out.get('genzo').fallback], ['farm', true]);
  for (const d of out.values()) assert.ok(LOCATION_IDS.includes(d.go));

  // 同じ場所にいる人の名前なら残す。正常な出力はそのまま通る
  s.locationId = 'smithy';
  const ok = normalizeDecisions(
    { actions: [{ id: 'kenji', go: 'smithy', thought: 'さくらと一緒に働こう' }, { id: 'sakura', go: 'well', thought: '水を汲もう' }, { id: 'genzo', go: 'farm', thought: '畑へ' }] },
    batch,
    { hints, allVillagers: w.villagers },
  );
  assert.equal(ok.get('kenji').thought, 'さくらと一緒に働こう');
  assert.ok([...ok.values()].every((d) => !d.fallback));
  // 配列でも何でもない出力は全員 fallback
  const bad = normalizeDecisions('これは文字列', batch, { hints, allVillagers: w.villagers });
  assert.ok([...bad.values()].every((d) => d.fallback));
});

test('normalizeConversation: 不正な speaker・噂・delta を検証する', () => {
  const w = createInitialWorld();
  const [a, b] = w.villagers;
  const rumor = { id: 'r1', text: '本物の噂' };
  const passable = [{ rumor, teller: a, receiver: b }];
  const res = normalizeConversation(
    {
      lines: [{ speaker: a.id, text: '「やあ」' }, { speaker: 'nobody', text: '誰?' }, { speaker: b.name, text: 'こんにちは' }],
      summary: 'あいさつ',
      relationship_delta: 99,
      rumor_passed: { rumorId: 'r1', to: 'whoever', retold_text: '言い直した噂' },
    },
    a, b, passable,
  );
  assert.equal(res.lines.length, 2);
  assert.equal(res.delta, 10);
  assert.equal(res.rumor_passed.receiver, b);
  assert.equal(res.rumor_passed.text, '言い直した噂');
  const none = normalizeConversation({ lines: [{ speaker: a.id, text: 'a' }, { speaker: b.id, text: 'b' }], rumor_passed: { rumorId: 'r999', to: b.id, retold_text: 'x' } }, a, b, passable);
  assert.equal(none.rumor_passed, null);
  assert.equal(normalizeConversation({ lines: [] }, a, b, passable), null);
  assert.equal(normalizeConversation('x', a, b, passable), null);
});

test('プレイヤー入力: 文字数・存在しない住人・guard', async () => {
  const { sim } = makeSim();
  await assert.rejects(sim.injectRumor({ villagerId: 'sakura', text: '' }), (e) => e instanceof SimError && e.status === 400);
  await assert.rejects(sim.injectRumor({ villagerId: 'sakura', text: 'あ'.repeat(101) }), SimError);
  await assert.rejects(sim.injectRumor({ villagerId: 'nobody', text: 'x' }), (e) => e.status === 404);
  await assert.rejects(sim.injectRumor({ villagerId: 'sakura', text: '誰かを殺す計画がある' }), (e) => {
    assert.equal(e.code, 'unsafe');
    assert.deepEqual(e.extra.categories[0].code, 'LOCAL');
    return true;
  });
  const ok = await sim.injectRumor({ villagerId: 'sakura', text: '井戸の水が甘くなったらしい' });
  assert.equal(ok.rumor.origin, 'player');
  assert.deepEqual(ok.warnings, []);
  assert.ok(sim.villager('sakura').memories.at(-1).text.includes('旅人から聞いた'));

  const we = await sim.addWorldEvent({ kind: 'storm' });
  assert.equal(we.worldEvent.kind, 'storm');
  assert.ok(sim.villagers.every((v) => v.memories.at(-1).text.includes('嵐')));
  await assert.rejects(sim.addWorldEvent({ kind: 'custom', text: '' }), SimError);
  await assert.rejects(sim.addWorldEvent({ kind: 'nope' }), SimError);
});

test('guard の警告コードは通して warnings で返す', async () => {
  const config = mockConfig();
  const base = createLLM(config);
  const llm = { ...base, guard: async () => ({ safe: true, categories: ['T12'], blocked: [], warnings: ['T12'] }) };
  const sim = new Simulation({ config, llm, store: null });
  const r = await sim.injectRumor({ villagerId: 'kenji', text: '作り話です' });
  assert.deepEqual(r.warnings, ['T12']);
  const llm2 = { ...base, guard: async () => ({ safe: false, categories: ['T8', 'T12'], blocked: ['T8'], warnings: ['T12'] }) };
  const sim2 = new Simulation({ config, llm: llm2, store: null });
  await assert.rejects(sim2.addWorldEvent({ kind: 'custom', text: 'x' }), (e) => {
    assert.deepEqual(e.extra.categories, [{ code: 'T8', label: '違法行為の幇助' }]);
    return true;
  });
});

test('tick は重ならず、interval を空けて回る。pause / reset が効く', async () => {
  const config = mockConfig({ tickIntervalMs: 60 });
  const llm = createLLM(config);
  let active = 0;
  let maxActive = 0;
  const inner = llm.chat;
  llm.chat = async (a) => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 5));
    try {
      return await inner(a);
    } finally {
      active--;
    }
  };
  const sim = new Simulation({ config, llm, store: null });
  const stamps = [];
  const origTick = sim._tick.bind(sim);
  sim._tick = () => {
    stamps.push(Date.now()); // tick の開始時刻
    return origTick();
  };
  sim.start();
  sim.start(); // 二重 start は無視
  await new Promise((r) => setTimeout(r, 400));
  sim.pause();
  const n = stamps.length;
  assert.ok(n >= 3 && n <= 8, `tick 数 ${n}`);
  for (let i = 1; i < stamps.length; i++) assert.ok(stamps[i] - stamps[i - 1] >= 55, '開始間隔が interval より短い');
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(stamps.length <= n + 1);
  // 同時に走る step は直列化される
  await Promise.all([sim.step(), sim.step(), sim.step()]);
  const r = await sim.control({ action: 'reset', intervalMs: 123 });
  assert.deepEqual([r.ok, r.running, r.intervalMs], [true, false, 123]);
  assert.deepEqual(sim.time, { day: 1, hour: 6 });
  assert.equal(sim.events.length, 0);
  await sim.shutdown();
});

test('control: intervalMs は任意の action で適用され、不正な action は拒否される', async () => {
  const { sim } = makeSim();
  const seen = [];
  sim.on('control', (c) => seen.push(c));
  await sim.control({ action: 'pause', intervalMs: 800 }); // 停止中の pause は no-op だが interval は適用
  assert.equal(sim.intervalMs, 800);
  assert.ok(seen.length >= 1);
  await assert.rejects(sim.control({ action: 'explode' }), SimError);
  await sim.control({ action: 'step', intervalMs: 300 });
  assert.equal(sim.intervalMs, 300);
  assert.equal(sim.time.hour, 7);
});

test('永続化: world.json に保存し、再起動で復元、reset で初期化', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hakoniwa-test-'));
  try {
    const { sim } = makeSim({ persist: true, dataDir: dir, load: true });
    await sim.injectRumor({ villagerId: 'mio', text: '診療所に珍しい薬草が届いた' });
    for (let i = 0; i < 20; i++) await sim.step();
    assert.ok(fs.existsSync(path.join(dir, 'world.json')));
    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(lines.length > 10);

    const { sim: again } = makeSim({ persist: true, dataDir: dir, load: true });
    assert.deepEqual(again.time, sim.time);
    assert.equal(again.rumors.length, 1);
    assert.deepEqual(again.villagers.map((v) => v.locationId), sim.villagers.map((v) => v.locationId));
    assert.equal(again.villager('mio').memories.length, sim.villager('mio').memories.length);
    await again.addWorldEvent({ kind: 'traveler' });
    const lastId = Number(sim.events.at(-1).id.slice(1));
    assert.ok(Number(again.events.at(-1).id.slice(1)) > lastId, 'イベント id は再起動後も重複しない');

    await again.reset();
    assert.deepEqual(again.time, { day: 1, hour: 6 });
    assert.equal(again.rumors.length, 0);
    assert.equal(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8'), '');

    // 壊れた world.json でも起動できる
    fs.writeFileSync(path.join(dir, 'world.json'), '{ broken');
    const { sim: broken } = makeSim({ persist: true, dataDir: dir, load: true });
    assert.deepEqual(broken.time, { day: 1, hour: 6 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
