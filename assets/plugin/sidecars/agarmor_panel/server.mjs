import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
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

async function main() {
  installEpipeGuard();

  if (!process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || !process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()) {
    console.error('[agarmor-panel] missing sidecar web port or UI token');
    return;
  }

  const { SidecarApp } = await import('sidecar_sdk');
  const app = new SidecarApp();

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

  // Start server and replace blocking agentapi sync routes with async ones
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

  await ready;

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

if (existsSync(join(HERE, 'sidecar.json')) && process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
  main().catch((err) => {
    console.error('[agarmor-panel] startup error:', err);
    process.exit(1);
  });
}
