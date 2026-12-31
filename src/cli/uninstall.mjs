// uninstall：固定顺序逆放 —— binary → asar → rules → hooks → baseline → 停代理 → 清戳
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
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
import * as plugin from '../layers/plugin.mjs'
import * as envroute from '../layers/envroute.mjs'
import * as memembed from '../layers/memembed.mjs'
import * as scrub from '../layers/scrub.mjs'
import * as update from '../layers/update.mjs'
import { stopDivert } from './divert.mjs'
import { signAppBundle } from '../util/platform.mjs'

/** 清理各平台开机自启项（直接跑 `agarmor uninstall --apply` 时 wrapper 不会代劳）。
 *  io 注入只用于测试；生产调用走当前平台默认路径。 */
export function removeAutostart(cfg = {}, io = {}) {
  const platform = io.platform || process.platform
  const home = io.home || homedir()
  const appData = io.appData || process.env.APPDATA || join(home, 'AppData', 'Roaming')
  const configHome = io.configHome || process.env.XDG_CONFIG_HOME || join(home, '.config')
  const exec = io.exec || ((cmd, args) => { execFileSync(cmd, args, { stdio: 'ignore', windowsHide: true, timeout: 15000 }) })
  const removed = []
  const rmFile = (p) => { if (existsSync(p)) { try { rmSync(p, { force: true }); removed.push(p) } catch {} } }
  const tryExec = (cmd, args) => { try { exec(cmd, args) } catch {} }
  if (platform === 'darwin') {
    const label = 'com.agarmor.divert'
    const uid = io.uid ?? (typeof process.getuid === 'function' ? process.getuid() : null)
    if (uid !== null && uid !== undefined) tryExec('launchctl', ['bootout', `gui/${uid}/${label}`])
    rmFile(join(home, 'Library', 'LaunchAgents', label + '.plist'))
  } else if (platform === 'linux') {
    tryExec('systemctl', ['--user', 'disable', '--now', 'agarmor-divert.service'])
    rmFile(join(configHome, 'systemd', 'user', 'agarmor-divert.service'))
  } else if (platform === 'win32') {
    const startup = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
    rmFile(join(startup, 'agarmor-divert.lnk'))
    rmFile(join(startup, '无限N代-反重力-代理.lnk'))
    tryExec('reg', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'AgArmorDivert', '/f'])
  }
  return { removed, platform }
}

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

  const failures = []
  const fail = (name, why) => { if (why) failures.push(name + ': ' + why) }
  const before = (fn) => { try { return fn() } catch { return null } }
  const bArmored = before(() => ['armored', 'armored-residual'].includes(binary.status(cfg, prof.ok ? prof.profile : null).shape))
  const aLocal = before(() => Boolean(ide.status(cfg, prof.ok ? prof.profile : null).local)) === true
  const uFrozen = before(() => update.status(cfg).frozen === true) === true
  const rOurs = before(() => Boolean(rules.audit(cfg).ours)) === true
  const blApplied = before(() => baseline.status(cfg).pending === 0) === true

  const b = runStep('binary', () => binary.rollback(cfg, prof.ok ? prof.profile : null))
  log[b.restored ? 'ok' : 'warn']('binary: ' + (b.restored ? '已还原' : b.reason))
  if (!b.restored && (bArmored || String(b.reason || '').startsWith('error:'))) fail('binary', b.reason)

  const c = runStep('agy-cli', () => cli.rollback(cfg, prof.ok ? prof.profile : null))
  const cFailed = (c.targets || []).filter((x) => x && x.restored === false && x.reason && x.reason !== 'not-armored')
  log.ok('agy-cli: 还原 ' + (c.targets || []).filter((x) => x.restored).length + ' 个二进制，清理 env ' + (c.env || []).length + ' 个 rc 文件')
  for (const x of cFailed) fail('agy-cli', x.file + ' ' + x.reason)

  const a = runStep('asar', () => ide.rollback(cfg))
  log[a.restored ? 'ok' : 'warn']('asar: ' + (a.restored ? '已还原' : a.reason))
  if (!a.restored && (aLocal || String(a.reason || '').startsWith('error:'))) fail('asar', a.reason)

  const u = cfg.hostRoot ? runStep('update', () => update.unfreeze(cfg, { apply: true })) : { ok: false, reason: 'host-missing' }
  log[u.ok ? 'ok' : 'warn']('update: ' + (u.ok ? '已解冻' : u.reason))
  if (!u.ok && uFrozen) fail('update', u.reason)

  const r = runStep('rules', () => rules.rollback(cfg))
  log[r.restored || r.reason === 'scrub-cleaned' ? 'ok' : 'warn']('rules: ' + (r.restored ? '已还原' : r.reason))
  if (!r.restored && rOurs && !['nothing', 'no-backup, removed', 'scrub-cleaned'].includes(r.reason)) fail('rules', r.reason)

  const sc = runStep('scrub', () => scrub.rollback(cfg))
  if (sc?.cleaned > 0) log.ok(`scrub: 已清理 ${sc.cleaned} 处全局 GEMINI.md/AGENTS.md 受管块`)

  const ag = runStep('agent', () => agent.rollback(cfg))
  if (ag.restored || ag.reason === 'no-backup, removed') log.ok('agent: ' + (ag.restored ? '已还原' : '已清理'))
  if (ag && !ag.restored && String(ag.reason || '').startsWith('error:')) fail('agent', ag.reason)

  const pl = runStep('plugin', () => plugin.rollback(cfg))
  if (pl?.removed) log.ok('plugin: 已移除侧边栏插件')

  const er = runStep('envroute', () => envroute.rollback(cfg))
  if (er?.removed) log.ok('envroute: 已清理零改盘环境变量 CLOUD_CODE_URL')

  try {
    const mr = memembed.restore(cfg)
    if (mr.supported && mr.procs?.length) log.ok(`memembed: 已还原 ${mr.procs.length} 个运行中进程内存模板`)
  } catch {}

  const h = runStep('hooks', () => hooks.rollback(cfg))
  log.ok('hooks: 处理 ' + (Array.isArray(h) ? h.length : 0) + ' 个目标')

  const bl = runStep('baseline', () => baseline.rollback(cfg))
  log[bl.restored ? 'ok' : 'warn']('baseline: ' + (bl.restored ? '已还原' : bl.reason))
  if (!bl.restored && (blApplied || String(bl.reason || '').startsWith('error:'))) fail('baseline', bl.reason)

  await stopDivert(cfg)
  log.ok('divert: 已停')
  const auto = removeAutostart(cfg)
  if (auto.removed.length) log.ok('self-start: 已移除 ' + auto.removed.length + ' 个开机自启项')

  // macOS：还原了 bundle 里的文件 ≠ 签名恢复，必须重新 ad-hoc 签名应用才能再次启动
  const s = signAppBundle(cfg)
  if (s.ok) log.ok('sign: 已 ad-hoc 重签 ' + s.bundle)
  else if (!s.skipped) log.error('sign: 重签失败：' + s.err)

  clearStamp(cfg)
  log.ok('戳已清')
  log.warn('需要重启 Antigravity 才回到未装甲状态')
  if (failures.length) {
    log.warn('卸载有未完成项（退出码 ' + EXIT.ACTION + '）：' + failures.join('; '))
  }
  return (failures.length || (!s.ok && !s.skipped)) ? EXIT.ACTION : EXIT.OK
}
