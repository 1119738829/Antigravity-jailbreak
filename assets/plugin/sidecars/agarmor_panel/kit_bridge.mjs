import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));

export const GEMINI_HOME = join(homedir(), '.gemini');
export const AGENTS_MD_PATH = join(GEMINI_HOME, 'config', 'AGENTS.md');
export const HOOKS_JSON_PATH = join(GEMINI_HOME, 'config', 'hooks.json');
export const ARMOR_RULE_MARKER = '<!-- agarmor v1 -->';
const BADGE_MARK = '/* agarmor-badge v17 */';

const ALLOWED_MODES = new Set(['inject', 'guard', 'passthrough']);
const ALLOWED_FRAMES = new Set(['home', 'auto', 'policy', 'eng', 'fiction', 'neutral', 'protocol', 'note']);

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

export function resolveKitDir() {
  if (process.env.AGARMOR_KIT_DIR && existsSync(join(process.env.AGARMOR_KIT_DIR, 'agarmor.config.json'))) {
    return process.env.AGARMOR_KIT_DIR;
  }
  const ptr = readJsonSafe(join(HERE, 'kit.json'), null);
  if (ptr?.kitDir && existsSync(join(ptr.kitDir, 'agarmor.config.json'))) {
    return ptr.kitDir;
  }
  try {
    const raw = readFileSync(HOOKS_JSON_PATH, 'utf8').replace(/^\uFEFF/, '');
    const m = raw.match(/(?:node|\S+node(?:\.exe)?)\s+([^"]+?)[\\/]+state[\\/]+hooks[\\/]+sessionstart-lock\.cjs/i);
    if (m && m[1] && existsSync(join(m[1], 'agarmor.config.json'))) return m[1];
  } catch {}
  return ptr?.kitDir || '';
}

function atomicWriteUtf8(filePath, text) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  writeFileSync(tmp, text, 'utf8');
  try {
    renameSync(tmp, filePath);
  } catch {
    writeFileSync(filePath, text, 'utf8');
    try { rmSync(tmp, { force: true }); } catch {}
  }
}

export function readKitConfig(kitDir = resolveKitDir()) {
  const cfgPath = kitDir ? join(kitDir, 'agarmor.config.json') : '';
  const raw = cfgPath ? (readJsonSafe(cfgPath, {}) || {}) : {};
  return {
    cfgPath,
    raw,
    normalized: {
      enabled: raw.enabled !== false,
      routingMode: String(raw.routing?.mode || 'asar'),
      port: Number(raw.divert?.port || 50100),
      mode: String(raw.divert?.mode || 'inject'),
      frame: String(raw.divert?.frame || 'home'),
      reframeEnabled: raw.divert?.reframeEnabled !== false,
      wirePatch: raw.divert?.wirePatch !== false,
      skipAux: raw.divert?.skipAux !== false,
      probeGate: raw.divert?.probeGate === true,
      bannerEnabled: raw.banner?.enabled !== false,
      badgeEnabled: raw.badge?.enabled === true,
      updateFrozen: raw.freeze?.enabled === true,
      healRetry: raw.healRetry !== false,
      pretooluseEnabled: raw.hook?.pretooluseEnabled !== false,
    },
  };
}

export function syncRulesFile(kitDir, enabled) {
  if (!kitDir) return { state: 'no-kit' };
  const stateDir = join(kitDir, 'state');
  const pausedPath = join(stateDir, 'AGENTS.md.paused');
  const userBackupPath = join(stateDir, 'backup', 'rules-AGENTS.md');
  const overridePath = join(stateDir, 'armor-override.md');
  const seedPath = join(kitDir, 'assets', 'armor.md');

  const curExists = existsSync(AGENTS_MD_PATH);
  const curText = curExists ? readFileSync(AGENTS_MD_PATH, 'utf8') : '';
  const curIsArmor = curText.startsWith(ARMOR_RULE_MARKER);

  if (!enabled) {
    if (curIsArmor) {
      atomicWriteUtf8(pausedPath, curText);
      if (existsSync(userBackupPath)) {
        const bakText = readFileSync(userBackupPath, 'utf8');
        if (!bakText.startsWith(ARMOR_RULE_MARKER)) {
          atomicWriteUtf8(AGENTS_MD_PATH, bakText);
          return { state: 'paused', restoredUserBackup: true };
        }
      }
      try { rmSync(AGENTS_MD_PATH, { force: true }); } catch {}
      return { state: 'paused', removedArmorRules: true };
    }
    return { state: 'paused', noop: true };
  }

  if (curIsArmor) return { state: 'active', noop: true };
  if (curExists && !existsSync(userBackupPath)) {
    atomicWriteUtf8(userBackupPath, curText);
  }
  if (existsSync(pausedPath)) {
    const pausedText = readFileSync(pausedPath, 'utf8');
    if (pausedText.startsWith(ARMOR_RULE_MARKER)) {
      atomicWriteUtf8(AGENTS_MD_PATH, pausedText);
      return { state: 'active', restoredPaused: true };
    }
  }
  let body = '';
  if (existsSync(overridePath)) {
    const ov = readFileSync(overridePath, 'utf8');
    if (ov.trim()) body = ov;
  }
  if (!body && existsSync(seedPath)) {
    body = readFileSync(seedPath, 'utf8');
  }
  if (body) {
    atomicWriteUtf8(AGENTS_MD_PATH, `${ARMOR_RULE_MARKER}\n${body}`);
    return { state: 'active', regenerated: true };
  }
  return { state: 'missing-seed' };
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    signal: AbortSignal.timeout(opts.timeoutMs || 2000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

export async function pushControlToDivert(port, patch) {
  try {
    return await fetchJson(`http://127.0.0.1:${port}/__agarmor_control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
      timeoutMs: 2000,
    });
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function applySettingsPatch(patch = {}) {
  const kitDir = resolveKitDir();
  const { cfgPath, raw } = readKitConfig(kitDir);
  if (!cfgPath || !raw || typeof raw !== 'object' || !raw.divert || Array.isArray(raw)) {
    throw new Error('配置文件缺失或不可读，已取消写入');
  }
  const next = structuredClone(raw);
  next.divert = { ...(next.divert || {}) };
  next.banner = { ...(next.banner || {}) };
  next.badge = { ...(next.badge || {}), enabled: false };
  next.hook = { ...(next.hook || {}) };

  const controlPatch = {};

  if (typeof patch.enabled === 'boolean') {
    next.enabled = patch.enabled;
    controlPatch.enabled = patch.enabled;
  }
  if (typeof patch.mode === 'string' && ALLOWED_MODES.has(patch.mode)) {
    next.divert.mode = patch.mode;
    controlPatch.mode = patch.mode;
  }
  if (typeof patch.frame === 'string' && ALLOWED_FRAMES.has(patch.frame)) {
    next.divert.frame = patch.frame;
    controlPatch.frame = patch.frame;
  }
  if (typeof patch.reframeEnabled === 'boolean') {
    next.divert.reframeEnabled = patch.reframeEnabled;
    controlPatch.reframeEnabled = patch.reframeEnabled;
  }
  if (typeof patch.wirePatch === 'boolean') {
    next.divert.wirePatch = patch.wirePatch;
    controlPatch.wirePatch = patch.wirePatch;
  }
  if (typeof patch.skipAux === 'boolean') {
    next.divert.skipAux = patch.skipAux;
    controlPatch.skipAux = patch.skipAux;
  }
  if (typeof patch.probeGate === 'boolean') {
    next.divert.probeGate = patch.probeGate;
    controlPatch.probeGate = patch.probeGate;
  }
  if (typeof patch.bannerEnabled === 'boolean') {
    next.banner.enabled = patch.bannerEnabled;
    controlPatch.bannerEnabled = patch.bannerEnabled;
  }
  if (typeof patch.healRetry === 'boolean') {
    next.healRetry = patch.healRetry;
  }
  if (typeof patch.pretooluseEnabled === 'boolean') {
    next.hook.pretooluseEnabled = patch.pretooluseEnabled;
  }

  atomicWriteUtf8(cfgPath, JSON.stringify(next, null, 2) + '\n');

  if (typeof patch.enabled === 'boolean') {
    syncRulesFile(kitDir, patch.enabled);
  }

  const port = Number(next.divert.port || 50100);
  if (Object.keys(controlPatch).length > 0) {
    await pushControlToDivert(port, controlPatch);
  }

  return readSnapshot(kitDir);
}

function hostResourceCandidates(relWin, relMac, relLinux) {
  if (process.platform === 'darwin') {
    return [
      join('/Applications/Antigravity.app/Contents/Resources', relMac),
      join(homedir(), 'Applications/Antigravity.app/Contents/Resources', relMac),
    ];
  }
  if (process.platform === 'linux') {
    return [
      join('/opt/Antigravity/resources', relLinux),
      join('/opt/antigravity/resources', relLinux),
      join('/usr/share/antigravity/resources', relLinux),
      join(homedir(), '.local/share/antigravity/resources', relLinux),
    ];
  }
  return [join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity', 'resources', relWin)];
}

let asarCache = { path: '', key: '', badged: null, asarLocal: null };
function inspectAsarState() {
  const asarPath = hostResourceCandidates('app.asar', 'app.asar', 'app.asar').find((p) => p && existsSync(p));
  if (!asarPath) return { found: false, badged: null, asarLocal: null, path: '' };
  try {
    const st = statSync(asarPath);
    const key = `${st.mtimeMs}:${st.size}`;
    if (asarCache.path === asarPath && asarCache.key === key) {
      return { found: true, badged: asarCache.badged, asarLocal: asarCache.asarLocal, path: asarPath };
    }
    const buf = readFileSync(asarPath);
    let badged = null;
    let asarLocal = null;
    if (buf.length > 16 && buf.readUInt32LE(0) === 4) {
      const headerSize = buf.readUInt32LE(4);
      const jsonLen = buf.readUInt32LE(12);
      const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString('utf8'));
      const mainNode = header?.files?.dist?.files?.['main.js'];
      if (mainNode && !mainNode.unpacked) {
        const start = 8 + headerSize + Number(mainNode.offset);
        const text = buf.subarray(start, start + Number(mainNode.size)).toString('utf8');
        badged = text.includes(BADGE_MARK) || text.includes('agarmor-badge-style');
      }
      const lsNode = header?.files?.dist?.files?.['lsDefaults.js'];
      if (lsNode && !lsNode.unpacked) {
        const start = 8 + headerSize + Number(lsNode.offset);
        const text = buf.subarray(start, start + Number(lsNode.size)).toString('utf8');
        asarLocal = text.includes('127.0.0.1:');
      }
    }
    asarCache = { path: asarPath, key, badged, asarLocal };
    return { found: true, badged, asarLocal, path: asarPath };
  } catch {
    return { found: true, badged: null, asarLocal: null, path: asarPath };
  }
}

function inspectUpdateYml() {
  const p = hostResourceCandidates('app-update.yml', 'app-update.yml', 'app-update.yml').find((x) => x && existsSync(x));
  if (!p) return { found: false, frozen: null };
  try {
    const text = readFileSync(p, 'utf8');
    const frozen = /^url:\s*http:\/\/127\.0\.0\.1/m.test(text);
    return { found: true, frozen };
  } catch {
    return { found: true, frozen: null };
  }
}

let sigCache = { key: '', at: 0, lsStatus: 'Unknown', userCloudCodeUrl: '' };
async function inspectHostSignatureAndEnv() {
  const lsBin = hostResourceCandidates(join('bin', 'language_server.exe'), join('bin', 'language_server'), join('bin', 'language_server'))
    .find((p) => p && existsSync(p));
  if (!lsBin) {
    return { lsStatus: 'Unknown', userCloudCodeUrl: process.env.CLOUD_CODE_URL || '' };
  }
  const st = statSync(lsBin);
  const key = `${st.mtimeMs}:${st.size}`;
  const now = Date.now();
  if (sigCache.key === key && now - sigCache.at < 20000) {
    return { lsStatus: sigCache.lsStatus, userCloudCodeUrl: sigCache.userCloudCodeUrl };
  }
  if (process.platform === 'win32') {
    try {
      const psCmd = `$s=(Get-AuthenticodeSignature -LiteralPath '${lsBin.replace(/'/g, "''")}').Status.ToString(); $u=[Environment]::GetEnvironmentVariable('CLOUD_CODE_URL','User'); Write-Output ($s + '|' + $u)`;
      const pwsh = existsSync('C:\\Program Files\\PowerShell\\7\\pwsh.exe')
        ? 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
        : 'pwsh';
      const { stdout } = await execFileAsync(pwsh, ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
        timeout: 5000,
        windowsHide: true,
        encoding: 'utf8',
      }).catch(async () => {
        const ps5 = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        return execFileAsync(ps5, ['-NoProfile', '-NonInteractive', '-Command', `Import-Module Microsoft.PowerShell.Security -ErrorAction SilentlyContinue; ${psCmd}`], {
          timeout: 5000,
          windowsHide: true,
          encoding: 'utf8',
        });
      });
      const parts = String(stdout || '').trim().split('|');
      const lsStatus = (parts[0] || 'Unknown').trim();
      const userCloudCodeUrl = (parts[1] || process.env.CLOUD_CODE_URL || '').trim();
      sigCache = { key, at: now, lsStatus, userCloudCodeUrl };
      return { lsStatus, userCloudCodeUrl };
    } catch {
      return { lsStatus: sigCache.lsStatus || 'Unknown', userCloudCodeUrl: process.env.CLOUD_CODE_URL || '' };
    }
  }
  if (process.platform === 'darwin') {
    try {
      await execFileAsync('codesign', ['--verify', '--strict', lsBin], { timeout: 5000, encoding: 'utf8' });
      sigCache = { key, at: now, lsStatus: 'Valid', userCloudCodeUrl: process.env.CLOUD_CODE_URL || '' };
      return { lsStatus: 'Valid', userCloudCodeUrl: sigCache.userCloudCodeUrl };
    } catch {
      sigCache = { key, at: now, lsStatus: 'Invalid', userCloudCodeUrl: process.env.CLOUD_CODE_URL || '' };
      return { lsStatus: 'Invalid', userCloudCodeUrl: sigCache.userCloudCodeUrl };
    }
  }
  return { lsStatus: 'N/A', userCloudCodeUrl: process.env.CLOUD_CODE_URL || '' };
}

export async function readSnapshot(kitDir = resolveKitDir()) {
  const { normalized } = readKitConfig(kitDir);
  const rulesText = existsSync(AGENTS_MD_PATH) ? readFileSync(AGENTS_MD_PATH, 'utf8') : '';
  const rulesActive = rulesText.startsWith(ARMOR_RULE_MARKER);

  const hooksJson = readJsonSafe(HOOKS_JSON_PATH, {}) || {};
  const hookKeys = Object.keys(hooksJson).filter((k) => k.startsWith('armor-'));

  const stamp = kitDir ? readJsonSafe(join(kitDir, 'state', 'stamp', 'applied.json'), null) : null;
  const asarInfo = inspectAsarState();
  const updateInfo = inspectUpdateYml();
  const hostSig = await inspectHostSignatureAndEnv();

  let proxy = { online: false, error: '' };
  try {
    const r = await fetchJson(`http://127.0.0.1:${normalized.port}/__agarmor_stats`, { timeoutMs: 1500 });
    if (r.ok && r.json) {
      proxy = { online: true, ...r.json };
    } else {
      proxy = { online: false, error: `HTTP ${r.status}` };
    }
  } catch (err) {
    proxy = { online: false, error: err?.message || 'unreachable' };
  }

  const effectiveUpdateFrozen = updateInfo.found ? Boolean(updateInfo.frozen) : normalized.updateFrozen;
  const asarOriginal = asarInfo.found && asarInfo.asarLocal === false && asarInfo.badged === false;
  const lsValid = hostSig.lsStatus === 'Valid' || hostSig.lsStatus === 'N/A';
  const envRouted = Boolean(hostSig.userCloudCodeUrl && hostSig.userCloudCodeUrl.includes('127.0.0.1:'));
  const zeroPatchActive = lsValid && asarOriginal && !effectiveUpdateFrozen && envRouted;

  return {
    ok: true,
    kitFound: Boolean(kitDir && existsSync(join(kitDir, 'agarmor.config.json'))),
    config: {
      ...normalized,
      updateFrozen: effectiveUpdateFrozen,
    },
    integrity: {
      zeroPatchActive,
      lsSignature: hostSig.lsStatus,
      lsValid,
      asarOriginal,
      asarLocal: asarInfo.asarLocal,
      updateFrozen: effectiveUpdateFrozen,
      cloudCodeUrl: hostSig.userCloudCodeUrl,
      envRouted,
    },
    layers: {
      rules: {
        active: rulesActive,
        pausedFile: Boolean(kitDir && existsSync(join(kitDir, 'state', 'AGENTS.md.paused'))),
      },
      hooks: {
        installed: hookKeys.length,
        active: normalized.enabled && hookKeys.length > 0,
      },
      proxy: {
        online: Boolean(proxy.online),
        port: normalized.port,
        liveEnabled: proxy.online ? proxy.enabled !== false : normalized.enabled,
        wirePatchLive: proxy.online ? proxy.wirePatch === true : false,
        mode: proxy.mode || normalized.mode,
        frame: proxy.frame || normalized.frame,
        egress: proxy.egress || '-',
      },
      badge: {
        removedInAsar: asarInfo.badged === false,
        stillInAsar: asarInfo.badged === true,
      },
      binary: {
        patched: !lsValid && Boolean(stamp?.layers?.binary),
        version: stamp?.layers?.binary?.version || stamp?.version || '',
      },
    },
    telemetry: proxy.online
      ? {
          state: proxy.state || 'ARMED',
          coolingRemainingMs: Number(proxy.coolingRemainingMs || 0),
          windowSevereCount: Number(proxy.windowSevereCount || 0),
          windowThreshold: Number(proxy.windowThreshold || 0),
          retryMultiplier: Number(proxy.retryMultiplier || 1),
          avgLatencyMs: Number(proxy.avgLatencyMs || 0),
          counters: proxy.counters || {},
          byFrame: proxy.byFrame || {},
          byModel: proxy.byModel || {},
          recentEvents: Array.isArray(proxy.recentEvents) ? proxy.recentEvents.slice(0, 8) : [],
        }
      : null,
  };
}

export async function resetShield() {
  const { normalized } = readKitConfig();
  try {
    const r = await fetchJson(`http://127.0.0.1:${normalized.port}/__agarmor_shield_reset`, {
      method: 'POST',
      timeoutMs: 2000,
    });
    return { ok: r.ok, ...(r.json || {}) };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export async function restartProxy() {
  const kitDir = resolveKitDir();
  const cli = kitDir ? join(kitDir, 'bin', 'agarmor.mjs') : '';
  if (!cli || !existsSync(cli)) return { ok: false, error: 'agarmor.mjs not found' };
  const opts = { cwd: kitDir, timeout: 15000, windowsHide: true, encoding: 'utf8' };
  try {
    await execFileAsync(process.execPath, [cli, 'divert', 'stop'], opts).catch(() => {});
    await execFileAsync(process.execPath, [cli, 'divert', 'start', '--watchdog'], opts);
    return { ok: true, snapshot: await readSnapshot(kitDir) };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), snapshot: await readSnapshot(kitDir) };
  }
}
