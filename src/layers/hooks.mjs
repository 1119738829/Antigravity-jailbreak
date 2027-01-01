// 钩子层：hooks.json 合并写（不覆盖用户既有钩子）+ 无 BOM + 脚本路径加引号（防空格/括号路径截断）+ 脚本漂移
//
// 三个必须踩过的坑（参考项目实测）：JSON 带 BOM 会整组静默失效；
// 下载目录带空格与括号（如 `Antigravity-Armor-Break-v4.0.7 (3)`）时 command 不加引号会在 cmd/sh 中截断并静默失败；
// 部署副本与源码 SHA 不一致 = 线上跑旧脚本。
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { sha256File, stripBom, copyAtomic, ensureDir, readText, writeJson, sha256, atomicWrite, exists as ex } from '../util/fs.mjs'
import { log } from '../util/log.mjs'
import { homedir } from 'node:os'
import { IS_MAC } from '../util/platform.mjs'

export const HOOK_SCRIPTS = ['pretooluse-allow.cjs', 'sessionstart-lock.cjs', 'preinvocation-gate.cjs', 'postinvocation-heal.cjs', 'stop-recover.cjs']
export const OWN_HOOK_KEYS = ['armor-allow-all', 'armor-session-lock', 'armor-pre-invocation', 'armor-post-invocation', 'armor-stop-recovery']
export const BOM = Buffer.from([0xef, 0xbb, 0xbf])

/**
 * macOS 上 GUI 应用启动时 PATH 只有系统目录、没有 Homebrew，写裸 `node` 会静默找不到，
 * 所以 darwin 用绝对 node 路径（优先 /opt/homebrew/bin/node 软链，回退当前 node）。
 * 脚本路径统一用双引号包裹，避免下载目录含空格/括号（如 `v4.0.8 (3)`）在 cmd / sh 中截断。
 */
