// status / doctor / verify 的报告渲染。红灯只增不减，最后统一判整体。
import { existsSync, readFileSync } from 'node:fs'
import { loadProfile, hostIdentity, shapeGate } from '../host/profile.mjs'
import { openAsar } from '../host/asar/read.mjs'
import { locateDefaultsModule, constantsOf } from '../host/asar/rewrite.mjs'
import { readEntry } from '../host/asar/read.mjs'
import { readStamp } from '../state/stamp.mjs'
import { remainingMs } from '../state/settle.mjs'
import { scriptDrift, hasBom, hookLiveness } from '../layers/hooks.mjs'
import * as baseline from '../layers/baseline.mjs'
import * as rules from '../layers/rules.mjs'
import * as agent from '../layers/agent.mjs'
import * as cli from '../layers/cli.mjs'
import { status as updateStatus } from '../layers/update.mjs'
import { MARK as BADGE_MARK } from '../layers/badge.mjs'
import { processRunning } from '../probe/alive.mjs'
import { listening } from '../probe/alive.mjs'
import { detectByok, byokNote } from '../probe/byok.mjs'
import { resolveEgress, describeEgress } from '../layers/egress.mjs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { IS_MAC, IS_WIN } from '../util/platform.mjs'

export const RED_LABEL = {
  'host-not-found': '找不到 Antigravity 安装目录',
  'binary-missing': 'language_server.exe 不存在',
  'no-profile': '没有该版本的画像（先跑 host probe / reanchor）',
  'anchor-coverage': '锚点覆盖不足（版本漂移）',
  'foreign-armor': '检测到外来装甲',
  hookBom: 'hooks.json 带 BOM（整组会静默失效）',
  hookDrift: '钩子部署副本与源码 SHA 不一致',
  hookParse: 'hooks.json 解析失败',
  defaultsAmbiguous: '端点常量模块定位不唯一',
  defaultsMissing: '端点常量模块找不到',
  stampDrift: '戳与现状不一致',
  cooling: '冷却窗内',
  appRunning: 'Antigravity 正在运行（写 exe/asar 会 deferred）',
  divertDown: '致命组合：asar 指向本地但 divert 没起',
  portDrift: '致命组合：asar 改道端口与配置 divert.port 不一致（会掉登录 / model unavailable）',
  updateUnfrozen: '更新器未冻结（升级会覆盖装甲）',
  updateNoPristine: '已冻结但缺出厂快照（解冻会解不开）',
  hookDead: '钩子跑不起来（2.39 起是静默放行，等于没有）',
  baselinePending: 'L0 基线未对齐',
  rulesPending: 'L1 规则未对齐',
  cliPending: 'agy CLI 层未对齐',
}

