// app：重启宿主。必须走 WMI —— 短命控制台里 Start-Process 起的 GUI 子进程会跟着被杀
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { isRunning, killApp, launchApp } from '../util/launch.mjs'
import { join, dirname } from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { status as ideStatus, rollback as ideRollback } from '../layers/ide.mjs'
import { listening } from '../probe/alive.mjs'
import { IS_MAC, IS_LINUX, appBundleOf } from '../util/platform.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const BIN = join(HERE, '..', '..', 'bin', 'agarmor.mjs')

/** 改道一致性闸门：asar 指向本地时，代理必须活着。
 *  这道闸就是为了不再出现「asar 改指了 127.0.0.1、代理没起 → 账号初始化 502 → 掉登录」。
 *  返回 { ok, note } */
async function ensureDivertAlive(cfg) {
  const st = ideStatus(cfg)
  if (!st.local) return { ok: true, note: 'asar 未改道，无需代理' }
  const port = cfg.divert?.port ?? 50100
  const alive = () => Boolean(listening(port).listening)
  if (alive()) return { ok: true, note: '代理在跑' }

  log.warn(`asar 指向 127.0.0.1:${port}，但代理没起 —— 现在直接开应用会掉登录，先把它拉起来`)
  try {
    const child = spawn(process.execPath, [BIN, 'divert', 'start'], {
      cwd: join(HERE, '..', '..'), detached: true, stdio: 'ignore', windowsHide: true,
    })
    child.unref()
  } catch (e) {
    log.error('起代理失败：' + e.message)
  }
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 250))
    if (alive()) return { ok: true, note: '代理已自动拉起' }
  }
  return { ok: false, note: '代理拉不起来' }
}

export async function run(cfg, { flags, opts, rest }) {
  const sub = rest[0] || 'status'
  // macOS 传 .app bundle（open -a 用），Linux 优先 antigravity/Antigravity，Windows 传 exe
  const exe = IS_MAC
    ? appBundleOf(cfg.hostRoot || '')
    : IS_LINUX
      ? (existsSync(join(cfg.hostRoot || '', 'antigravity'))
          ? join(cfg.hostRoot || '', 'antigravity')
          : join(cfg.hostRoot || '', 'Antigravity'))
      : join(cfg.hostRoot || '', 'Antigravity.exe')

  if (sub === 'status') {
    log.raw('app ' + (isRunning() ? '运行中' : '未运行'))
    return EXIT.OK
  }
  if (sub === 'stop') {
    killApp()
    log.ok('已停')
    return EXIT.OK
  }
  if (sub === 'start' || sub === 'restart') {
    // 要 CDP 而应用已经在跑：单实例下再 start 只是激活旧窗口，端口不会开，
    // 所以必须先杀掉重来（否则 badge check / e2e 全部拿不到 CDP）。
    const wantsCdp = Boolean(opts.cdp)
    const cdpAlive = wantsCdp && Boolean(listening(Number(opts.cdp)).listening)
    if (isRunning() && (sub === 'restart' || (wantsCdp && !cdpAlive))) {
      killApp()
      await new Promise((r) => setTimeout(r, 2500))
    }

    // 开局先过一致性闸门：宁可退回未装甲，也不要让应用起在一个连不上账号的状态里
    const g = await ensureDivertAlive(cfg)
    if (!g.ok) {
      log.warn('代理救不回来 → 先把 asar 还原成官方原件（掉装甲，但不掉登录）')
      try {
        const r = ideRollback(cfg)
        log.warn('asar 已还原：' + (r.restored ? 'ok' : (r.reason || 'failed')))
      } catch (e) { log.error('还原 asar 失败：' + e.message) }
    } else {
      log.info(g.note)
    }

    const args = opts.cdp ? ['--remote-debugging-port=' + opts.cdp] : []
    const r = launchApp(exe, args)
    log.ok('已启动 pid=' + r.pid + (opts.cdp ? '（CDP ' + opts.cdp + '）' : ''))
    return EXIT.OK
  }
  log.error('app <status|start|stop|restart>')
  return EXIT.FATAL
}
