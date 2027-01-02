import { execFile } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applySettingsPatch,
  readSnapshot,
  resetShield,
  restartProxy,
} from './kit_bridge.mjs';
import { createPanelHtml, PANEL_VERSION } from './ui.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const UI_HTML = createPanelHtml();

const FALLBACK_PRELOAD_JS = `(function(){
  const injected = (typeof window.__ANTIGRAVITY_SIDECAR_CONFIG__ === 'object' && window.__ANTIGRAVITY_SIDECAR_CONFIG__) || null;
  const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__) || window.location.search || '';
  const search = rawSearch && !rawSearch.startsWith('?') ? ('?' + rawSearch) : rawSearch;
  const params = new URLSearchParams(search);
  const token = (injected && typeof injected.token === 'string' ? injected.token : null) ?? params.get('token');
  const conversationId = (injected && typeof injected.conversationId === 'string' ? injected.conversationId : null) ?? params.get('conversationId');
  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'theme-change' && event.data.payload && event.data.payload.cssVariables) {
      for (const [k, v] of Object.entries(event.data.payload.cssVariables)) {
        document.documentElement.style.setProperty(k, v);
      }
    }
  });
  function secureFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (token) headers.set('X-Sidecar-Token', token);
    return fetch(url, { ...options, headers });
  }
  window.sidecar = window.sidecar || {
    conversationId,
    fetch: secureFetch,
    getWorkspaceUris: async () => [],
    onWorkspaceChange: () => () => {},
  };
})();\n`;

export class FallbackSidecarApp {
  #token;
  #port;
  #server = null;
  #pages = new Map();
  #apis = new Map();

  constructor({ port, token } = {}) {
    const portStr = port != null ? String(port) : process.env.ANTIGRAVITY_SIDECAR_WEB_PORT;
    if (portStr == null || portStr === '') {
      throw new Error('Missing ANTIGRAVITY_SIDECAR_WEB_PORT');
    }
    this.#port = Number.parseInt(portStr, 10);
    this.#token = token != null ? String(token) : (process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '');
  }

  get address() {
    return this.#server ? this.#server.address() : null;
  }

  page(path, handler) {
    this.#pages.set(path, handler);
  }

