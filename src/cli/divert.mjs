import { spawn, execFileSync } from 'node:child_process'
import { existsSync, rmSync, mkdirSync, appendFileSync, statSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { EXIT } from '../util/args.mjs'
import { log, localStamp } from '../util/log.mjs'
import { atomicWrite, readJson } from '../util/fs.mjs'
import { startDivert } from '../layers/divert.mjs'
import { status as ideStatus } from '../layers/ide.mjs'
import { listening, probeAlive, parseLinuxListening } from '../probe/alive.mjs'
import { ROOT } from '../util/paths.mjs'
import { IS_MAC, IS_LINUX, IS_ANDROID, IS_LINUX_LIKE } from '../util/platform.mjs'

const pidFile = (cfg) => join(cfg.stateDir, 'divert.pid')
const wdPidFile = (cfg) => join(cfg.stateDir, 'watchdog.pid')

const readPid = (cfg) => Number(readJson(pidFile(cfg), {})?.pid || 0)
const readWdPid = (cfg) => Number(readJson(wdPidFile(cfg), {})?.pid || 0)

/** 常驻子进程统一入口：stderr 落到 logs/，否则未捕获崩溃栈会被 stdio:'ignore' 吞掉，现场查不到死因。 */
function spawnDetached(cfg, args, errName) {
  let fd = null
  try { mkdirSync(cfg.logDir, { recursive: true }); fd = openSync(join(cfg.logDir, errName), 'a') } catch {}
  const child = spawn(process.execPath, args, {
    detached: true, stdio: fd === null ? 'ignore' : ['ignore', 'ignore', fd], cwd: ROOT, windowsHide: true,
  })
  if (fd !== null) { try { closeSync(fd) } catch {} }
  child.unref()
  return child
}

function ensureWatchdog(cfg) {
  if (IS_MAC || IS_LINUX) return // macOS 由 launchd、桌面 Linux 由 systemd --user 托管；Windows 与 Android/Termux 用内建 watchdog
  const old = readWdPid(cfg)
  if (alive(old)) return
  spawnDetached(cfg, [join(ROOT, 'bin', 'agarmor.mjs'), 'divert', 'watchdog'], 'watchdog-stderr.log')
}

/**
 * 端口上是不是「本目录起的这一份代理」。
 * 重跑安装时自己的代理还占着配置端口，端口预检不该把它当冲突顺延 —— 否则每装一次端口就漂一格，
 * 而 asar 里写的还是上一次的端口，重启直接掉登录。
 */
export async function ownDivertOn(cfg, port = Number(cfg.divert?.port || 0)) {
  if (!port) return { ours: false, port }
  const http = await probeAlive(port)
  if (!http.ok && !listening(port).listening) return { ours: false, port }
  // macOS 的 launchd 直接执行 "divert run"，不会生成 divert.pid。
  // 用端口监听进程及命令行确认归属，避免重装时误把自己的代理当作冲突端口。
  if (IS_MAC) {
    try {
      const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 10000 })
      const pid = Number(out.split(/\s+/).find(Boolean)) || 0
      if (!alive(pid)) return { ours: false, port }
      const cmd = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 10000 })
      if (!cmd.includes(join(ROOT, 'bin', 'agarmor.mjs')) || !cmd.includes('divert run')) return { ours: false, port }
    } catch { return { ours: false, port } }
  } else if (!alive(readPid(cfg)) && !(IS_LINUX_LIKE && stragglers().length)) return { ours: false, port }
  return { ours: http.ok, port }
}

/**
 * 端口上还挂着「本目录起的 divert」的进程号。
 * pid 文件只记得最后起的那一个：端口顺延过几次以后，老端口上会留下孤儿代理，
 * `stop` 只杀得到最新的那个，孤儿继续占着端口 —— 再想回到原端口就是一串连环坑。
 * 所以按命令行里带本目录 ROOT 来认领（端口全扫，不顺延过的老端口也要收），别的 kit 装的代理不碰。
 */