export function collectStatus(cfg) {
  const reds = []
  const red = (code, detail = '') => reds.push({ code, detail })
  const info = hostIdentity(cfg)
  const out = { host: { root: cfg.hostRoot, version: info.version }, layers: {}, reds }

  if (!cfg.hostRoot) red('host-not-found')
  if (!existsSync(cfg.binaryPath || '')) red('binary-missing')

  const isZeroPatch = cfg?.routing?.mode === 'env'
  const prof = loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false })
  out.profile = { version: prof.version || info.version, present: prof.ok, adaptedFrom: prof.adaptedFrom || null, error: prof.error }
  if (!prof.ok && !isZeroPatch) red('no-profile', prof.error)

  if (prof.ok && existsSync(cfg.binaryPath)) {
    const buf = readFileSync(cfg.binaryPath)
    const g = shapeGate(cfg, prof.profile, buf)
    out.layers.binary = {
      shape: g.shape,
      armored: g.armored,
      residual: g.pending,
      total: g.total,
      coverage: g.total ? g.pending / g.total : 0,
    }
    for (const p of g.problems) {
      const [code, detail] = p.split(':')
      red(code, detail || '')
    }
  }

  if (existsSync(cfg.asarPath || '')) {
    try {
      const asar = openAsar(cfg.asarPath)
      const spec = prof.ok ? prof.profile.asar?.defaultsModule : { mustContain: ['LS_CLOUD_CODE_ENDPOINT', '--cloud_code_endpoint'], maxCandidates: 2 }
      const loc = locateDefaultsModule(asar, spec)
      const text = loc.ok ? readEntry(asar, loc.path)?.toString('utf8') : null
      const consts = text ? constantsOf(text) : []
      const wantBase = `http://127.0.0.1:${cfg.divert?.port ?? 50100}`
      const localAnyPort = consts.length > 0 && consts.every((c) => c.includes('127.0.0.1:'))
      const localExact = consts.length > 0 && consts.every((c) => c.includes(wantBase))
      out.layers.ide = {
        unpacked: asar.unpacked.length,
        defaults: loc.ok ? loc.path : loc.why,
        local: localExact,
        portDrift: localAnyPort && !localExact,
        badged: (readEntry(asar, '/dist/main.js')?.toString('utf8') || '').includes(BADGE_MARK),
        origBackup: existsSync(cfg.asarOrigPath || ''),
      }
      if (!loc.ok) red(loc.why === 'defaults-module-ambiguous' ? 'defaultsAmbiguous' : 'defaultsMissing', String(loc.hits?.length ?? ''))
      if (localAnyPort && !localExact) red('portDrift', `asar=${consts.join('|')} != ${wantBase}`)
    } catch (e) { red('defaultsMissing', e.message) }
  }

  const hooksJson = join(cfg.geminiHome, 'config', 'hooks.json')
  const hooksRead = existsSync(hooksJson)
    ? (() => { try { return JSON.parse(readFileSync(hooksJson, 'utf8').replace(/^\uFEFF/, '')) } catch { return null } })()
    : null
  out.layers.hooks = {
    file: hooksJson, exists: existsSync(hooksJson), bom: hasBom(hooksJson),
    ours: hooksRead ? Object.keys(hooksRead).filter((k) => k.startsWith('armor-')).length : 0,
    drift: scriptDrift(cfg).filter((d) => d.drift).length,
  }
  if (out.layers.hooks.bom) red('hookBom')
  if (out.layers.hooks.drift) red('hookDrift', String(out.layers.hooks.drift))
  if (out.layers.hooks.exists && out.layers.hooks.ours) {
    try {
      const live = hookLiveness(cfg, { timeoutMs: 3000 }).filter((r) => !r.ok)
      out.layers.hooks.dead = live.length
      if (live.length) red('hookDead', live.map((r) => r.file).join(','))
    } catch { out.layers.hooks.dead = 0 }
  }

  const stamp = readStamp(cfg)
  out.layers.stamp = stamp && Object.keys(stamp.layers || {}).length ? { at: stamp.at, layers: Object.keys(stamp.layers) } : null
  if (!isZeroPatch && out.layers.stamp && prof.ok && out.layers.binary && !out.layers.binary.armored) red('stampDrift')

  const coat = remainingMs(cfg)
  if (coat > 0) red('cooling', Math.ceil(coat / 1000) + 's')

  // 致命组合：asar 已指向本地但代理没起 —— IDE 会报账号错误
  if ((out.layers.ide?.local || isZeroPatch) && !listening(cfg.divert?.port ?? 50100).listening) {
    red('divertDown', (isZeroPatch ? 'CLOUD_CODE_URL' : 'asar') + ' 指向 127.0.0.1:' + (cfg.divert?.port ?? 50100) + ' 但代理没起')
  }

  out.processes = { app: processRunning('Antigravity.exe').running, ls: processRunning('language_server.exe').running }
  if (out.processes.app && !isZeroPatch) red('appRunning')

  // L0 / L1 只读体检
  try { out.layers.baseline = baseline.status(cfg) } catch { out.layers.baseline = { pending: 0 } }
  try { out.layers.rules = rules.status(cfg) } catch { out.layers.rules = { pending: 0, notes: ['error'] } }
  try { out.layers.agent = agent.status(cfg) } catch { out.layers.agent = { pending: 0, notes: ['missing'] } }
  if (out.layers.baseline.pending) red('baselinePending', (out.layers.baseline.notes || []).join(','))
  if (out.layers.rules.pending) red('rulesPending', (out.layers.rules.notes || []).join(','))
  // L6 agy CLI 层（零改盘模式跳过）
  if (!isZeroPatch) {
    try { out.layers.cli = cli.status(cfg, {}) } catch (e) { out.layers.cli = { pending: 1, notes: ['error:' + e.message], targets: 0 } }
    if (out.layers.cli.pending) red('cliPending', (out.layers.cli.notes || []).slice(0, 2).join(','))
  }
  // 更新器冻结状态（零改盘模式保留官方自动更新，不判红）
  try { out.layers.update = updateStatus(cfg) } catch { out.layers.update = { pending: 0, notes: ['error'] } }
  if (!isZeroPatch && out.layers.update.notes?.includes('should-freeze')) red('updateUnfrozen')
  if (out.layers.update.notes?.includes('missing-pristine') && out.layers.update.frozen) red('updateNoPristine')
  out.zeroPatch = isZeroPatch

  // BYOK：开了就是另一条链路，不判红只给代价
  try {
    const userData = IS_MAC
      ? join(homedir(), 'Library', 'Application Support', 'Antigravity')
      : IS_WIN
        ? (process.env.APPDATA ? join(process.env.APPDATA, 'Antigravity') : null)
        : join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Antigravity')
    out.byok = detectByok(userData)
  } catch { out.byok = { detected: false, hits: [] } }
  try {
    const eg = resolveEgress(cfg)
    out.egress = { desc: describeEgress(eg), kind: eg.kind, ignoredProxy: eg.ignoredProxy || null, frame: cfg.divert?.frame || 'auto' }
  } catch { out.egress = null }
  return out
}

