import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../server/llm/ratelimit.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('FIFO の順序で開始される', async () => {
  const rl = new RateLimiter({ rpm: 100, concurrency: 1 });
  const order = [];
  await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      rl.schedule(async () => {
        order.push(n);
        await sleep(5);
      }),
    ),
  );
  assert.deepEqual(order, [1, 2, 3, 4, 5]);
});

test('ウィンドウ内の開始数が rpm を超えない', async () => {
  const windowMs = 200;
  const rl = new RateLimiter({ rpm: 3, windowMs, concurrency: 5 });
  const starts = [];
  await Promise.all(
    Array.from({ length: 7 }, (_, i) => rl.schedule(async () => starts.push({ i, t: Date.now() }))),
  );
  assert.deepEqual(starts.map((s) => s.i), [0, 1, 2, 3, 4, 5, 6]);
  for (let k = 3; k < starts.length; k++) {
    assert.ok(starts[k].t - starts[k - 3].t >= windowMs - 15, `${k} 番目が早すぎる: ${starts[k].t - starts[k - 3].t}ms`);
  }
});

test('penalize の間は開始されない', async () => {
  const rl = new RateLimiter({ rpm: 100 });
  const t0 = Date.now();
  rl.penalize(120);
  await rl.schedule(async () => {});
  assert.ok(Date.now() - t0 >= 105);
});

test('minGapMs で連続呼び出しの間隔があく', async () => {
  const rl = new RateLimiter({ rpm: 100, minGapMs: 60, concurrency: 5 });
  const ts = [];
  await Promise.all([0, 1, 2].map(() => rl.schedule(async () => ts.push(Date.now()))));
  assert.ok(ts[1] - ts[0] >= 50 && ts[2] - ts[1] >= 50);
});

test('エラーでもキューが詰まらず、length が分かる', async () => {
  const rl = new RateLimiter({ rpm: 100, concurrency: 1 });
  const p1 = rl.schedule(async () => {
    await sleep(20);
    throw new Error('boom');
  });
  const p2 = rl.schedule(async () => 'ok');
  assert.equal(rl.length, 1);
  await assert.rejects(p1, /boom/);
  assert.equal(await p2, 'ok');
  assert.equal(rl.length, 0);
});