/** 取所有 node 进程的「pid + 命令行」。wmic 在新版 Win11 已被移除，退回 PowerShell CIM（一次取全）。 */
function nodeCmdlines() {
  const parseRows = (text, sep) => text.split(/\r?\n/).map((l) => l.split(sep))
    .map((c) => ({ pid: Number((c[0] || '').trim()), cmd: (c[1] || '').trim() }))
    .filter((r) => r.pid && r.cmd)
  try {
    // 先强制 UTF-8 输出：默认走 OEM 代码页，命令行里的中文路径会被 Node 按 UTF-8 解出乱码，
    // 于是 cmd.includes(ROOT) 永远不成立（这台机器上实测踩到）。
    const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); "
      + "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { $_.ProcessId.ToString() + [char]9 + $_.CommandLine }"
    const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 20000, windowsHide: true })
    return parseRows(out, '\t')
  } catch { return [] }
}

function stragglers() {
  const out = []
  if (IS_MAC) {
    try {
      const pids = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 15000 })
        .split(/\s+/).filter(Boolean).map(Number)
      for (const pid of pids) {
        const cmd = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 10000 })
        if (cmd.includes('agarmor') && cmd.includes(ROOT)) out.push(pid)
      }
    } catch { /* 没有 lsof 就只靠 pid 文件 */ }
    return out
  }
  if (IS_LINUX_LIKE) {
    try {
      const outPs = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', timeout: 10000 })
      for (const line of outPs.split(/\r?\n/)) {
        const m = line.trim().match(/^(\d+)\s+(.+)$/)
        if (!m) continue
        const p = Number(m[1])
        const cmd = m[2]
        if (p === process.pid) continue
        if (/agarmor\.mjs["']?\s+divert\s+(?:run|watchdog)\b/i.test(cmd) && cmd.includes(ROOT)) out.push(p)
      }
    } catch {}
    return [...new Set(out)]
  }
  try {
    const net = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', timeout: 15000, windowsHide: true })
    if (!net.includes('LISTENING')) return out
    const normRoot = ROOT.toLowerCase().replace(/\\/g, '/')
    for (const row of nodeCmdlines()) {
      if (row.pid === process.pid) continue
      // 仅认常驻形态（divert run / divert watchdog），且按本目录 ROOT 隔离，避免误杀其他 kit 或短命 status/stop 命令
      if (!/agarmor\.mjs["']?\s+divert\s+(?:run|watchdog)\b/i.test(row.cmd)) continue
      const normCmd = row.cmd.toLowerCase().replace(/\\/g, '/')
      if (normCmd.includes(normRoot)) out.push(row.pid)
    }
  } catch { /* 没有 netstat 就只靠 pid 文件 */ }
  return [...new Set(out)]
}

const waitGone = async (pids, ms = 3000) => {
  for (const pid of pids) { if (alive(pid)) { try { process.kill(pid) } catch {} } }
  const until = Date.now() + ms
  while (Date.now() < until && pids.some(alive)) await new Promise((r) => setTimeout(r, 100))
  const left = pids.filter(alive)
  for (const pid of left) { try { process.kill(pid, 'SIGKILL') } catch {} }
  if (left.length) {
    const until2 = Date.now() + 1500
    while (Date.now() < until2 && pids.some(alive)) await new Promise((r) => setTimeout(r, 100))
  }
}

/** 校验 pid 真的是本目录的 divert/watchdog 进程：防掉电/重启后 PID 复用误杀无关进程。 */
export function isOurDivertPid(cfg, pid) {
  if (!pid || !alive(pid)) return false
  const root = String(ROOT || '').toLowerCase().replace(/\\/g, '/')
  const matches = (cmd) => {
    const c = String(cmd || '')
    if (!/agarmor\.mjs["']?\s+divert\s+(?:run|watchdog)\b/i.test(c)) return false
    return c.toLowerCase().replace(/\\/g, '/').includes(root)
  }
  try {
    if (IS_MAC) return matches(execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 10000 }))
    if (IS_LINUX || process.platform === 'android') return matches(execFileSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8', timeout: 10000 }))
    const row = nodeCmdlines().find((r) => r.pid === pid)
    return Boolean(row && matches(row.cmd))
  } catch { return false }
}

/** 停代理（供 stop / uninstall 共用）：pid 文件里的那份 + 本目录遗留的孤儿 + 看门狗 */
export async function stopDivert(cfg, { includeStragglers = true } = {}) {
  const pid = readPid(cfg)
  const wd = readWdPid(cfg)
  const ownStragglers = includeStragglers ? stragglers() : []
  const candidates = [...new Set([pid, wd, ...ownStragglers])].filter(alive)
  const all = candidates.filter((p) => ownStragglers.includes(p) || isOurDivertPid(cfg, p))
  rmSync(pidFile(cfg), { force: true })
  rmSync(wdPidFile(cfg), { force: true })
  if (!all.length) return false
  await waitGone(all)
  return !all.some(alive)
}

function alive(pid) {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

export async function run(cfg, { flags, opts, rest }) {
  const sub = rest[0] || 'status'

  if (sub === 'run') {
    // 常驻代理防闪退兜底：单次网络异常/流关闭绝不把整个本地代理进程带崩；错误同时落 divert.log
    const writeRunErr = (label, e) => {
      const msg = `${localStamp()} ${label} ${e?.stack || e}`
      try { mkdirSync(cfg.logDir, { recursive: true }); appendFileSync(join(cfg.logDir, 'divert.log'), msg + '\n') } catch {}
      try { log.error(msg) } catch {}
    }
    process.on('uncaughtException', (e) => writeRunErr('UNCAUGHT', e))
    process.on('unhandledRejection', (e) => writeRunErr('UNHANDLED-REJECTION', e))
    startDivert(cfg, { mode: opts.mode || cfg.divert.mode, port: Number(opts.port || cfg.divert.port) })
    return new Promise(() => {}) // 常驻
  }

  if (sub === 'start') {
    const port = Number(opts.port || cfg.divert.port)
    const httpPre = await probeAlive(port, { timeoutMs: 800 })
    if (httpPre.ok || listening(port).listening) {
      // 已经在跑：但可能是**别的目录**装的那一份（临时解压目录被删掉后就废了），
      // 所以不能只看端口有没有人听，要看是不是本目录起的。
      const http = httpPre.ok ? httpPre : await probeAlive(port)
      const pidMeta = readJson(pidFile(cfg), {}) || {}
      const pid = Number(pidMeta.pid || 0)
      const samePort = !pidMeta.port || Number(pidMeta.port) === port
      const portPid = (() => {
        if (IS_MAC) {
          try {
            const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 10000 }).trim()
            return Number(out.split(/\s+/).filter(Boolean)[0]) || 0
          } catch { return 0 }
        }
        if (IS_LINUX_LIKE) {
          try {
            const out = execFileSync('ss', ['-ltnp'], { encoding: 'utf8', timeout: 10000 })
            return parseLinuxListening(out, port).pid || 0
          } catch {
            // Android/Termux 非 root 无法使用 ss/lsof，回退到 ps 匹配本目录 divert run 进程
            return stragglers().find((p) => p !== readWdPid(cfg)) || 0
          }
        }
        return 0
      })()
      const owner = (() => {
        const target = (IS_MAC || IS_LINUX_LIKE) ? (portPid || pid) : pid
        if (!target) return ''
        try {
          if (IS_MAC) return execFileSync('ps', ['-o', 'command=', '-p', String(target)], { encoding: 'utf8', timeout: 10000 })
          if (IS_LINUX_LIKE) return execFileSync('ps', ['-o', 'args=', '-p', String(target)], { encoding: 'utf8', timeout: 10000 })
          // wmic 在新版 Win11 已被移除，统一走 nodeCmdlines（内含 PowerShell 回退）
          return (nodeCmdlines().find((r) => r.pid === target) || {}).cmd || ''
        } catch { return '' }
      })()
      const mine = ((IS_MAC || IS_LINUX_LIKE) ? Boolean(portPid || pid) : Boolean(pid && samePort)) && alive((IS_MAC || IS_LINUX_LIKE) ? (portPid || pid) : pid)
        && owner.includes('agarmor') && owner.includes('divert')
      if (http.ok && mine) {
        if (flags.watchdog) ensureWatchdog(cfg)
        log.ok('divert 已在运行 :' + port + '（无需重复启动）')
        return EXIT.OK
      }
      if (http.ok && !mine) {
        log.warn('端口 ' + port + ' 上是另一份副本起的代理（多半是旧解压目录）→ 换成本目录的')
        // pidfile 是各目录自己的，装不下别人的 pid，只能按端口找占用者
        try {
          if (IS_MAC) {
            const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 10000 })
            for (const line of out.split('\n')) {
              const p = Number(line.trim())
              if (p && p !== pid) { try { process.kill(p) } catch {} }
            }
          } else if (IS_LINUX_LIKE) {
            if (portPid && portPid !== process.pid) { try { process.kill(portPid) } catch {} }
            for (const p of stragglers()) if (p !== pid) { try { process.kill(p) } catch {} }
          } else {
            // 替换旧副本时按端口定位实际占坑进程，清掉所有监听在该端口的旧副本代理并轮询等待端口释放
            const net = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', timeout: 15000, windowsHide: true })
            const holders = [...new Set(
              net.split(/\r?\n/).map((l) => l.trim().split(/\s+/))
                .filter((c) => c.length >= 5 && /^TCP$/i.test(c[0]) && /^LISTENING$/i.test(c[3]) && c[1].endsWith(':' + port))
                .map((c) => Number(c[4]))
                .filter((p) => p && p !== process.pid),
            )]
            for (const holderPid of holders) {
              try { process.kill(holderPid) } catch {}
            }
            for (const p of stragglers()) if (p !== pid) { try { process.kill(p) } catch {} }
            const waitUntil = Date.now() + 3000
            while (Date.now() < waitUntil && (holders.some(alive) || listening(port).listening)) {
              await new Promise((r) => setTimeout(r, 150))
            }
            for (const holderPid of holders) {
              if (alive(holderPid)) { try { process.kill(holderPid, 'SIGKILL') } catch {} }
            }
          }
        } catch {}
        await stopDivert(cfg)
        const relUntil = Date.now() + 2000
        while (Date.now() < relUntil && listening(port).listening) {
          await new Promise((r) => setTimeout(r, 100))
        }
      }
      if (!http.ok) {
        log.warn('端口 ' + port + ' 被占用，但不是我们的代理（探活失败）')
        return EXIT.SKIP
      }
    }
    const args = [join(ROOT, 'bin', 'agarmor.mjs'), 'divert', 'run', '--port=' + port]
    if (opts.mode) args.push('--mode=' + opts.mode)
    const child = spawnDetached(cfg, args, 'divert-stderr.log')
    atomicWrite(pidFile(cfg), JSON.stringify({ pid: child.pid, at: Date.now(), port }))
    // 轮询探活（最多 4 秒，每 200ms 一次），避免冷启动读系统代理慢于 700ms 触发误回滚
    let ok = false
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 200))
      if ((await probeAlive(port, { timeoutMs: 1200 })).ok) { ok = true; break }
    }
    if (ok && flags.watchdog) ensureWatchdog(cfg)
    log[ok ? 'ok' : 'error']('divert ' + (ok ? '已启动 :' + port : '启动后探活失败'))
    return ok ? EXIT.OK : EXIT.ACTION
  }

  if (sub === 'watchdog') {
    const old = readWdPid(cfg)
    if (old && old !== process.pid && alive(old)) {
      log.info('watchdog 已在运行 pid=' + old)
      return EXIT.OK
    }
    atomicWrite(wdPidFile(cfg), JSON.stringify({ pid: process.pid, at: Date.now() }))
    const intervalMs = Math.max(5000, Number(opts.interval || 15000))
    const logPath = join(cfg.logDir, 'watchdog.log')
    try { mkdirSync(cfg.logDir, { recursive: true }) } catch {}
    const wdLog = (m) => { try { appendFileSync(logPath, `${localStamp()} ${m}\n`) } catch {} }
    wdLog('WATCHDOG start interval=' + intervalMs + 'ms')
    process.on('uncaughtException', (e) => wdLog('WATCHDOG uncaughtException: ' + (e?.stack || e)))
    process.on('unhandledRejection', (e) => wdLog('WATCHDOG unhandledRejection: ' + (e?.stack || e)))

    let cachedAsarMtime = -1
    let cachedAsarLocal = false
    const isAsarLocal = () => {
      try {
        if (!cfg.asarPath || !existsSync(cfg.asarPath)) return false
        const mtime = statSync(cfg.asarPath).mtimeMs
        if (mtime === cachedAsarMtime) return cachedAsarLocal
        cachedAsarMtime = mtime
        cachedAsarLocal = Boolean(ideStatus(cfg).local)
        return cachedAsarLocal
      } catch { return false }
    }

    let seenMemPids = new Set()
    const syncMemEmbed = async () => {
      if (cfg.memembed?.enabled === false) return
      try {
        const { IS_WIN } = await import('../util/platform.mjs')
        if (!IS_WIN) return
        const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq language_server.exe', '/FO', 'CSV', '/NH'], {
          encoding: 'utf8', timeout: 4000, windowsHide: true,
        })
        const pids = new Set()
        for (const line of String(out || '').split(/\r?\n/)) {
          const m = line.match(/"language_server\.exe"\s*,\s*"(\d+)"/i)
          if (m) pids.add(m[1])
        }
        const hasNew = [...pids].some((p) => !seenMemPids.has(p))
        if (!hasNew) { seenMemPids = pids; return }
        const me = await import('../layers/memembed.mjs')
        const mr = me.apply(cfg)
        if (mr.applied) {
          seenMemPids = pids
          wdLog(`WATCHDOG memembed applied to ${mr.procs?.length || 0} proc(s)`)
        }
      } catch {}
    }

    const tick = async () => {
      try {
        const envRoute = cfg.routing?.mode === 'env' || String(process.env.CLOUD_CODE_URL || '').includes('127.0.0.1:')
        if (envRoute) await syncMemEmbed()
        // Android/Termux 无桌面 asar，主要靠 CLI CLOUD_CODE_URL 走本地代理，不应因缺 asar 跳过保活
        if (!IS_ANDROID && !envRoute && !isAsarLocal()) return // 按 mtime 缓存判定 asar 状态，避免每 15s 重读整份几十 MB asar
        const port = Number(cfg.divert?.port || 50100)
        // 纯 HTTP 探活：零子进程、零 netstat、彻底杜绝 Windows Terminal 每 15 秒闪窗
        const up = (await probeAlive(port)).ok
        if (up) return
        wdLog(`WATCHDOG proxy down on :${port}, restarting...`)
        spawnDetached(cfg, [join(ROOT, 'bin', 'agarmor.mjs'), 'divert', 'start'], 'watchdog-stderr.log')
      } catch (e) {
        wdLog('WATCHDOG err: ' + (e?.message || e))
      }
    }
    const timer = setInterval(tick, intervalMs)
    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.on(sig, () => {
        clearInterval(timer)
        try { rmSync(wdPidFile(cfg), { force: true }) } catch {}
        process.exit(0)
      })
    }
    return new Promise(() => {})
  }

  if (sub === 'stop') {
    await stopDivert(cfg)
    log.ok('divert 已停')
    return EXIT.OK
  }

  if (sub === 'status') {
    const port = cfg.divert.port
    const l = listening(port)
    const pid = readPid(cfg)
    const http = await probeAlive(port)
    if (http.ok) l.listening = true
    const healthy = Boolean(l.listening && http.ok)
    if (flags.json) { console.log(JSON.stringify({ port, listening: l.listening, pid, http, healthy }, null, 2)); return healthy ? EXIT.OK : EXIT.ACTION }
    log.raw(`divert ${l.listening ? 'LISTENING :' + port : 'down'}  pid=${pid || '-'}  alive=${http.ok}`)
    if (!healthy) log.raw('起：agarmor divert start')
    return healthy ? EXIT.OK : EXIT.ACTION
  }

  log.error('divert <start|stop|status|run|watchdog>')
  return EXIT.FATAL
}
