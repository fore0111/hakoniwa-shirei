// Sarashina API(OpenAI 互換 Chat Completions)クライアント。
// 確認済み: POST {baseUrl}/chat/completions、Authorization: Bearer、不明なパラメータは 400 で拒否される。
// 送ってよいのは model, messages, max_completion_tokens(1〜8000), temperature, top_p, seed, stop, response_format だけ。
// API キーはヘッダにだけ載せ、エラーメッセージやログには出さない。
import { LLMError } from './errors.js';

const MAX_429_RETRIES = 3;
const MIN_TOKENS = 1;
const MAX_TOKENS = 8000;

// Retry-After は返されない想定だが、あれば尊重する。
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.min(120000, Math.max(0, secs * 1000));
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.min(120000, Math.max(0, date - now));
  return null;
}

// 429 の待ち時間: base * 2^attempt (5s, 10s, 20s) + ジッタ
export function backoffMs(attempt, base = 5000, rand = Math.random) {
  return base * 2 ** attempt + Math.floor(rand() * base * 0.2);
}

// limiters: { mini, nano, guard } それぞれ RateLimiter(モデルごとの RPM 制限)
export function createOpenAIProvider(config, { limiters, fetchImpl = globalThis.fetch } = {}) {
  const url = `${config.baseUrl}/chat/completions`;
  let responseFormatOk = true; // 400 で拒否されたら、以後このセッションでは送らない

  async function request(limiter, body) {
    let rfRetried = false;
    for (let attempt = 0; ; ) {
      let res;
      try {
        res = await limiter.schedule(() =>
          fetchImpl(url, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(config.requestTimeoutMs ?? 60000),
          }),
        );
      } catch (e) {
        throw new LLMError(`ネットワークエラー: ${e?.name}: ${e?.message}`, { cause: e });
      }
      if (res.status === 429 && attempt < MAX_429_RETRIES) {
        const hinted = parseRetryAfter(res.headers?.get?.('retry-after'));
        const wait = Math.max(hinted ?? 0, backoffMs(attempt, config.retryBaseMs ?? 5000));
        attempt++;
        limiter.penalize(wait);
        try {
          await res.arrayBuffer();
        } catch {
          /* 無視 */
        }
        continue;
      }
      if (res.status === 400 && body.response_format && !rfRetried) {
        // response_format 非対応の可能性。一度だけ外して再試行する。
        rfRetried = true;
        try {
          await res.arrayBuffer();
        } catch {
          /* 無視 */
        }
        delete body.response_format;
        const out = await request(limiter, body);
        responseFormatOk = false;
        return out;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new LLMError(`HTTP ${res.status}: ${text.slice(0, 300)}`, { status: res.status });
      }
      let data;
      try {
        data = await res.json();
      } catch (e) {
        throw new LLMError('応答が JSON ではありません', { cause: e });
      }
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new LLMError('応答に choices[0].message.content がありません');
      return content;
    }
  }

  return {
    name: 'openai',
    // modelKey: 'mini' | 'nano' | 'guard'(レート制限の単位)、model: モデル ID。戻り値は応答テキスト。
    async complete({ modelKey, model, messages, maxTokens, temperature, json }) {
      const body = { model, messages };
      if (maxTokens) body.max_completion_tokens = Math.min(MAX_TOKENS, Math.max(MIN_TOKENS, Math.floor(maxTokens)));
      if (temperature !== undefined) body.temperature = temperature;
      if (json && responseFormatOk) body.response_format = { type: 'json_object' };
      const limiter = limiters[modelKey] ?? limiters.nano;
      return request(limiter, body);
    },
    get responseFormatOk() {
      return responseFormatOk;
    },
  };
}