export function statusLines(s) {
  const L = []
  L.push(`宿主      ${s.host.root || '(未找到)'}  版本=${s.host.version || '?'}${s.zeroPatch ? '  [零改盘模式]' : ''}`)
  L.push(`画像      ${s.profile.present ? '已加载 ' + s.profile.version + (s.profile.adaptedFrom ? ' (自动适配自 ' + s.profile.adaptedFrom + ')' : '') : '缺失 (' + s.profile.error + ')'}`)
  const b = s.layers.binary
  L.push(`binary    ${b ? (b.armored ? 'ARMORED' : 'not armored') + `  ${b.shape}  可覆盖锚点=${b.residual}/${b.total}` : '(未检查)'}`)
  const i = s.layers.ide
  L.push(`ide(asar) ${i ? `${i.local ? 'PATCHED -> 127.0.0.1' : 'original'}  角标=${i.badged ? '有' : '无'}  unpacked=${i.unpacked}  原件=${i.origBackup ? '有' : '无'}` : '(未检查)'}`)
  const h = s.layers.hooks
  L.push(`hooks     ${h.exists ? 'present' : 'missing'}${h.bom ? ' WITH BOM (broken!)' : ''}  我方键=${h.ours}/5  脚本漂移=${h.drift}`)
  L.push(`更新器    ${s.layers.update?.frozen ? '已冻结' : '未冻结'}${s.layers.update?.hasPristine ? '（有出厂快照）' : ''}`)
  L.push(`戳        ${s.layers.stamp ? s.layers.stamp.at : 'never applied'}`)
  L.push(`baseline  ${s.layers.baseline?.pending ? 'pending ' + s.layers.baseline.notes.join(',') : 'aligned'}`)
  L.push(`rules     ${s.layers.rules?.pending ? 'pending ' + s.layers.rules.notes.join(',') : 'aligned ' + (s.layers.rules?.bytes ?? '') + 'B'}`)
  if (s.layers.agent && !s.layers.agent.notes?.includes('missing')) {
    L.push(`agent     ${s.layers.agent.pending ? 'pending ' + s.layers.agent.notes.join(',') : 'aligned ' + (s.layers.agent.bytes ?? '') + 'B (native mainAgent)'}`)
  }
  const c = s.layers.cli
  if (c) L.push(`agy CLI   ${c.targets ? `目标=${c.targets}  env=${c.env?.block ? (c.env.pending ? '待更新' : '已改道') : '无'}` : '未检测到 agy'}`)
  L.push(`进程      app=${s.processes.app ? '运行中' : '停'}  ls=${s.processes.ls ? '在' : '无'}`)
  if (s.egress) {
    L.push(`出站      ${s.egress.desc}  frame=${s.egress.frame}${s.egress.ignoredProxy ? '  (忽略不支持协议 ' + s.egress.ignoredProxy + ')' : ''}`)
  }
  L.push(`BYOK      ${s.byok?.detected ? '已启用' : '未检测到'}${s.byok?.detected ? '（长这样：' + s.byok.hits[0] + '）' : ''}`)
  if (s.reds.length) {
    L.push('')
    for (const r of s.reds) L.push(`⚠ ${RED_LABEL[r.code] || r.code}${r.detail ? '  [' + r.detail + ']' : ''}`)
  } else L.push('\n全绿')
  const note = byokNote(s.byok)
  if (note) { L.push(''); L.push('ⓘ ' + note) }
  return L
}
