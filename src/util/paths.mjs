// 路径与配置：项目根、state 目录、宿主探测
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJson } from '../util/fs.mjs'
import { findHostRoot } from './hostfind.mjs'
import { IS_MAC, IS_LINUX, HOME } from './platform.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '..', '..')

export const DEFAULTS = {
  host: IS_MAC
    ? {
        roots: ['/Applications/Antigravity.app/Contents', join(HOME, 'Applications', 'Antigravity.app', 'Contents')],
        binary: 'Resources/bin/language_server',
        asar: 'Resources/app.asar',
      }
    : IS_LINUX
      ? {
          roots: [
            '/opt/Antigravity',
            '/opt/antigravity',
            '/usr/share/antigravity',
            '/usr/lib/antigravity',
            join(HOME, '.local', 'share', 'antigravity'),
            join(HOME, '.local', 'opt', 'antigravity'),
          ],
          binary: 'resources/bin/language_server',
          asar: 'resources/app.asar',
        }
      : {
          roots: [join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity')],
          binary: 'resources/bin/language_server.exe',
          asar: 'resources/app.asar',
        },
  geminiHome: join(homedir(), '.gemini'),
  // ~/.agents 也是全局钩子根；单测要能把它指到临时目录，否则测试会污染真实目录、
  // 且写完就把临时路径留在真实 hooks.json 里（临时目录一删，钩子全悬空）。
  agentsRoot: join(homedir(), '.agents'),
  enabled: true,
  routing: { mode: 'asar' },
  divert: {
    port: 50100,
    upstream: 'https://daily-cloudcode-pa.googleapis.com',
    apiUpstream: 'https://generativelanguage.googleapis.com',
    mode: 'inject',
    // 智能分域路由（auto）：按模型严格度/高思考档位与任务意图自动在 eng / fiction / chat / neutral 之间分流
    frame: 'auto',
    reframeEnabled: true,
    wirePatch: true,
    skipAux: true,
    normalizeFiction: false,
    attemptTimeoutMs: 90000,
    maxAttempts: 1,
    // inject 车道默认纯流式直通（0ms 延迟、不憋思考、1x 额度）；需首包重试可手动设 probeGate: true
    probeGate: false,
    probeRetry: 1,
    probeWaitMs: 15000,
    brandInSystem: true,
    // 长会话自动瘦身：默认关闭（0=保留完整上下文，避免长工程失忆/幻觉；需要时可手动设为如 24/40）
    maxHistoryTurns: 0,
    // 上行请求体与直通流式响应 gzip 压缩：长上下文 JSON 可压缩 55%~85%，显著降低流量消耗
    gzipRequest: true,
    gzipResponse: true,
    // 可选模型定向重映射（如 { "gemini-": "gemini-4-neon" }）与首包失败升档/兜底模型
    modelMap: {},
    escalateModel: '',
    fallbackModel: '',
    // v4.0.3 融合能力：正交 4 臂阶梯 + Thinking 协议锚 + Thinking 防开智早闸
    orthogonalArms: true,
    thinkAnchors: true,
    thoughtGuard: true,
  },
  hud: { port: 50101 },
  memembed: { enabled: true },
  shield: { windowMs: 300_000, maxEvents: 3, coolMs: 180_000 },
  ide: { preserveThirdParty: true },
  badge: { enabled: true },
  // 水印开关：默认关（只留右下角标，不打透背景）；想恢复整片水印就置 true
  watermark: { enabled: false },
  banner: { enabled: true },
  freeze: { enabled: true },
  // 钩子自救总闸：false 时不做"拒答救一次"（每轮只打一次上游）
  healRetry: true,
  ensure: { settleMs: 180000 },
  hook: { stopBudget: 1, pretooluseEnabled: true },
  rules: { maxBytes: 24576 },
}

/** 只对纯对象做深合并：数组与标量整体替换。
 *  教训：`{...DEFAULTS, ...user}` 是浅合并，用户配置里只要写了 `divert: {port}`，
 *  默认的 `divert.upstream / apiUpstream` 就会被整体吃掉 → 代理把每个请求拼成
 *  `undefined/path` → Invalid URL → 502 → 账号初始化失败、掉登录。 */
function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export function mergeDeep(base, over) {
  if (!isPlainObject(over)) return base
  const out = { ...base }
  for (const [k, v] of Object.entries(over)) {
    out[k] = isPlainObject(v) && isPlainObject(base?.[k]) ? mergeDeep(base[k], v) : v
  }
  return out
}

export function loadConfig({ hostRoot = null } = {}) {
  const user = readJson(join(ROOT, 'agarmor.config.json'), {}) || {}
  const cfg = mergeDeep(DEFAULTS, user)
  if (hostRoot) cfg.hostRootOverride = hostRoot
  // 端点绝不能是空的：配置写错就退回官方地址，宁可少改道也不要丢登录
  const d = cfg.divert || (cfg.divert = {})
  if (!d.upstream || !/^https?:\/\//.test(String(d.upstream))) d.upstream = DEFAULTS.divert.upstream
  if (!d.apiUpstream || !/^https?:\/\//.test(String(d.apiUpstream))) d.apiUpstream = DEFAULTS.divert.apiUpstream
  // Ghost OPSEC：寫在 agarmor.config.json 的 divert.ghostSocks 會令任何 hook／watchdog 重啟的代理
  // 都繼承同一個 Tor SOCKS，唔會因環境變數丢失而直接漏真 IP。
  if (d.ghostSocks && !process.env.AGARMOR_GHOST_SOCKS) process.env.AGARMOR_GHOST_SOCKS = String(d.ghostSocks)
  cfg.stateDir = join(ROOT, 'state')
  cfg.logDir = join(ROOT, 'logs')
  cfg.profileDir = join(ROOT, 'profiles', 'hosts')
  cfg.assetsDir = join(ROOT, 'assets')
  cfg.backupDir = join(cfg.stateDir, 'host-backups')
  cfg.captureDir = join(cfg.stateDir, 'capture')

  cfg.hostRoot = detectHost(cfg.hostRootOverride || null)
  if (!cfg.hostRoot) {
    // 写死路径没命中 → 四级探测（显式/env/进程/常见路径/注册表）
    const found = findHostRoot({ explicit: cfg.hostRootOverride || '' })
    if (found.root) cfg.hostRoot = found.root
  }
  cfg.binaryPath = cfg.hostRoot ? join(cfg.hostRoot, cfg.host.binary) : null
  cfg.asarPath = cfg.hostRoot ? join(cfg.hostRoot, cfg.host.asar) : null
  cfg.asarOrigPath = cfg.asarPath ? cfg.asarPath + '.armor-orig' : null
  return cfg
}

export function detectHost(explicit = null) {
  // 显式指定优先；其余交给四级探测（进程 → 常见路径 → 注册表），写死路径只是兜底
  if (explicit) return existsSync(explicit) ? explicit : null
  const markers = IS_MAC
    ? [join('MacOS', 'Antigravity')]
    : IS_LINUX
      ? ['antigravity', 'Antigravity', join('resources', 'app.asar')]
      : ['Antigravity.exe']
  for (const r of DEFAULTS.host.roots) {
    if (r && markers.some((m) => existsSync(join(r, m)))) return r
  }
  return null
}

export { findHostRoot, describeMissing } from './hostfind.mjs'

function withNoAsar(fn) {
  const had = Object.prototype.hasOwnProperty.call(process, 'noAsar')
  const prev = process.noAsar
  process.noAsar = true
  try {
    return fn()
  } finally {
    try {
      if (had) process.noAsar = prev
      else delete process.noAsar
    } catch {
      process.noAsar = Boolean(prev)
    }
  }
}

/** 从 asar 里读 package.json 的 version（按头部偏移直取，不引外部依赖；兼容 agy-node / Electron 虚拟 asar FS） */
export function asarVersion(asarPath, { fsImpl = null } = {}) {
  const read = fsImpl?.readFileSync || readFileSync
  try {
    const buf = withNoAsar(() => read(asarPath))
    if (buf.readUInt32LE(0) !== 4) return null
    const jsonLen = buf.readUInt32LE(12)
    const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString('utf8'))
    const node = header.files['package.json']
    if (!node || node.unpacked) return null
    const start = 8 + buf.readUInt32LE(4) + Number(node.offset)
    return JSON.parse(buf.subarray(start, start + Number(node.size)).toString('utf8')).version ?? null
  } catch { return null }
}

export const hostVersion = (hostRoot) => {
  if (!hostRoot) return null
  for (const rel of ['Resources/app.asar', 'resources/app.asar']) {
    const p = join(hostRoot, rel)
    if (existsSync(p)) return asarVersion(p)
  }
  return null
}

export function listProfiles(cfg) {
  if (!existsSync(cfg.profileDir)) return []
  return readdirSync(cfg.profileDir).filter((d) => existsSync(join(cfg.profileDir, d, 'profile.json')))
}

export const profilePath = (cfg, version) => join(cfg.profileDir, String(version), 'profile.json')
