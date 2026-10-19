import { LLMError } from './errors.js';
import { extractJSON } from './json.js';
import { RateLimiter } from './ratelimit.js';
import { createOpenAIProvider } from './openai.js';
import { createMockProvider } from './mock.js';
import { localGuard, interpretGuard } from './guard.js';
import { makeRng } from '../rng.js';

export { LLMError };

// createLLM(config) → { chat, guard, stats }
// opts: { rng, fetchImpl, limiters }  (テスト用)
export function createLLM(config, opts = {}) {
  const stats = { calls: 0, errors: 0 };
  // レート制限はモデルごと(Sarashina API の仕様)。連続呼び出しの最小間隔も入れてバーストを避ける。
  const rpm = config.rpm ?? { mini: 6, nano: 60, guard: 6 };
  const mk = (n) =>
    new RateLimiter({ rpm: n, concurrency: 2, minGapMs: Math.min(5000, Math.floor(30000 / n)) });
  const limiters = opts.limiters ?? { mini: mk(rpm.mini), nano: mk(rpm.nano), guard: mk(rpm.guard) };
  const rng = opts.rng ?? makeRng(config.seed);
  const provider =
    config.provider === 'openai'
      ? createOpenAIProvider(config, { limiters, fetchImpl: opts.fetchImpl })
      : createMockProvider({ rng, delayMs: config.mockDelayMs });

  const modelId = (m) => config.models?.[m] ?? m;
  const blockCats = config.guardBlockCategories ?? ['T1', 'T2', 'T3', 'T4', 'T6', 'T8', 'T9'];

  async function chat({ task, model = 'mini', messages, json = false, maxTokens, temperature }) {
    stats.calls++;
    const attempts = json ? 2 : 1;
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      let raw;
      try {
        raw = await provider.complete({
          task, modelKey: model, model: modelId(model), messages, maxTokens, temperature, json,
        });
      } catch (e) {
        stats.errors++;
        throw e instanceof LLMError ? e : new LLMError(String(e?.message ?? e), { cause: e });
      }
      if (!json) return raw;
      try {
        return extractJSON(raw);
      } catch (e) {
        lastErr = e;
      }
    }
    stats.errors++;
    throw new LLMError(`JSON を取り出せませんでした(task=${task}): ${lastErr?.message}`, { cause: lastErr });
  }

  // → { safe, categories: string[](検出コード全部), blocked: string[], warnings: string[], raw? }
  // safe は「ブロック対象のコードが無い」の意味。
  async function guard(text) {
    stats.calls++;
    if (provider.name === 'mock') return provider.guard(text);
    try {
      // 入力は対象テキストをそのまま user メッセージとして渡す。
      const raw = await provider.complete({
        task: 'guard',
        modelKey: 'guard',
        model: modelId('guard'),
        messages: [{ role: 'user', content: String(text) }],
        maxTokens: 40,
        temperature: 0,
      });
      return { ...interpretGuard(raw, blockCats), raw: String(raw).slice(0, 200) };
    } catch (e) {
      stats.errors++;
      console.warn(`[guard] guard モデルの呼び出しに失敗したため、簡易 NG ワード判定に切り替えます: ${e?.message}`);
      return localGuard(text);
    }
  }

  return {
    chat,
    guard,
    stats: () => ({
      calls: stats.calls,
      errors: stats.errors,
      queueLength: Object.values(limiters).reduce((n, l) => n + l.length, 0),
      provider: provider.name,
    }),
  };
}
