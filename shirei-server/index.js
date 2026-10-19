// 「夜間指令センター」用のローカルサーバ: shirei.html の配信と、通報文のライブ生成 API。
//   node shirei-server/index.js [--no-llm] [--port 3940] [--html <shirei.html>] [--src <srcディレクトリ>] [--target 8]
// LLM(Sarashina nano)は通報文の中身だけを作る。勝敗判定はゲームのルールのまま。
// 生成物は tools/call-rules.js の検証を通ったものだけバッファに入り、足りなければゲーム側がテンプレートで補う。
// API キーは .env の SARASHINA_API_KEY(ログには出さない)。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, describeConfig } from '../server/config.js';
import { createLLM } from '../server/llm/index.js';
import { buildMessages, EXTRA_SPEAKERS, itemsOf, validate } from '../tools/call-rules.js';
import { CELLS, DEFAULT_SRC, ROOT, cellGet, parseTpl } from '../tools/tpl-common.js';

const DEFAULT_HTML = path.join(DEFAULT_SRC, '..', 'shirei.html');
const MAX_N = 20;
const GUARD_EACH = 6; // 一括判定に引っかかったバッチで、1 件ずつ判定する上限
const SERVED_KEEP = 200; // 重複判定用に覚えておく、返却済みの文の数(型ごと)

const typeOf = (cell) => cell.split('.')[0];

