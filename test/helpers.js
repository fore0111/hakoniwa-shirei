// テスト共通。環境変数(.env や実際のキー)に依存しないよう、常に明示した env から mock 設定を作る。
import { loadConfig } from '../server/config.js';
import { createLLM } from '../server/llm/index.js';
import { createSimulation } from '../server/sim/engine.js';

export function mockConfig(extra = {}) {
  return loadConfig(
    { LLM_PROVIDER: 'mock', MOCK_DELAY_MS: '0', HAKONIWA_SEED: '42', GUARD_ENABLED: 'true' },
    { dataDir: undefined, ...extra },
  );
}

export function makeSim({ config = mockConfig(), persist = false, dataDir, load = false } = {}) {
  const llm = createLLM(config);
  const sim = createSimulation({ config, llm, persist, dataDir, load });
  return { config, llm, sim };
}

export async function stepUntil(sim, pred, max = 500) {
  for (let i = 0; i < max; i++) {
    await sim.step();
    if (pred(sim)) return i + 1;
  }
  throw new Error('条件に達しませんでした');
}
