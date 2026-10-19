// HTTP サーバ: 静的配信(public/)、REST API、SSE。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig, describeConfig } from './config.js';
import { createLLM } from './llm/index.js';
import { createSimulation, SimError } from './sim/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MAX_BODY = 100 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function sendJSON(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new SimError(413, 'body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new SimError(400, 'invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(PUBLIC_DIR, '.' + path.posix.normalize('/' + rel));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not Found');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

export function createApp({ sim }) {
  const clients = new Set();

  const broadcast = (name, data) => {
    const msg = `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(msg);
  };
  const forwards = ['tick', 'event', 'rumor', 'newspaper', 'relationships', 'control', 'state'];
  const handlers = forwards.map((name) => [name, (data) => broadcast(name, data)]);
  for (const [name, fn] of handlers) sim.on(name, fn);
  const pingTimer = setInterval(() => {
    for (const c of clients) c.write(': ping\n\n');
  }, 15000);
  pingTimer.unref();

  function handleStream(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`event: state\ndata: ${JSON.stringify(sim.snapshot())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
  }

  async function route(req, res, url) {
    const { pathname } = url;
    const method = req.method;
    if (pathname === '/api/stream' && method === 'GET') return handleStream(req, res);
    if (pathname === '/api/state' && method === 'GET') return sendJSON(res, 200, sim.snapshot());
    if (pathname === '/api/events' && method === 'GET') {
      const limit = Number.parseInt(url.searchParams.get('limit') ?? '200', 10);
      return sendJSON(res, 200, sim.getEvents(Number.isFinite(limit) ? limit : 200));
    }
    const m = pathname.match(/^\/api\/villagers\/([^/]+)$/);
    if (m && method === 'GET') {
      const detail = sim.villagerDetail(decodeURIComponent(m[1]));
      if (!detail) return sendJSON(res, 404, { error: 'villager_not_found' });
      return sendJSON(res, 200, detail);
    }
    if (pathname === '/api/control' && method === 'POST') {
      const body = await readBody(req);
      return sendJSON(res, 200, await sim.control(body));
    }
    if (pathname === '/api/rumor' && method === 'POST') {
      const body = await readBody(req);
      return sendJSON(res, 200, await sim.injectRumor(body));
    }
    if (pathname === '/api/world-event' && method === 'POST') {
      const body = await readBody(req);
      return sendJSON(res, 200, await sim.addWorldEvent(body));
    }
    if (pathname.startsWith('/api/')) return sendJSON(res, 404, { error: 'not_found' });
    if (method === 'GET' || method === 'HEAD') return serveStatic(req, res, pathname);
    return sendJSON(res, 405, { error: 'method_not_allowed' });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      await route(req, res, url);
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof SimError) return sendJSON(res, e.status, { error: e.code, ...e.extra });
      console.error('[server] 想定外のエラー:', e?.message ?? e);
      sendJSON(res, 500, { error: 'internal_error' });
    }
  });

  const close = () =>
    new Promise((resolve) => {
      clearInterval(pingTimer);
      for (const [name, fn] of handlers) sim.off(name, fn);
      for (const c of clients) c.end();
      clients.clear();
      server.close(() => resolve());
      server.closeAllConnections?.();
    });

  return { server, close };
}

export async function startServer({ config, sim, port = config.port, host = '127.0.0.1' }) {
  const app = createApp({ sim });
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(port, host, resolve);
  });
  return { ...app, port: app.server.address().port };
}

async function main() {
  const config = loadConfig(process.env);
  if (config.providerNote) console.warn(`[config] ${config.providerNote}`);
  console.log('[config]', JSON.stringify(describeConfig(config)));
  const llm = createLLM(config);
  const sim = createSimulation({ config, llm });
  const app = await startServer({ config, sim, host: process.env.HOST || '127.0.0.1' });
  console.log(`HAKONIWA: http://localhost:${app.port}/  (provider: ${llm.stats().provider})`);
  const shutdown = async () => {
    await sim.shutdown();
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
