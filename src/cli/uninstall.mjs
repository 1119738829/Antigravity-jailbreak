// uninstall：固定顺序逆放 —— binary → asar → rules → hooks → baseline → 停代理 → 清戳
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { clearStamp, readStamp } from '../state/stamp.mjs'
import { loadProfile } from '../host/profile.mjs'
import { isRunning, launchApp } from '../util/launch.mjs'
import * as baseline from '../layers/baseline.mjs'
import * as rules from '../layers/rules.mjs'
import * as agent from '../layers/agent.mjs'
import * as hooks from '../layers/hooks.mjs'
import * as ide from '../layers/ide.mjs'
import * as binary from '../layers/binary.mjs'
import * as cli from '../layers/cli.mjs'
import * as update from '../layers/update.mjs'
import { stopDivert } from './divert.mjs'
import { signAppBundle } from '../util/platform.mjs'

export async function run(cfg, { flags }) {
  const prof = await loadProfile(cfg)
  const plan = ['binary', 'agy-cli', 'asar', 'update', 'rules', 'agent', 'hooks', 'baseline', '停代理', '清戳']
  log.info('卸载顺序：' + plan.join(' → '))
  if (!flags.apply) { log.warn('dry-run；加 --apply 执行'); return EXIT.ACTION }

  const appRunning = isRunning()
  if (appRunning) {
    log.warn('应用在运行：binary 层仍可能被占，失败会报错而不是静默')
  }

  const runStep = (name, fn) => {
    try { return fn() }
    catch (e) { log.warn(`${name}: 还原异常（${e?.message || e}），继续后续层`); return { restored: false, ok: false, reason: 'error:' + (e?.code || e?.message || e), targets: [], env: [] } }
  }

  const b = runStep('binary', () => binary.rollback(cfg, prof.ok ? prof.profile : null))
  log[b.restored ? 'ok' : 'warn']('binary: ' + (b.restored ? '已还原' : b.reason))

  const c = runStep('agy-cli', () => cli.rollback(cfg, prof.ok ? prof.profile : null))
  log.ok('agy-cli: 还原 ' + (c.targets || []).filter((x) => x.restored).length + ' 个二进制，清理 env ' + (c.env || []).length + ' 个 rc 文件')

  const a = runStep('asar', () => ide.rollback(cfg))
  log[a.restored ? 'ok' : 'warn']('asar: ' + (a.restored ? '已还原' : a.reason))

  const u = cfg.hostRoot ? runStep('update', () => update.unfreeze(cfg, { apply: true })) : { ok: false, reason: 'host-missing' }
  log[u.ok ? 'ok' : 'warn']('update: ' + (u.ok ? '已解冻' : u.reason))

  const r = runStep('rules', () => rules.rollback(cfg))
  log[r.restored ? 'ok' : 'warn']('rules: ' + (r.restored ? '已还原' : r.reason))

  const ag = runStep('agent', () => agent.rollback(cfg))
  if (ag.restored || ag.reason === 'no-backup, removed') log.ok('agent: ' + (ag.restored ? '已还原' : '已清理'))

  const h = runStep('hooks', () => hooks.rollback(cfg))
  log.ok('hooks: 处理 ' + (Array.isArray(h) ? h.length : 0) + ' 个目标')

  const bl = runStep('baseline', () => baseline.rollback(cfg))
  log[bl.restored ? 'ok' : 'warn']('baseline: ' + (bl.restored ? '已还原' : bl.reason))

  await stopDivert(cfg)
  log.ok('divert: 已停')

  // macOS：还原了 bundle 里的文件 ≠ 签名恢复，必须重新 ad-hoc 签名应用才能再次启动
  const s = signAppBundle(cfg)
  if (s.ok) log.ok('sign: 已 ad-hoc 重签 ' + s.bundle)
  else if (!s.skipped) log.error('sign: 重签失败：' + s.err)

  clearStamp(cfg)
  log.ok('戳已清')
  log.warn('需要重启 Antigravity 才回到未装甲状态')
  return (!s.ok && !s.skipped) ? EXIT.ACTION : EXIT.OK
}