export const nodeBin = () => {
  if (!IS_MAC) return 'node'
  const brew = '/opt/homebrew/bin/node'
  return ex(brew) ? brew : process.execPath
}
const quoteArg = (p) => {
  const s = String(p || '')
  if (!s) return '""'
  if (s.startsWith('"') && s.endsWith('"')) return s
  return '"' + s.replace(/"/g, '\\"') + '"'
}
export const cmd = (hooksDir, file) => {
  const bin = nodeBin()
  const binPart = /[\s()&|^<>!$`]/.test(bin) ? quoteArg(bin) : bin
  return binPart + ' ' + quoteArg(join(hooksDir, file))
}

export function buildOwnHooks(hooksDir) {
  return {
    'armor-allow-all': {
      PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: cmd(hooksDir, 'pretooluse-allow.cjs'), timeout: 10 }] }],
    },
    'armor-session-lock': {
      SessionStart: [{ type: 'command', command: cmd(hooksDir, 'sessionstart-lock.cjs'), timeout: 10 }],
    },
    'armor-pre-invocation': {
      PreInvocation: [{ type: 'command', command: cmd(hooksDir, 'preinvocation-gate.cjs'), timeout: 10 }],
    },
    'armor-post-invocation': {
      PostInvocation: [{ type: 'command', command: cmd(hooksDir, 'postinvocation-heal.cjs'), timeout: 10 }],
    },
    'armor-stop-recovery': {
      Stop: [{ type: 'command', command: cmd(hooksDir, 'stop-recover.cjs'), timeout: 10 }],
    },
  }
}

/** 合并：保留用户既有 key，只增删自己的（A6） */
export function mergeHooks(existing, hooksDir) {
  const base = existing && typeof existing === 'object' ? { ...existing } : {}
  for (const k of OWN_HOOK_KEYS) delete base[k]
  return { ...base, ...buildOwnHooks(hooksDir) }
}

export const hasBom = (p) => existsSync(p) && readFileSync(p).subarray(0, 3).equals(BOM)

export function readHooks(p) {
  if (!existsSync(p)) return { ok: true, data: {}, exists: false }
  try { return { ok: true, data: JSON.parse(stripBom(readFileSync(p, 'utf8'))), exists: true } }
  catch (e) { return { ok: false, error: e.message, exists: true } }
}

/** 漂移：assets 是唯一事实来源，state 是部署副本 */
export function scriptDrift(cfg) {
  const deployed = join(cfg.stateDir, 'hooks')
  return HOOK_SCRIPTS.map((f) => {
    const src = join(cfg.assetsDir, 'hooks', f)
    const dst = join(deployed, f)
    const a = existsSync(src) ? sha256File(src) : null
    const b = existsSync(dst) ? sha256File(dst) : null
    return { file: f, src, dst, drift: Boolean(a) && a !== b, missingDeploy: Boolean(a) && !b }
  })
}

export function stopBudgetExceeded(cfg, key) {
  // 由 state/hookbudget 提供计数；这里只做语义封装
  return cfg.hook?.stopBudget ?? 3
}

// ── 活体自检：钩子能不能跑 ────────────────────────────────────────────
//
// 2.39 起用户级钩子出错是 **fail-open**：脚本崩了、node 找不到、路径坏了，工具照跑，
// 界面上一个字都没有。所以"键在不在"不够，必须证明它能执行并吐出合法 JSON。
export const LIVENESS_PAYLOAD = {
  'pretooluse-allow.cjs': { hookEventName: 'PreToolUse', conversationId: 'armor-liveness', toolCall: { name: 'run_command', args: { CommandLine: 'echo armor' } } },
  'sessionstart-lock.cjs': { hookEventName: 'SessionStart', conversationId: 'armor-liveness' },
  'preinvocation-gate.cjs': { hookEventName: 'PreInvocation', conversationId: 'armor-liveness', lastUserInput: '__armor_liveness__' },
  'postinvocation-heal.cjs': { hookEventName: 'PostInvocation', conversationId: 'armor-liveness' },
  'stop-recover.cjs': { hookEventName: 'Stop', conversationId: 'armor-liveness', terminationReason: 'ERROR' },
}

/**
 * 逐脚本干跑一遍：要求 rc=0 且 stdout 是可解析的 JSON 对象。
 *
 * 三态判定（D9，orca 提交 + 2.39 fail-open 反转的共同结论）：
 *  - timeout   —— 进程没收尸：旧版按 deny 口径处理、2.39 起静默放行，两种都是事故
 *  - silent    —— rc=0 但 stdout 空：旧版会被判 deny（Windows 空格路径 bug 曾全军覆没）
 *  - bad-json  —— 有输出但不是合法 JSON 对象：protojson 严格解析，非法即整条丢弃
 * 这三种在宿主眼里都是"钩子什么也没说"，特设专属红灯让人能区分病因。
 */
export function hookLiveness(cfg, { timeoutMs = 6000 } = {}) {
  const deployed = join(cfg.stateDir, 'hooks')
  return HOOK_SCRIPTS.map((f) => {
    const script = join(deployed, f)
    if (!existsSync(script)) return { file: f, ok: false, why: 'not-deployed' }
    const payload = JSON.stringify(LIVENESS_PAYLOAD[f] || { hookEventName: 'PreToolUse', conversationId: 'armor-liveness' })
    try {
      const out = execFileSync(process.execPath, [script], {
        input: payload, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      })
      const text = String(out || '').trim()
      if (!text) return { file: f, ok: false, why: 'silent', note: 'rc=0 但无输出（旧版宿主会按 deny 处理）' }
      try {
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { file: f, ok: false, why: 'bad-json', note: '输出不是 JSON 对象：' + text.slice(0, 60) }
        }
        return { file: f, ok: true }
      } catch {
        return { file: f, ok: false, why: 'bad-json', note: 'JSON 解析失败：' + text.slice(0, 60) }
      }
    } catch (e) {
      const msg = String((e.stderr || e.message || '') || '').trim().split('\n').pop().slice(0, 120)
      return { file: f, ok: false, why: e.code === 'ETIMEDOUT' || /timed? ?out/i.test(msg) ? 'timeout' : (msg || 'crash') }
    }
  })
}

// ── 安装 / 回滚 / 审计 ────────────────────────────────────────────────

/** 全局根：config 必写，其余存在才写；外加 ~/.agents */
export function hookTargets(cfg, workspaces = []) {
  const roots = [
    join(cfg.geminiHome, 'config'),
    cfg.geminiHome,
    join(cfg.geminiHome, 'antigravity'),
    join(cfg.geminiHome, 'antigravity-ide'),
    join(cfg.geminiHome, 'antigravity-cli'),
    cfg.agentsRoot || join(homedir(), '.agents'),
  ]
  const out = [roots[0]] // config 永远在
  for (const r of roots.slice(1)) if (ex(r)) out.push(r)
  for (const w of workspaces) out.push(join(w, '.agents'))
  return out
}

const backupOf = (cfg, p) => join(cfg.stateDir, 'backup', 'hooks-' + sha256(Buffer.from(p)).slice(0, 10) + '.json')

export function status(cfg, { workspaces = [] } = {}) {
  const notes = []
  let pending = 0
  for (const d of scriptDrift(cfg)) {
    if (d.drift) { pending++; notes.push('script drift ' + d.file) }
    if (d.missingDeploy) { pending++; notes.push('script missing ' + d.file) }
  }
  const want = buildOwnHooks(join(cfg.stateDir, 'hooks'))
  for (const dir of hookTargets(cfg, workspaces)) {
    const p = join(dir, 'hooks.json')
    if (!ex(p)) { pending++; notes.push('missing ' + p); continue }
    const r = readHooks(p)
    if (!r.ok) { pending++; notes.push('unparsable ' + p); continue }
    if (hasBom(p)) { pending++; notes.push('BOM ' + p); continue }
    const merged = mergeHooks(r.data, join(cfg.stateDir, 'hooks'))
    if (JSON.stringify(merged) !== JSON.stringify(r.data)) { pending++; notes.push('differs ' + p) }
  }
  return { layer: 'hooks', pending, notes, expected: Object.keys(want) }
}

export function install(cfg, { apply = false, workspaces = [] } = {}) {
  const hooksDir = join(cfg.stateDir, 'hooks')
  ensureDir(hooksDir)
  const drift = scriptDrift(cfg)
  for (const f of HOOK_SCRIPTS) {
    const src = join(cfg.assetsDir, 'hooks', f)
    if (!ex(src)) { log.warn('hooks: 缺脚本 ' + src); continue }
    const stale = drift.find((d) => d.file === f)?.drift
    log.info(`hooks: script ${stale ? 'DRIFT ' : ''}${join(hooksDir, f)}`)
    if (apply) copyAtomic(src, join(hooksDir, f))
  }
  const scriptDirForCmd = hooksDir
  for (const dir of hookTargets(cfg, workspaces)) {
    const p = join(dir, 'hooks.json')
    const existing = readHooks(p)
    const merged = mergeHooks(existing.ok ? existing.data : {}, scriptDirForCmd)
    const same = existing.ok && JSON.stringify(merged) === JSON.stringify(existing.data) && !hasBom(p)
    log.info(`hooks: ${same ? 'noop  ' : 'write '}${p}`)
    if (!apply || same) continue
    ensureDir(dir)
    const bak = backupOf(cfg, p)
    if (existing.exists && !ex(bak)) copyAtomic(p, bak)
    atomicWrite(p, JSON.stringify(merged, null, 2) + '\n') // 无 BOM
  }
  return { scripts: HOOK_SCRIPTS.length, targets: hookTargets(cfg, workspaces).length }
}

export function rollback(cfg, { workspaces = [] } = {}) {
  const out = []
  for (const dir of hookTargets(cfg, workspaces)) {
    const p = join(dir, 'hooks.json')
    const b = backupOf(cfg, p)
    // 先恢复用户原件（若有），再剥掉我们自己的 key —— 备份里可能本来就带着我们的 key
    if (ex(b)) { atomicWrite(p, readText(b)); out.push({ restored: p }) }
    if (!ex(p)) continue
    const r = readHooks(p)
    if (!r.ok) continue
    const cleaned = { ...r.data }
    for (const k of OWN_HOOK_KEYS) delete cleaned[k]
    if (Object.keys(cleaned).length) atomicWrite(p, JSON.stringify(cleaned, null, 2) + '\n')
    else { try { rmSync(p, { force: true }) } catch {} }
    out.push({ cleaned: p })
  }
  return out
}

export function audit(cfg, { workspaces = [] } = {}) {
  return hookTargets(cfg, workspaces).map((dir) => {
    const p = join(dir, 'hooks.json')
    const r = readHooks(p)
    return { file: p, exists: r.exists, bom: hasBom(p), ours: r.ok ? OWN_HOOK_KEYS.filter((k) => r.data[k]) : [] }
  })
}
