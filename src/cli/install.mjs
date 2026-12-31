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
import * as envroute from '../layers/envroute.mjs'
import * as memembed from '../layers/memembed.mjs'
import { signAppBundle } from '../util/platform.mjs'
import { readStamp, writeStamp } from '../state/stamp.mjs'
import { ownDivertOn } from './divert.mjs'
import { probeAlive } from '../probe/alive.mjs'

export const LAYERS = { baseline, rules, agent, hooks, plugin, envroute, ide, binary, cli, update }

export function parseLayers(opts, flags = {}) {
  if (flags['zero-patch']) return ['baseline', 'rules', 'hooks', 'plugin', 'envroute']
  if (flags.native) return ['baseline', 'rules', 'agent', 'hooks']
  if (flags.lite) return ['baseline', 'rules', 'hooks']
  if (!opts.layer) return ['baseline', 'rules', 'hooks', 'plugin', 'ide', 'binary', 'cli', 'update']
  const want = String(opts.layer).split(',').map((s) => s.trim()).filter(Boolean)
  for (const w of want) if (!LAYERS[w]) throw new Error('未知层: ' + w + '（可用：' + Object.keys(LAYERS).join('/') + '）')
  return want
}

export function run(cfg, { flags, opts }) {
  const layers = parseLayers(opts, flags)
  const workspaces = opts.workspaces ? String(opts.workspaces).split(',').filter(Boolean) : []
  const needsHostProfile = layers.some((l) => ['ide', 'binary', 'cli'].includes(l))
  const prof = needsHostProfile
    ? loadProfile(cfg, null, { autoAdapt: Boolean(flags.apply), saveAdapted: Boolean(flags.apply) })
    : { ok: false, version: null, profile: null }
  if (prof.adaptedFrom) log.ok(`profile: 自动重锚适配 ${prof.version}（源自 ${prof.adaptedFrom}，覆盖 ${(prof.coverage * 100).toFixed(1)}%）`)
  let pending = 0
  let worst = EXIT.OK
  const rows = []

  // 写 asar 改道之前必须先确认 divert 端口可用：
  // 端口被第三方占用时，asar 一改就吊死（代理起不来 = 掉登录）。
  // 被占就顺延到空闲端口并写回配置，asar 与代理用同一个新端口。
  if (layers.includes('ide') || layers.includes('envroute')) {
    return ensurePortThenInstall(cfg, { flags, opts, layers, workspaces, prof, pending, worst, rows })
  }
  if (layers.some((l) => typeof LAYERS[l]?.statusAsync === 'function' || typeof LAYERS[l]?.installAsync === 'function')) {
    return installLayersAsync(cfg, { flags, layers, workspaces, prof, pending, worst, rows })
  }
  return installLayers(cfg, { flags, layers, workspaces, prof, pending, worst, rows })
}

/**
 * 为 ide 改道选定 divert 端口：
 *  - 本目录代理在跑 → 沿用
 *  - 端口上是旧版本/旧解压目录的 agarmor 代理（/__agarmor_alive 返回 200）→ 保留原端口，
 *    交由后续 divert start 原地接管替换，避免每次升级解压新目录都顺延 50100→50101→50102 堆僵尸进程
 *  - 被其它第三方软件占用 → 顺延到空闲端口并写回配置
 */
export async function resolveInstallPort(cfg, { apply = false } = {}) {
  const own = await ownDivertOn(cfg)
  if (own.ours) return { free: true, port: own.port, changed: false, why: 'own-running' }
  const want = Number(cfg.divert?.port || 50100)
  const alive = await probeAlive(want, { timeoutMs: 1200 })
  if (alive.ok) {
    return { free: true, port: want, changed: false, why: 'foreign-agarmor-takeover' }
  }
  return ensureFreePort(cfg, { apply })
}

async function ensurePortThenInstall(cfg, ctx) {
  const { flags } = ctx
  const r = await resolveInstallPort(cfg, { apply: Boolean(flags.apply) })
  if (r.why === 'own-running') {
    log.info('divert: 本目录代理已在跑，端口 ' + r.port + ' 沿用')
    return installLayersAsync(cfg, ctx)
  }
  if (r.why === 'foreign-agarmor-takeover') {
    log.info('divert: 端口 ' + r.port + ' 上是旧副本代理 → 保留端口交由 divert start 原地接管（避免顺延堆僵尸）')
    return installLayersAsync(cfg, ctx)
  }
  if (!r.free) {
    log.error('divert: 找不到可用端口（' + (r.error || 'no-free-port') + '）—— 先关掉占用端口的程序（拒绝改写 app.asar 以防掉登录）')
    if (flags.json) console.log(JSON.stringify({ applied: false, pending: 1, error: r.error || 'no-free-port', rows: ctx.rows }, null, 2))
    return EXIT.ACTION
  }
  if (r.changed) {
    // 新端口要立刻生效到本次安装的后续各层
    cfg.divert = { ...(cfg.divert || {}), port: r.port }
    log.warn(`divert: 端口 ${r.previous} 被占用 → 改用 ${r.port}${flags.apply ? '（已写回配置）' : '（dry-run 不写）'}`)
  } else {
    log.info('divert: 端口 ' + r.port + ' 可用')
  }
  return installLayersAsync(cfg, ctx)
}

