// ensure：幂等自愈。分支表见架构 §7，一字不许改。
import { existsSync, readFileSync } from 'node:fs'
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { loadProfile } from '../host/profile.mjs'
import { processRunning } from '../probe/alive.mjs'
import * as binary from '../layers/binary.mjs'
import * as update from '../layers/update.mjs'
import * as scrub from '../layers/scrub.mjs'
import { cooling, remainingMs } from '../state/settle.mjs'
import * as baseline from '../layers/baseline.mjs'
import * as rules from '../layers/rules.mjs'
import * as agent from '../layers/agent.mjs'
import * as hooks from '../layers/hooks.mjs'
import * as ide from '../layers/ide.mjs'
import * as cli from '../layers/cli.mjs'
import * as plugin from '../layers/plugin.mjs'
import * as envroute from '../layers/envroute.mjs'
import * as memembed from '../layers/memembed.mjs'
import { signAppBundle } from '../util/platform.mjs'

const SOFT = { baseline, rules, hooks, cli }

export function run(cfg, { flags }) {
  const zeroPatch = Boolean(flags['zero-patch'] || (!flags.lite && !flags.native && cfg?.routing?.mode === 'env'))
  const liteOnly = Boolean(flags.lite || flags.native || zeroPatch)
  const prof = liteOnly
    ? { ok: false, version: null, profile: null }
    : loadProfile(cfg, null, { autoAdapt: Boolean(flags.apply), saveAdapted: Boolean(flags.apply) })
  if (prof.adaptedFrom) log.ok(`profile: 自动重锚适配 ${prof.version}（源自 ${prof.adaptedFrom}，覆盖 ${(prof.coverage * 100).toFixed(1)}%）`)
  let worst = EXIT.OK
  let bundleChanged = false
  const rows = []

  if (cooling(cfg) && !flags.force) {
    const left = Math.ceil(remainingMs(cfg) / 1000)
    log.warn(`冷却窗内还剩 ${left}s（--force 可越过）`)
    if (flags.json) console.log(JSON.stringify({ applied: false, skipped: 'cooling', remainingMs: remainingMs(cfg), remainingSec: left, rows }, null, 2))
    return EXIT.SKIP
  }

  // 二进制层判定（--lite / --native 零宿主修改模式跳过）
  if (!liteOnly) {
  if (!prof.ok) {
    log.error('画像不可用: ' + prof.error)
    worst = Math.max(worst, EXIT.ACTION)
    rows.push({ layer: 'binary', state: 'blocked:no-profile' })
  } else {
    const st = binary.status(cfg, prof.profile)
    rows.push({ layer: 'binary', state: st.pending ? 'pending:' + st.notes.join(',') : 'aligned' })
    if (st.notes.includes('need-reanchor')) { log.error('blocked: need-reanchor（形状 foreign，不瞎打）'); worst = Math.max(worst, EXIT.ACTION) }
    else if (st.notes.includes('foreign-armor')) { log.error('blocked: foreign-armor'); worst = Math.max(worst, EXIT.ACTION) }
    else if (st.pending) {
      if (processRunning('language_server.exe').running && !flags.force) {
        log.warn('binary: deferred（language_server 占着 exe，退出应用后重跑）')
        worst = Math.max(worst, EXIT.ACTION)
      } else if (!flags.apply) { log.warn('binary: dry-run（待办 ' + st.pending + '）'); worst = Math.max(worst, EXIT.ACTION) }
      else {
        const r = binary.install(cfg, { apply: true, profile: prof.profile, force: Boolean(flags.force) })
        if (r.changed) { log.ok('binary: 已自愈'); bundleChanged = true } else { log.error('binary: ' + (r.reason || '未变更')); worst = Math.max(worst, EXIT.ACTION) }
      }
    }
  }

  // ide 层：要点回本地就重打（写期间应用得关掉）
  {
    const st = ide.status(cfg, prof.ok ? prof.profile : null)
    rows.push({ layer: 'ide', state: st.pending ? 'pending:' + st.notes.join(',') : 'aligned' })
    if (st.pending) {
      if (processRunning('Antigravity.exe').running && !flags.force) {
        log.warn('ide: deferred（应用在跑，--force 可越过）')
        worst = Math.max(worst, EXIT.ACTION)
      } else if (!flags.apply) {
        log.warn('ide: 待办 ' + st.notes.join(',') + '（dry-run）')
        worst = Math.max(worst, EXIT.ACTION)
      } else {
        const r = ide.install(cfg, { apply: true, profile: prof.ok ? prof.profile : null })
        if (r.changed) { log.ok('ide: 已自愈'); bundleChanged = true } else { log.error('ide: ' + (r.reason || '未变更')); worst = Math.max(worst, EXIT.ACTION) }
      }
    }
  }

  // 更新器冻结
  {
    const st = update.status(cfg)
    rows.push({ layer: 'update', state: st.pending ? 'pending:' + st.notes.join(',') : 'aligned' })
    if (st.pending) {
      if (!flags.apply) { log.warn('update: 待冻结（dry-run）'); worst = Math.max(worst, EXIT.ACTION) }
      else {
        const r = update.freeze(cfg, { apply: true })
        if (r.ok) { log.ok('update: 已冻结'); bundleChanged = true }
        else { log.error('update: ' + r.reason); worst = Math.max(worst, EXIT.ACTION) }
      }
    }
  }
  }

  // 清场：外来装甲残留（历史规则块 / 冲突插件目录 / 僵尸插件项）
  {
    const st = scrub.scan(cfg)
    rows.push({ layer: 'scrub', state: st.pending ? 'pending:' + st.pending : 'aligned' })
    if (st.pending) {
      if (!flags.apply) { log.warn('scrub: 待清 ' + st.pending + ' 处（dry-run）'); worst = Math.max(worst, EXIT.ACTION) }
      else {
        const r = scrub.install(cfg, { apply: true })
        if (r.ok) log.ok('scrub: 已清 ' + st.pending + ' 处')
        else { log.error('scrub: 清理失败'); worst = Math.max(worst, EXIT.ACTION) }
      }
    }
  }

  // 软层：pending 就重打；若启用了 --native 或本机已装 agarmor.md 则同步纳管 agent 层
  const softTargets = { ...SOFT }
  if (liteOnly) delete softTargets.cli
  if (flags.native || existsSync(agent.agentFile(cfg))) softTargets.agent = agent
  if (zeroPatch || existsSync(plugin.pluginDir(cfg))) softTargets.plugin = plugin
  if (zeroPatch) {
    softTargets.envroute = envroute
  }
  for (const [name, mod] of Object.entries(softTargets)) {
    const st = mod.status(cfg, {})
    rows.push({ layer: name, state: st.pending ? 'pending:' + st.pending : 'aligned' })
    if (st.pending === 0) continue
    if (!flags.apply) { log.warn(`${name}: 待办 ${st.pending}（dry-run）`); worst = Math.max(worst, EXIT.ACTION); continue }
    mod.install(cfg, { apply: true })
    const after = mod.status(cfg, {})
    if (after.pending) { log.error(`${name}: 重打后仍 pending ${after.pending}`); worst = Math.max(worst, EXIT.ACTION) }
    else log.ok(`${name}: 已自愈`)
  }
  if (flags.apply && zeroPatch && cfg.memembed?.enabled !== false) {
    try { memembed.apply(cfg) } catch {}
  }

  if (flags.apply && bundleChanged) {
    const s = signAppBundle(cfg)
    if (s.ok) log.ok('sign: 已 ad-hoc 重签 ' + s.bundle)
    else if (!s.skipped) { log.error('sign: 重签失败（应用将无法启动）：' + s.err); worst = Math.max(worst, EXIT.ACTION) }
  }

  if (flags.json) console.log(JSON.stringify({ applied: Boolean(flags.apply), rows }, null, 2))
  return worst
}
