// rollback：单层还原（内容寻址原件优先）
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import * as baseline from '../layers/baseline.mjs'
import * as rules from '../layers/rules.mjs'
import * as agent from '../layers/agent.mjs'
import * as hooks from '../layers/hooks.mjs'
import * as ide from '../layers/ide.mjs'
import * as binary from '../layers/binary.mjs'
import * as cli from '../layers/cli.mjs'
import * as update from '../layers/update.mjs'
import * as plugin from '../layers/plugin.mjs'
import * as envroute from '../layers/envroute.mjs'
import { loadProfile } from '../host/profile.mjs'
import { signAppBundle } from '../util/platform.mjs'

export async function run(cfg, { opts }) {
  const layers = String(opts.layer || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!layers.length) { log.error('--layer=baseline|rules|agent|hooks|plugin|envroute|ide|binary|cli|update'); return EXIT.FATAL }
  let worst = EXIT.OK
  for (const name of layers) {
    if (name === 'baseline') {
      const r = baseline.rollback(cfg)
      log[r.restored ? 'ok' : 'warn'](`baseline: ${r.restored ? '已还原' : r.reason}`)
      if (!r.restored) worst = Math.max(worst, EXIT.ACTION)
    } else if (name === 'rules') {
      const r = rules.rollback(cfg)
      log[r.restored ? 'ok' : 'warn'](`rules: ${r.restored ? '已还原' : r.reason}`)
      if (!r.restored) worst = Math.max(worst, EXIT.ACTION)
    } else if (name === 'agent') {
      const r = agent.rollback(cfg)
      log[r.restored ? 'ok' : 'warn'](`agent: ${r.restored ? '已还原' : r.reason}`)
      if (!r.restored && r.reason !== 'no-backup, removed' && r.reason !== 'nothing') worst = Math.max(worst, EXIT.ACTION)
    } else if (name === 'hooks') {
      const out = hooks.rollback(cfg)
      log.ok(`hooks: 处理 ${out.length} 个目标`)
    } else if (name === 'plugin') {
      const r = plugin.rollback(cfg)
      log[r.removed ? 'ok' : 'info'](`plugin: ${r.removed ? '已移除侧边栏插件' : r.reason}`)
    } else if (name === 'envroute') {
      const r = envroute.rollback(cfg)
      log[r.removed ? 'ok' : 'info'](`envroute: ${r.removed ? '已清理 CLOUD_CODE_URL 环境变量' : r.reason}`)
    } else if (name === 'ide') {
      const r = ide.rollback(cfg)
      log[r.restored ? 'ok' : 'warn'](`ide: ${r.restored ? '已还原 app.asar' : r.reason}`)
      if (!r.restored) worst = Math.max(worst, EXIT.ACTION)
      else log.warn('ide: 需要重启 Antigravity 才生效')
    } else if (name === 'cli') {
      const prof = await loadProfile(cfg)
      const r = cli.rollback(cfg, prof.ok ? prof.profile : null)
      const n = r.targets.filter((x) => x.restored).length
      log.ok(`cli: 处理 ${r.targets.length} 个目标，已还原 ${n} 个二进制，清理 ${r.env.length} 个 rc 文件`)
      if (r.targets.some((x) => x.restored === false)) worst = Math.max(worst, EXIT.ACTION)
    } else if (name === 'update') {
      const r = update.unfreeze(cfg, { apply: true })
      log[r.ok ? 'ok' : 'warn'](`update: ${r.ok ? '已解冻 app-update.yml' : r.reason}`)
      if (!r.ok) worst = Math.max(worst, EXIT.ACTION)
    } else if (name === 'binary') {
      const prof = await loadProfile(cfg)
      const r = binary.rollback(cfg, prof.ok ? prof.profile : null)
      log[r.restored ? 'ok' : 'warn'](`binary: ${r.restored ? '已还原 language_server.exe' : r.reason}`)
      if (!r.restored) worst = Math.max(worst, EXIT.ACTION)
      else log.warn('binary: 需要重启 Antigravity 才生效')
    } else { log.error('未知层 ' + name); worst = Math.max(worst, EXIT.FATAL) }
  }
  if (layers.includes('ide') || layers.includes('binary') || layers.includes('update')) {
    const s = signAppBundle(cfg)
    if (s.ok) log.ok('sign: 已 ad-hoc 重签 ' + s.bundle)
    else if (!s.skipped) log.error('sign: 重签失败：' + s.err)
  }
  return worst
}