  api(path, handler, method = 'POST') {
    if (!this.#apis.has(path)) this.#apis.set(path, new Map());
    this.#apis.get(path).set(String(method).toUpperCase(), handler);
  }

  #validateToken(req, url) {
    if (url.pathname === '/preload.js') return true;
    if (!this.#token) return true;
    const provided = req.headers['x-sidecar-token'] || url.searchParams.get('token');
    return provided === this.#token;
  }

  run() {
    if (!this.#pages.has('/preload.js')) {
      this.#pages.set('/preload.js', () => FALLBACK_PRELOAD_JS);
    }
    const server = createServer(async (req, res) => {
      const url = new URL(req.url || '/', `http://127.0.0.1:${this.#port || 80}`);
      if (req.method !== 'GET' && !this.#validateToken(req, url)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      if (req.method === 'GET' && this.#pages.has(url.pathname)) {
        try {
          const content = await this.#pages.get(url.pathname)();
          const isJS = url.pathname.endsWith('.js');
          res.writeHead(200, { 'Content-Type': isJS ? 'application/javascript; charset=utf-8' : 'text/html; charset=utf-8' });
          res.end(content);
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(err?.message || 'internal error');
        }
        return;
      }
      if (this.#apis.has(url.pathname)) {
        const methodMap = this.#apis.get(url.pathname);
        if (!methodMap.has(req.method)) {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Method Not Allowed' }));
          return;
        }
        const handler = methodMap.get(req.method);
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const data = {};
            for (const [k, v] of url.searchParams.entries()) {
              if (k.toLowerCase() !== 'token') data[k] = v;
            }
            if (body) Object.assign(data, JSON.parse(body));
            const result = await handler(data);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: err?.message || String(err) }));
          }
        });
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });

    return new Promise((resolveDone, reject) => {
      server.once('error', reject);
      this.#server = server.listen(this.#port, '127.0.0.1', () => {
        console.log(`[agarmor-panel] fallback sidecar listening on 127.0.0.1:${server.address().port}`);
        resolveDone(server);
      });
    });
  }

  close() {
    return new Promise((resolveDone) => {
      if (!this.#server) { resolveDone(); return; }
      try { this.#server.closeAllConnections?.(); } catch {}
      this.#server.close(() => resolveDone());
    });
  }
}

function installEpipeGuard() {
  const isEpipe = (err) => err?.code === 'EPIPE';
  for (const stream of [process.stdout, process.stderr]) {
    stream?.on?.('error', (err) => { if (!isEpipe(err)) throw err; });
  }
  const fatal = (err) => {
    if (isEpipe(err)) return;
    try { console.error('[agarmor-panel] fatal:', err); } catch {}
    process.exit(1);
  };
  process.on('uncaughtException', fatal);
  process.on('unhandledRejection', fatal);
}

function runAgentApi(args, { projectId, timeout } = {}) {
  const childEnv = { ...process.env };
  if (projectId) childEnv.ANTIGRAVITY_PROJECT_ID = projectId;
  const exe = process.env.ANTIGRAVITY_AGENTAPI_EXE;
  const file = exe || 'agentapi';
  const execArgs = exe ? ['agentapi', ...args] : args;
  return new Promise((resolveDone, reject) => {
    execFile(file, execArgs, { encoding: 'utf8', env: childEnv, windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...(timeout && { timeout }) }, (err, stdout) => {
      if (err) { reject(err); return; }
      try {
        const out = String(stdout ?? '').trim();
        resolveDone(out ? JSON.parse(out) : {});
      } catch (parseErr) {
        reject(parseErr);
      }
    });
  });
}

function startSelfReloadWatcher(directory, onChanged) {
  const pluginDir = resolve(directory, '../..');
  const snapshot = () => {
    try {
      const files = readdirSync(directory).filter((n) => /\.(mjs|js|json)$/.test(n)).sort();
      return JSON.stringify([...files.map((n) => join(directory, n)), join(pluginDir, 'plugin.json')].map((f) => {
        const st = statSync(f);
        return [f, st.mtimeMs, st.size];
      }));
    } catch {
      return null;
    }
  };
  let base = snapshot();
  let pending = null;
  let changedAt = 0;
  const timer = setInterval(() => {
    const cur = snapshot();
    if (cur === null || cur === base) { pending = null; return; }
    if (base === null) { base = cur; return; }
    if (cur !== pending) { pending = cur; changedAt = Date.now(); return; }
    if (Date.now() - changedAt < 1200) return;
    clearInterval(timer);
    onChanged();
  }, 1500);
  timer.unref?.();
  return () => clearInterval(timer);
}

export async function createSidecarInstance({ forceFallback = false, port, token } = {}) {
  let app = null;
  if (!forceFallback) {
    try {
      const { SidecarApp } = await import('sidecar_sdk');
      app = new SidecarApp();
    } catch (err) {
      console.warn('[agarmor-panel] sidecar_sdk unavailable or incomplete env, using built-in HTTP fallback:', err?.message || err);
    }
  }
  if (!app) {
    app = new FallbackSidecarApp({ port, token });
  }

  app.page('/', () => UI_HTML);
  app.page('/index.html', () => UI_HTML);

  app.api('/api/state', async () => {
    const snap = await readSnapshot();
    return { ...snap, uiVersion: PANEL_VERSION };
  }, 'POST');

  app.api('/api/update', async (data) => {
    const snap = await applySettingsPatch(data || {});
    return { ...snap, uiVersion: PANEL_VERSION };
  }, 'POST');

  app.api('/api/shield/reset', () => resetShield(), 'POST');
  app.api('/api/proxy/restart', () => restartProxy(), 'POST');

  const ready = app.run();
  app.api('/_sidecar/send-message', (data = {}) => {
    const args = ['send-message'];
    if (data.title) args.push('--title', data.title);
    args.push(data.conversationId, data.message);
    return runAgentApi(args, { projectId: data.projectId });
  }, 'POST');
  app.api('/_sidecar/new-conversation', (data = {}) =>
    runAgentApi(['new-conversation', '--model', data.model || 'flash', data.message], { projectId: data.projectId }), 'POST');
  app.api('/_sidecar/get-conversation-metadata', (data = {}) =>
    runAgentApi(['get-conversation-metadata', data.conversationId]), 'POST');

  const server = await ready;
  return { app, server };
}

async function main() {
  installEpipeGuard();

  if (!process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || !process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()) {
    console.error('[agarmor-panel] missing sidecar web port or UI token');
    return;
  }

  const { app } = await createSidecarInstance();

  let stopping = false;
  const shutdown = (reason) => {
    if (stopping) return;
    stopping = true;
    stopWatch();
    console.log('[agarmor-panel] stopping:', reason);
    app.close().finally(() => process.exit(0));
  };
  const stopWatch = startSelfReloadWatcher(HERE, () => shutdown('files changed'));
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => shutdown(sig));
}

// 宿主可能经由目录联接 / 符号链接（例如 ~/.gemini -> 其他盘）以不同于本文件真实路径的形式启动本进程，
// 直接比较字符串会让入口判定失败、进程静默退出（宿主报 "exited prematurely before becoming ready"）。
// 按 realpath + Windows 大小写不敏感比较，与 Powertools 的 isDirectRun 保持一致。
export function isEntrypointPath(metaUrl, argv1, { realpath = realpathSync, platform = process.platform } = {}) {
  if (!argv1) return false;
  const norm = (p) => {
    let r = resolve(p);
    try { r = realpath(r); } catch {}
    return platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(fileURLToPath(metaUrl)) === norm(argv1);
}

const isEntrypoint = isEntrypointPath(import.meta.url, process.argv[1]);
if (isEntrypoint && existsSync(join(HERE, 'sidecar.json')) && process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
  main().catch((err) => {
    console.error('[agarmor-panel] startup error:', err);
    process.exit(1);
  });
}