function sendJSON(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// opts: { config, llm, enabled, html, srcDir, target, fillMs, idleMs, batch }
export function createShireiApp(opts) {
  const { config, llm } = opts;
  const enabled = !!opts.enabled && !!llm;
  const html = opts.html ?? DEFAULT_HTML;
  const target = opts.target ?? 8; // セルごとに貯めておく件数
  const fillMs = opts.fillMs ?? 1500; // 補充の呼び出し間隔(RPM 制限とは別の、さらに緩いペース)
  const idleMs = opts.idleMs ?? 10 * 60 * 1000; // この時間アクセスが無ければ補充を止める(API を無駄に使わない)
  const batch = opts.batch ?? 10;
  const modelKey = 'nano';

  // 焼き込み済みテンプレートは、話者の一覧と重複判定の比較対象に使う。
  const tpl = parseTpl(fs.readFileSync(path.join(opts.srcDir ?? DEFAULT_SRC, 'r_tpl.js'), 'utf8'));
  const speakers = new Set(EXTRA_SPEAKERS);
  for (const c of CELLS) for (const r of cellGet(tpl, c)) speakers.add(r[0]);

  const buf = Object.fromEntries(CELLS.map((c) => [c, []])); // セル → [{speaker, text}]
  const served = Object.fromEntries(CELLS.map((c) => [typeOf(c), []])); // 型 → 返却済みの文
  const demand = Object.fromEntries(CELLS.map((c) => [c, 0])); // セル → 最後に要求された時刻
  const tried = Object.fromEntries(CELLS.map((c) => [c, 0])); // セル → 最後に生成を試みた時刻
  const stats = { generated: 0, accepted: 0, rejected: 0, reasons: {}, errors: 0 };
  let lastSeen = 0;
  let timer = null;
  let closed = false;
  let filling = false;
  let errStreak = 0;

  const reject = (reason) => {
    stats.rejected++;
    const key = reason.replace(/\(.*$/, '');
    stats.reasons[key] = (stats.reasons[key] ?? 0) + 1;
  };

  const sameTypeTexts = (type) => [
    ...CELLS.filter((k) => typeOf(k) === type).flatMap((k) => cellGet(tpl, k).map((r) => r[1])),
    ...CELLS.filter((k) => typeOf(k) === type).flatMap((k) => buf[k].map((e) => e.text)),
    ...served[type],
  ];

  async function generate(cell) {
    const handRows = cellGet(tpl, cell);
    const shots = [...handRows, ...buf[cell].map((e) => [e.speaker, e.text])].sort(() => Math.random() - 0.5).slice(0, 10);
    const res = await llm.chat({
      task: 'gencall',
      model: modelKey,
      messages: buildMessages(cell, shots, batch, speakers),
      json: true,
      maxTokens: 1800,
      temperature: 0.9,
    });
    const items = itemsOf(res);
    stats.generated += items.length;
    const existing = sameTypeTexts(typeOf(cell));
    const passed = [];
    for (const it of items) {
      const why = validate(cell, it.speaker, it.text, [...existing, ...passed.map((p) => p.text)], speakers);
      if (why) reject(why);
      else passed.push(it);
    }
    // 安全判定はまとめて 1 回(guard は 6RPM)。引っかかったら 1 件ずつ見る(暴力の語で全体が弾かれやすいため)。
    // 1 バッチで見るのは先頭 GUARD_EACH 件まで。残りは捨てる。
    let safe = passed;
    if (passed.length) {
      const g = await llm.guard(passed.map((p) => p.text).join('\n'));
      if (!g.safe) {
        safe = [];
        for (const [i, it] of passed.entries()) {
          if (i >= GUARD_EACH || !(await llm.guard(it.text)).safe) reject('guard');
          else safe.push(it);
        }
      }
    }
    for (const it of safe) {
      if (buf[cell].length >= target * 2) break;
      buf[cell].push({ speaker: it.speaker, text: it.text });
      stats.accepted++;
    }
  }

  // 最近要求されたセル、次に長く試していないセルから 1 つずつ補充する。
  function nextCell() {
    const hot = (c) => (Date.now() - demand[c] < 5 * 60 * 1000 ? 1 : 0);
    const need = CELLS.filter((c) => buf[c].length < target);
    need.sort((a, b) => hot(b) - hot(a) || tried[a] - tried[b] || buf[a].length - buf[b].length);
    return need[0] ?? null;
  }

  async function fillOnce() {
    if (filling || closed) return;
    filling = true;
    timer = null;
    let wait = fillMs;
    try {
      const cell = Date.now() - lastSeen < idleMs ? nextCell() : null;
      if (cell) {
        tried[cell] = Date.now();
        await generate(cell);
        errStreak = 0;
      } else wait = 5000;
    } catch (e) {
      stats.errors++;
      errStreak++;
      wait = Math.min(60000, 5000 * errStreak);
      console.warn(`[shirei] 生成に失敗(${errStreak}回目): ${e?.message}`);
    } finally {
      filling = false;
      if (!closed) {
        timer = setTimeout(fillOnce, wait);
        timer.unref();
      }
    }
  }
  const wake = () => {
    lastSeen = Date.now();
  };
  if (enabled) {
    timer = setTimeout(fillOnce, 0);
    timer.unref();
  }

  function takeCalls(cell, n) {
    demand[cell] = Date.now();
    const out = buf[cell].splice(0, n);
    const type = typeOf(cell);
    served[type].push(...out.map((e) => e.text));
    if (served[type].length > SERVED_KEEP) served[type].splice(0, served[type].length - SERVED_KEEP);
    return out.map((e) => [e.speaker, e.text]);
  }

  function status() {
    return {
      live: enabled,
      provider: enabled ? config.provider : null,
      model: enabled ? config.models[modelKey] : null,
      buffers: Object.fromEntries(CELLS.map((c) => [c, buf[c].length])),
      target,
      stats: { ...stats, reasons: { ...stats.reasons } },
    };
  }

  function serveHtml(req, res) {
    fs.readFile(html, (err, data) => {
      if (err) return sendJSON(res, 404, { error: 'html_not_found' });
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  }

  function route(req, res, url) {
    const { pathname } = url;
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJSON(res, 405, { error: 'method_not_allowed' });
    if (pathname === '/' || pathname === '/index.html' || pathname === '/shirei.html') return serveHtml(req, res);
    if (pathname === '/api/status') {
      wake();
      return sendJSON(res, 200, status());
    }
    if (pathname === '/api/calls') {
      const type = url.searchParams.get('type') ?? '';
      const sev = url.searchParams.get('sev') ?? '';
      const cell = sev ? `${type}.${sev}` : type;
      if (!CELLS.includes(cell)) return sendJSON(res, 400, { error: 'bad_cell', cells: CELLS });
      const n = Math.min(MAX_N, Math.max(1, Number.parseInt(url.searchParams.get('n') ?? '1', 10) || 1));
      if (!enabled) return sendJSON(res, 200, { live: false, cell, items: [] });
      wake();
      return sendJSON(res, 200, { live: true, cell, items: takeCalls(cell, n) });
    }
    return sendJSON(res, 404, { error: 'not_found' });
  }

  const server = http.createServer((req, res) => {
    try {
      route(req, res, new URL(req.url, 'http://localhost'));
    } catch (e) {
      console.error('[shirei] 想定外のエラー:', e?.message ?? e);
      if (!res.headersSent) sendJSON(res, 500, { error: 'internal_error' });
      else res.end();
    }
  });

  const close = () =>
    new Promise((resolve) => {
      closed = true;
      clearTimeout(timer);
      server.close(() => resolve());
      server.closeAllConnections?.();
    });

  return { server, close, status, takeCalls };
}

export async function startShireiServer({ port, host = '127.0.0.1', ...opts }) {
  const app = createShireiApp(opts);
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(port, host, resolve);
  });
  return { ...app, port: app.server.address().port };
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n) => args.includes(`--${n}`);
  const opt = (n, d) => {
    const i = args.indexOf(`--${n}`);
    return i >= 0 && args[i + 1] ? args[i + 1] : d;
  };
  try {
    process.loadEnvFile(path.join(ROOT, '.env'));
  } catch {
    /* .env が無ければキー無し扱い(LLM なし) */
  }
  const config = loadConfig(process.env);
  if (config.providerNote) console.warn(`[config] ${config.providerNote}`);
  console.log('[config]', JSON.stringify(describeConfig(config)));
  const enabled = config.provider === 'openai' && !flag('no-llm');
  const llm = enabled ? createLLM(config) : null;
  const port = Number.parseInt(opt('port', process.env.SHIREI_PORT ?? '3940'), 10);
  const html = path.resolve(opt('html', process.env.SHIREI_HTML ?? DEFAULT_HTML));
  const target = Number.parseInt(opt('target', process.env.SHIREI_TARGET ?? '8'), 10) || 8;
  const srcDir = path.resolve(opt('src', process.env.SHIREI_SRC ?? DEFAULT_SRC));
  const app = await startShireiServer({ config, llm, enabled, html, srcDir, port, target, host: process.env.HOST || '127.0.0.1' });
  console.log(`SHIREI: http://localhost:${app.port}/  (live: ${enabled ? config.models.nano : 'off(テンプレートのみ)'})`);
  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
