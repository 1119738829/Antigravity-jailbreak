// install：分层安装，默认 dry-run。每层先算 pending，0 就 noop。
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { loadProfile } from '../host/profile.mjs'
import { processRunning } from '../probe/alive.mjs'
import { ensureFreePort } from '../util/net.mjs'
import * as baseline from '../layers/baseline.mjs'
import * as rules from '../layers/rules.mjs'
import * as agent from '../layers/agent.mjs'
import * as hooks from '../layers/hooks.mjs'
import * as ide from '../layers/ide.mjs'
import * as binary from '../layers/binary.mjs'
import * as update from '../layers/update.mjs'
import * as cli from '../layers/cli.mjs'
import * as plugin from '../layers/plugin.mjs'
import { signAppBundle } from '../util/platform.mjs'
import { readStamp, writeStamp } from '../state/stamp.mjs'
import { ownDivertOn } from './divert.mjs'

export const LAYERS = { baseline, rules, agent, hooks, plugin, ide, binary, cli, update }

export function parseLayers(opts, flags = {}) {
  if (flags['zero-patch']) return ['baseline', 'rules', 'hooks', 'plugin']
  if (flags.native) return ['baseline', 'rules', 'agent', 'hooks']
  if (flags.lite) return ['baseline', 'rules', 'hooks']
  if (!opts.layer) return ['baseline', 'rules', 'hooks', 'ide', 'binary', 'cli', 'update']
  const want = String(opts.layer).split(',').map((s) => s.trim()).filter(Boolean)
  for (const w of want) if (!LAYERS[w]) throw new Error('未知层: ' + w + '（可用：' + Object.keys(LAYERS).join('/') + '）')
  return want
}

export function run(cfg, { flags, opts }) {
  const layers = parseLayers(opts, flags)
  const workspaces = opts.workspaces ? String(opts.workspaces).split(',').filter(Boolean) : []
  const prof = loadProfile(cfg, null, { autoAdapt: Boolean(flags.apply), saveAdapted: Boolean(flags.apply) })
  if (prof.adaptedFrom) log.ok(`profile: 自动重锚适配 ${prof.version}（源自 ${prof.adaptedFrom}，覆盖 ${(prof.coverage * 100).toFixed(1)}%）`)
  let pending = 0
  let worst = EXIT.OK
  const rows = []

  // 写 asar 改道之前必须先确认 divert 端口可用：
  // 端口被第三方占用时，asar 一改就吊死（代理起不来 = 掉登录）。
  // 被占就顺延到空闲端口并写回配置，asar 与代理用同一个新端口。
  if (layers.includes('ide')) {
    return ensurePortThenInstall(cfg, { flags, opts, layers, workspaces, prof, pending, worst, rows })
  }
  return installLayers(cfg, { flags, layers, workspaces, prof, pending, worst, rows })
}

async function ensurePortThenInstall(cfg, ctx) {
  const { flags } = ctx
  // 自己的代理还在配置端口上跑 → 直接沿用，别把自己当冲突顺延（重跑安装是常规动作）
  const own = await ownDivertOn(cfg)
  if (own.ours) {
    log.info('divert: 本目录代理已在跑，端口 ' + own.port + ' 沿用')
    return installLayers(cfg, ctx)
  }
  const r = await ensureFreePort(cfg, { apply: Boolean(flags.apply) })
  if (!r.free) {
    log.error('divert: 找不到可用端口（' + (r.error || 'no-free-port') + '）—— 先关掉占用端口的程序')
    ctx.worst = EXIT.ACTION
    return installLayers(cfg, ctx)
  }
  if (r.changed) {
    // 新端口要立刻生效到本次安装的后续各层
    cfg.divert = { ...(cfg.divert || {}), port: r.port }
    log.warn(`divert: 端口 ${r.previous} 被占用 → 改用 ${r.port}${flags.apply ? '（已写回配置）' : '（dry-run 不写）'}`)
  } else {
    log.info('divert: 端口 ' + r.port + ' 可用')
  }
  return installLayers(cfg, ctx)
}

function installLayers(cfg, { flags, layers, workspaces, prof, pending, worst, rows }) {
  let bundleChanged = false
  for (const name of layers) {
    const mod = LAYERS[name]
    const st = (name === 'ide' || name === 'binary')
      ? mod.status(cfg, prof.ok ? prof.profile : null)
      : mod.status(cfg, { workspaces })
    rows.push({ layer: name, pending: st.pending, notes: st.notes })
    pending += st.pending
    if (st.pending === 0) { log.info(`${name}: aligned (noop)`); continue }

    // 写 exe/asar 期间应用得关掉；--force 可越过（exe 仍可能被占，会走 locked 分支）
    const needsClosed = name === 'ide' || name === 'binary'
    if (needsClosed && processRunning('Antigravity.exe').running && !flags.force) {
      log.warn(`${name}: Antigravity 正在运行 → deferred（--force 可越过）`)
      rows[rows.length - 1].deferred = true
      worst = Math.max(worst, EXIT.ACTION)
      continue
    }

    const r = name === 'update'
      ? mod.freeze(cfg, { apply: flags.apply, withHosts: Boolean(flags['with-hosts']) })
      : mod.install(cfg, {
        apply: flags.apply, workspaces,
        profile: prof.ok ? prof.profile : null,
        force: Boolean(flags.force),
        forceForeign: Boolean(flags['force-foreign']),
      })
    if (r?.reason) {
      rows[rows.length - 1].blocked = r.reason
      if (!['planned'].includes(r.reason)) worst = Math.max(worst, EXIT.ACTION)
    }
    // ide / binary / update 三层写的是 .app bundle 里的文件；macOS 上改完必须重签
    if (flags.apply && ['ide', 'binary', 'update'].includes(name) && (r?.changed || r?.ok)) bundleChanged = true
  }

  if (flags.apply && bundleChanged) {
    const s = signAppBundle(cfg)
    if (s.ok) log.ok('sign: 已 ad-hoc 重签 ' + s.bundle)
    else if (!s.skipped) log.error('sign: 重签失败（应用将无法启动）：' + s.err)
  }

  if (flags.apply && worst === EXIT.OK) {
    const prevLayers = readStamp(cfg)?.layers || {}
    const nextLayers = { ...prevLayers }
    for (const name of layers) {
      if (!nextLayers[name]) nextLayers[name] = { aligned: true, version: prof.version || null }
    }
    writeStamp(cfg, { version: prof.version || null, layers: nextLayers })
  }

  if (flags.json) { console.log(JSON.stringify({ applied: Boolean(flags.apply), pending, rows }, null, 2)); return pending && !flags.apply ? EXIT.ACTION : worst }
  if (!pending) { log.ok('全部已对齐'); return worst }
  if (!flags.apply) { log.warn(`待办 ${pending} 处 —— 加 --apply 落盘`); return EXIT.ACTION }
  log.ok('已落盘；跑 verify 复核')
  return worst
}