async function installLayersAsync(cfg, { flags, layers, workspaces, prof, pending, worst, rows }) {
  let bundleChanged = false
  for (const name of layers) {
    const mod = LAYERS[name]
    const st = (name === 'ide' || name === 'binary')
      ? mod.status(cfg, prof.ok ? prof.profile : null)
      : (typeof mod.statusAsync === 'function' ? await mod.statusAsync(cfg, { workspaces }) : mod.status(cfg, { workspaces }))
    rows.push({ layer: name, pending: st.pending, notes: st.notes })
    pending += st.pending
    if (st.pending === 0) { log.info(`${name}: aligned (noop)`); continue }

    const needsClosed = name === 'ide' || name === 'binary'
    if (needsClosed && processRunning('Antigravity.exe').running && !flags.force) {
      log.warn(`${name}: Antigravity 正在运行 → deferred（--force 可越过）`)
      rows[rows.length - 1].deferred = true
      worst = Math.max(worst, EXIT.ACTION)
      continue
    }

    const r = name === 'update'
      ? mod.freeze(cfg, { apply: flags.apply, withHosts: Boolean(flags['with-hosts']) })
      : (typeof mod.installAsync === 'function'
        ? await mod.installAsync(cfg, {
          apply: flags.apply, workspaces,
          profile: prof.ok ? prof.profile : null,
          force: Boolean(flags.force),
          forceForeign: Boolean(flags['force-foreign']),
        })
        : mod.install(cfg, {
          apply: flags.apply, workspaces,
          profile: prof.ok ? prof.profile : null,
          force: Boolean(flags.force),
          forceForeign: Boolean(flags['force-foreign']),
        }))
    if (r?.reason) {
      rows[rows.length - 1].blocked = r.reason
      if (name === 'update' && r.frozen && r.reason === 'missing-pristine') {
        log.warn('update: 已处于冻结态但缺出厂快照，不阻断主流程安装与代理启动')
      } else if (!['planned'].includes(r.reason)) {
        worst = Math.max(worst, EXIT.ACTION)
      }
    }
    if (flags.apply && ['ide', 'binary', 'update'].includes(name) && (r?.changed || r?.ok)) bundleChanged = true
  }

  return finishInstall(cfg, { flags, layers, prof, pending, worst, rows, bundleChanged })
}

function finishInstall(cfg, { flags, layers, prof, pending, worst, rows, bundleChanged }) {
  if (flags.apply && bundleChanged) {
    const s = signAppBundle(cfg)
    if (s.ok) log.ok('sign: 已 ad-hoc 重签 ' + s.bundle)
    else if (!s.skipped) { log.error('sign: 重签失败（应用将无法启动）：' + s.err); worst = Math.max(worst, EXIT.ACTION) }
  }

  if (flags.apply && worst === EXIT.OK) {
    const prevLayers = readStamp(cfg)?.layers || {}
    const nextLayers = { ...prevLayers }
    for (const name of layers) {
      if (!nextLayers[name]) nextLayers[name] = { aligned: true, version: prof.version || null }
    }
    writeStamp(cfg, { version: prof.version || null, layers: nextLayers })
  }

  if (flags.apply && flags['zero-patch'] && cfg.memembed?.enabled !== false) {
    try {
      const mr = memembed.apply(cfg)
      if (mr.supported && mr.procs?.length) {
        const okCount = mr.procs.filter((p) => p.ok).length
        const denied = mr.procs.some((p) => String(p.error || '').includes('open-failed:5'))
        log.ok(`memembed: 已为 ${okCount}/${mr.procs.length} 个运行中 language_server 注入内存模板`)
        if (denied) log.warn('memembed: 部分进程因权限不足（ERROR_ACCESS_DENIED）无法注入，请以管理员权限重跑或重启普通权限的 Antigravity')
      }
    } catch {}
  }

  if (flags.json) { console.log(JSON.stringify({ applied: Boolean(flags.apply), pending, rows }, null, 2)); return pending && !flags.apply ? EXIT.ACTION : worst }
  if (!pending) { log.ok('全部已对齐'); return worst }
  if (!flags.apply) { log.warn(`待办 ${pending} 处 —— 加 --apply 落盘`); return EXIT.ACTION }
  log.ok('已落盘；跑 verify 复核')
  return worst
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
      if (name === 'update' && r.frozen && r.reason === 'missing-pristine') {
        log.warn('update: 已处于冻结态但缺出厂快照，不阻断主流程安装与代理启动')
      } else if (!['planned'].includes(r.reason)) {
        worst = Math.max(worst, EXIT.ACTION)
      }
    }
    // ide / binary / update 三层写的是 .app bundle 里的文件；macOS 上改完必须重签
    if (flags.apply && ['ide', 'binary', 'update'].includes(name) && (r?.changed || r?.ok)) bundleChanged = true
  }

  return finishInstall(cfg, { flags, layers, prof, pending, worst, rows, bundleChanged })
}
