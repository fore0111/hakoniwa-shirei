// LLM 層(OpenAI 互換クライアント、guard、モック)のテスト。実際のネットワーク・API キーは使わない。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { createLLM, LLMError } from '../server/llm/index.js';
import { interpretGuard, localGuard } from '../server/llm/guard.js';
import { RateLimiter } from '../server/llm/ratelimit.js';

const fakeKeyConfig = (extra = {}) =>
  loadConfig(
    { LLM_PROVIDER: 'openai', SARASHINA_API_KEY: 'test-key-not-real', RETRY_BASE_MS: '1' },
    extra,
  );

const fast = () => ({
  mini: new RateLimiter({ rpm: 1000, windowMs: 1000 }),
  nano: new RateLimiter({ rpm: 1000, windowMs: 1000 }),
  guard: new RateLimiter({ rpm: 1000, windowMs: 1000 }),
});

const okRes = (content) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });

test('config: LLM_PROVIDER の明示指定がキーの有無より優先される', () => {
  const c = loadConfig({ LLM_PROVIDER: 'mock', SARASHINA_API_KEY: 'x' });
  assert.equal(c.provider, 'mock');
  assert.equal(loadConfig({ SARASHINA_API_KEY: 'x' }).provider, 'openai');
  assert.equal(loadConfig({}).provider, 'mock');
  // キー無しで openai を指定しても mock に落ちる
  assert.equal(loadConfig({ LLM_PROVIDER: 'openai' }).provider, 'mock');
});

test('openai: 送るパラメータは許可されたものだけ(max_completion_tokens, response_format)', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return okRes('{"ok":1}');
  };
  const llm = createLLM(fakeKeyConfig(), { fetchImpl, limiters: fast() });
  const out = await llm.chat({ task: 'decide', model: 'nano', messages: [{ role: 'user', content: 'hi' }], json: true, maxTokens: 50, temperature: 0.5 });
  assert.deepEqual(out, { ok: 1 });
  const { url, init, body } = calls[0];
  assert.equal(url, 'https://api.sarashina.ai/v1/chat/completions');
  assert.equal(init.headers.authorization, 'Bearer test-key-not-real');
  assert.deepEqual(Object.keys(body).sort(), ['max_completion_tokens', 'messages', 'model', 'response_format', 'temperature']);
  assert.equal(body.model, 'sarashina3-nano');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.equal(body.max_completion_tokens, 50);
});

test('openai: 429 は指数バックオフで再試行する', async () => {
  let n = 0;
  const fetchImpl = async () => (++n < 3 ? new Response('rate', { status: 429 }) : okRes('こんにちは'));
  const llm = createLLM(fakeKeyConfig(), { fetchImpl, limiters: fast() });
  const out = await llm.chat({ task: 'x', model: 'mini', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(out, 'こんにちは');
  assert.equal(n, 3);
});

test('openai: 429 が続けば LLMError', async () => {
  const fetchImpl = async () => new Response('rate', { status: 429 });
  const llm = createLLM(fakeKeyConfig(), { fetchImpl, limiters: fast() });
  await assert.rejects(llm.chat({ task: 'x', model: 'nano', messages: [] }), LLMError);
  assert.equal(llm.stats().errors, 1);
});

test('openai: response_format で 400 なら外して再試行し、以後は送らない', async () => {
  const seen = [];
  const fetchImpl = async (_u, init) => {
    const body = JSON.parse(init.body);
    seen.push('response_format' in body);
    return body.response_format ? new Response('Invalid JSON or disallowed fields', { status: 400 }) : okRes('{"a":1}');
  };
  const llm = createLLM(fakeKeyConfig(), { fetchImpl, limiters: fast() });
  const msg = [{ role: 'user', content: 'x' }];
  assert.deepEqual(await llm.chat({ task: 'd', model: 'nano', messages: msg, json: true }), { a: 1 });
  assert.deepEqual(await llm.chat({ task: 'd', model: 'nano', messages: msg, json: true }), { a: 1 });
  assert.deepEqual(seen, [true, false, false]);
});

test('openai: JSON が壊れていたら 1 回だけ再試行し、それでも駄目なら LLMError', async () => {
  let n = 0;
  const fetchImpl = async () => okRes(++n === 1 ? '申し訳ありません' : '```json\n{"ok":true,}\n```');
  const llm = createLLM(fakeKeyConfig(), { fetchImpl, limiters: fast() });
  assert.deepEqual(await llm.chat({ task: 'd', model: 'nano', messages: [], json: true }), { ok: true });
  assert.equal(n, 2);
  n = -100;
  const bad = async () => okRes('ずっと JSON ではない');
  const llm2 = createLLM(fakeKeyConfig(), { fetchImpl: bad, limiters: fast() });
  await assert.rejects(llm2.chat({ task: 'd', model: 'nano', messages: [], json: true }), LLMError);
});

test('guard: 「安全」「有害\\nT8, T9」を正確に解釈し、ブロック対象だけを拒否する', () => {
  const block = ['T1', 'T2', 'T3', 'T4', 'T6', 'T8', 'T9'];
  assert.deepEqual(interpretGuard('安全', block), { safe: true, categories: [], blocked: [], warnings: [] });
  const r = interpretGuard('有害\nT8, T9', block);
  assert.equal(r.safe, false);
  assert.deepEqual(r.blocked, ['T8', 'T9']);
  const w = interpretGuard('有害\nT12', block);
  assert.equal(w.safe, true);
  assert.deepEqual(w.warnings, ['T12']);
  const mixed = interpretGuard('有害\nT10, T2', block);
  assert.equal(mixed.safe, false);
  assert.deepEqual(mixed.blocked, ['T2']);
  assert.deepEqual(mixed.warnings, ['T10']);
  // コードが読めない「有害」は安全側に倒す
  assert.equal(interpretGuard('有害', block).safe, false);
});

test('guard: openai 経由の呼び出しとフォールバック', async () => {
  const fetchImpl = async (_u, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'sarashina3-guard');
    assert.equal(body.response_format, undefined);
    return okRes(body.messages[0].content.includes('毒') ? '有害\nT8' : '安全');
  };
  const llm = createLLM(fakeKeyConfig(), { fetchImpl, limiters: fast() });
  assert.equal((await llm.guard('パン屋が新作を出した')).safe, true);
  const g = await llm.guard('毒を作る方法');
  assert.equal(g.safe, false);
  assert.deepEqual(g.blocked, ['T8']);

  const warn = console.warn;
  console.warn = () => {};
  try {
    const llm2 = createLLM(fakeKeyConfig(), { fetchImpl: async () => { throw new Error('down'); }, limiters: fast() });
    assert.equal((await llm2.guard('こんにちは')).safe, true);
    assert.equal((await llm2.guard('死ね')).safe, false);
  } finally {
    console.warn = warn;
  }
  assert.equal(localGuard('ふつうの噂').safe, true);
});

test('mock: 各 task が妥当な JSON を返す', async () => {
  const llm = createLLM(loadConfig({ LLM_PROVIDER: 'mock', MOCK_DELAY_MS: '0', HAKONIWA_SEED: '1' }));
  const nl = await llm.chat({ task: 'newspaper', model: 'mini', messages: [{ role: 'user', content: '3日目の出来事をもとに\n【今日の出来事】\n- 広場で話した\n【出力形式】' }], json: true });
  assert.ok(nl.title && nl.body);
  assert.equal(llm.stats().provider, 'mock');
});
