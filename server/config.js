// 環境変数の読み込みと既定値。API キーはログに出さないこと。
function int(v, def, min = -Infinity, max = Infinity) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

function bool(v, def) {
  if (v === undefined || v === '') return def;
  return !['false', '0', 'no', 'off'].includes(String(v).toLowerCase());
}

function parseDelay(v) {
  if (v === undefined || v === '') return [50, 300];
  const m = String(v).match(/^(\d+)(?:\s*-\s*(\d+))?$/);
  if (!m) return [50, 300];
  const lo = Number(m[1]);
  const hi = m[2] === undefined ? lo : Number(m[2]);
  return [Math.min(lo, hi), Math.max(lo, hi)];
}

// env は process.env でもテスト用の素のオブジェクトでもよい。
// LLM_PROVIDER を明示した場合はそれが最優先(キーがあっても mock を指定すれば mock)。
export function loadConfig(env = process.env, overrides = {}) {
  const apiKey = (env.SARASHINA_API_KEY || '').trim();
  const explicit = (env.LLM_PROVIDER || '').trim().toLowerCase();
  let provider = explicit || (apiKey ? 'openai' : 'mock');
  let providerNote = '';
  if (provider !== 'openai' && provider !== 'mock') {
    providerNote = `LLM_PROVIDER="${provider}" は未対応のため mock を使います。`;
    provider = 'mock';
  }
  if (provider === 'openai' && !apiKey) {
    providerNote = 'SARASHINA_API_KEY が未設定のため mock で動作します。';
    provider = 'mock';
  }
  const config = {
    port: int(env.PORT, 3939, 0, 65535),
    provider,
    providerNote,
    apiKey,
    baseUrl: (env.SARASHINA_BASE_URL || 'https://api.sarashina.ai/v1').trim().replace(/\/+$/, ''),
    models: {
      mini: env.MODEL_MINI || 'sarashina3-mini',
      nano: env.MODEL_NANO || 'sarashina3-nano',
      guard: env.MODEL_GUARD || 'sarashina3-guard',
    },
    guardEnabled: bool(env.GUARD_ENABLED, true),
    // Sarashina API のレート制限はモデルごと(1 分間のスライディングウィンドウ)
    rpm: {
      mini: int(env.RPM_MINI, 6, 1),
      nano: int(env.RPM_NANO, 60, 1),
      guard: int(env.RPM_GUARD, 6, 1),
    },
    // 会話に使うモデル。mini は 6 RPM しかないので既定は nano
    converseModel: String(env.CONVERSE_MODEL || 'nano').toLowerCase() === 'mini' ? 'mini' : 'nano',
    // guard がこのコードを返したときだけブロックする。他は警告として返す
    guardBlockCategories: String(env.GUARD_BLOCK_CATEGORIES ?? 'T1,T2,T3,T4,T6,T8,T9')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
    retryBaseMs: int(env.RETRY_BASE_MS, 5000, 0),
    tickIntervalMs: int(env.TICK_INTERVAL_MS, 5000, 0),
    batchSize: int(env.BATCH_SIZE, 5, 1, 50),
    maxConversationsPerTick: int(env.MAX_CONVERSATIONS_PER_TICK, 3, 0, 20),
    requestTimeoutMs: int(env.LLM_TIMEOUT_MS, 60000, 1000),
    seed: env.HAKONIWA_SEED || undefined,
    mockDelayMs: parseDelay(env.MOCK_DELAY_MS),
    dataDir: env.DATA_DIR || 'data',
  };
  return { ...config, ...overrides };
}

// ログ出力用。キーは決して含めない。
export function describeConfig(c) {
  return {
    port: c.port,
    provider: c.provider,
    baseUrl: c.provider === 'openai' ? c.baseUrl : '-',
    models: c.models,
    guardEnabled: c.guardEnabled,
    rpm: c.rpm,
    converseModel: c.converseModel,
    guardBlockCategories: c.guardBlockCategories,
    tickIntervalMs: c.tickIntervalMs,
    batchSize: c.batchSize,
    maxConversationsPerTick: c.maxConversationsPerTick,
    apiKey: c.apiKey ? '(設定済み)' : '(なし)',
  };
}
