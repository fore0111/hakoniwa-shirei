// REST / SSE の疎通テスト(ephemeral port、mock プロバイダ、保存なし)。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeSim } from './helpers.js';
import { startServer } from '../server/index.js';

let app;
let sim;
let base;

before(async () => {
  const made = makeSim();
  sim = made.sim;
  app = await startServer({ config: made.config, sim, port: 0 });
  base = `http://127.0.0.1:${app.port}`;
});

after(async () => {
  await sim.shutdown();
  await app.close();
});

const get = async (p) => {
  const r = await fetch(base + p);
  return { status: r.status, body: await r.json() };
};
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('GET /api/state: 契約どおりの形', async () => {
  const { status, body } = await get('/api/state');
  assert.equal(status, 200);
  assert.deepEqual(body.time, { day: 1, hour: 6 });
  assert.equal(body.running, false);
  assert.equal(body.provider, 'mock');
  assert.deepEqual(body.grid, { w: 20, h: 14 });
  assert.ok(body.locations.length >= 8 && body.locations.length <= 10);
  assert.equal(body.villagers.length, 10);
  assert.ok(body.villagers.every((v) => !('memories' in v) && v.id && v.emoji && v.color && v.homeId && v.workId));
  const ids = body.villagers.map((v) => v.id);
  assert.ok(body.villagers.every((v) => body.locations.some((l) => l.id === v.locationId)));
  assert.equal(typeof body.relationships[ids[0]][ids[1]], 'number');
  assert.deepEqual(Object.keys(body.stats).sort(), ['calls', 'errors', 'queueLength']);
  for (const k of ['rumors', 'newspapers', 'worldEvents']) assert.ok(Array.isArray(body[k]));
  assert.deepEqual(
    [...new Set(body.locations.map((l) => l.kind))].sort(),
    ['bakery', 'clinic', 'field', 'housing', 'plaza', 'shrine', 'smithy', 'tavern', 'well'],
  );
});

test('POST /api/control と GET /api/events', async () => {
  let r = await post('/api/control', { action: 'step' });
  assert.deepEqual([r.status, r.body.ok, r.body.running], [200, true, false]);
  r = await post('/api/control', { action: 'step', intervalMs: 700 });
  assert.equal(r.body.intervalMs, 700);
  assert.equal((await get('/api/state')).body.intervalMs, 700);
  assert.equal((await get('/api/state')).body.time.hour, 8);
  r = await post('/api/control', { action: 'bogus' });
  assert.equal(r.status, 400);
  const ev = await get('/api/events?limit=5');
  assert.equal(ev.status, 200);
  assert.ok(ev.body.length <= 5 && ev.body.length > 0);
  const nums = ev.body.map((e) => Number(e.id.slice(1)));
  assert.deepEqual(nums, [...nums].sort((a, b) => b - a), '新しい順');
});

test('POST /api/rumor: 正常・不正・guard', async () => {
  let r = await post('/api/rumor', { villagerId: 'sakura', text: '広場の木に宝が埋まっているらしい' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.rumor.origin, 'player');
  assert.deepEqual(r.body.rumor.knownBy, ['sakura']);
  assert.deepEqual(r.body.warnings, []);
  const rumorId = r.body.rumor.id;

  r = await post('/api/rumor', { villagerId: 'sakura', text: '誰かを殺すぞ' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'unsafe');
  assert.ok(r.body.categories[0].code && r.body.categories[0].label);

  r = await post('/api/rumor', { villagerId: 'sakura', text: '' });
  assert.equal(r.status, 400);
  r = await post('/api/rumor', { villagerId: 'ghost', text: 'x' });
  assert.equal(r.status, 404);

  const ev = (await get('/api/events?limit=50')).body;
  const e = ev.find((x) => x.rumorId === rumorId);
  assert.equal(e.type, 'rumor_spread');
  assert.deepEqual(e.actors, ['sakura']);
});

test('GET /api/villagers/:id', async () => {
  const { status, body } = await get('/api/villagers/sakura');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.memories) && body.memories.length > 0);
  assert.equal(body.relationships.length, 9);
  assert.ok(body.relationships.every((x) => x.id && x.name && typeof x.value === 'number'));
  assert.ok(body.knownRumors.length >= 1);
  assert.equal((await get('/api/villagers/nobody')).status, 404);
});

test('POST /api/world-event', async () => {
  let r = await post('/api/world-event', { kind: 'festival' });
  assert.equal(r.status, 200);
  assert.equal(r.body.worldEvent.kind, 'festival');
  r = await post('/api/world-event', { kind: 'custom', text: 'あ'.repeat(200) });
  assert.equal(r.status, 400);
  r = await post('/api/world-event', { kind: 'custom', text: '空に虹がかかった' });
  assert.equal(r.status, 200);
  const st = (await get('/api/state')).body;
  assert.equal(st.worldEvents.length, 2);
  assert.deepEqual(Object.keys(st.worldEvents[0]).sort(), ['id', 'kind', 'text', 'time']);
  const ev = (await get('/api/events?limit=5')).body;
  assert.ok(ev.some((e) => e.type === 'world'));
});

test('静的配信と 404', async () => {
  const r = await fetch(base + '/api/nothing');
  assert.equal(r.status, 404);
  const t = await fetch(base + '/../package.json');
  assert.ok([403, 404].includes(t.status));
  const bad = await fetch(base + '/%2e%2e/package.json');
  assert.ok([403, 404].includes(bad.status));
});

test('SSE: 接続時に state、その後 tick / event / control が流れる', async () => {
  const res = await fetch(base + '/api/stream');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const names = [];
  const readUntil = async (pred) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const m = chunk.match(/^event: (\w+)\ndata: (.*)$/m);
        if (m) names.push([m[1], JSON.parse(m[2])]);
      }
      if (pred()) return;
    }
    throw new Error('SSE タイムアウト: ' + names.map((n) => n[0]).join(','));
  };
  await readUntil(() => names.some((n) => n[0] === 'state'));
  assert.equal(names[0][0], 'state');
  assert.equal(names[0][1].villagers.length, 10);
  await post('/api/control', { action: 'step' });
  await readUntil(() => names.some((n) => n[0] === 'tick'));
  const tick = names.find((n) => n[0] === 'tick')[1];
  assert.ok(tick.time && Array.isArray(tick.villagers) && tick.stats && tick.running === false);
  assert.ok(names.some((n) => n[0] === 'event'));
  await post('/api/control', { action: 'pause', intervalMs: 900 });
  await readUntil(() => names.some((n) => n[0] === 'control'));
  assert.equal(names.find((n) => n[0] === 'control')[1].intervalMs, 900);
  await reader.cancel();
});
