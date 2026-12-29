// doctor：环境门。写 exe/asar 前必须过。
import { existsSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { EXIT } from '../util/args.mjs'
import { processRunning, listening, probeAlive } from '../probe/alive.mjs'
import { portFree } from '../util/net.mjs'
import { hookTargets, readHooks } from '../layers/hooks.mjs'
import { resolveEgress, describeEgress } from '../layers/egress.mjs'

/** 从钩子 command 中提取 `node / node.exe` 后的脚本路径（兼容 Windows 反斜杠、空格路径、引号及脚本后的 CLI 参数） */
export function extractHookScript(command) {
  const m = String(command || '').trim().match(/^(?:"[^"]*[\\/]node(?:\.exe)?"|(?:[^\s"]*[\\/])?node(?:\.exe)?)\s+(.+)$/i)
  if (!m) return null
  const rest = m[1].trim()
  if (rest.startsWith('"')) {
    const q = rest.match(/^"([^"]+)"/)
    return q ? q[1] : rest.replace(/^"|"$/g, '')
  }
  const byExt = rest.match(/^(.+?\.(?:[cm]?js))(?=\s|$)/i)
  if (byExt) return byExt[1].trim()
  return rest.split(/\s+/)[0]
}

/** 扫所有全局 hooks.json，找出 `node <路径>` 里已经不存在的文件 */
function danglingHooks(cfg) {
  const bad = []
  for (const dir of hookTargets(cfg, [])) {
    const p = join(dir, 'hooks.json')
    if (!existsSync(p)) continue
    const r = readHooks(p)
    if (!r.ok) { bad.push(p + ' 解析失败'); continue }
    for (const evs of Object.values(r.data || {})) {
      for (const arr of Object.values(evs || {})) {
        for (const item of [].concat(arr)) {
          for (const h of [].concat(item.hooks || item)) {
            if (!h || !h.command) continue
            const fp = extractHookScript(h.command)
            if (!fp) continue
            if (!existsSync(fp)) bad.push(fp)
          }
        }
      }
    }
  }
  return bad
}

/** 端口诊断四态：空闲 / 本机代理健康 / 第三方占用 / 系统保留（听不到也绑不上）。 */
export async function diagnosePort(cfg, port) {
  const alive = await probeAlive(port)
  if (alive.ok) return { state: 'own-proxy-healthy', detail: '本机代理健康（200 ok）' }
  const l = listening(port)
  if (l.listening) return { state: 'foreign-in-use', detail: '被其他程序占用（探活非 200 ok）' }
  const free = await portFree(port)
  if (free) return { state: 'available', detail: '空闲' }
  return { state: 'reserved-or-bind-failed', detail: '系统保留段或权限受限，端口监听不到也绑不上' }
}

export async function run(cfg, { flags }) {
  const items = []
  const push = (name, ok, detail = '') => items.push({ name, ok, detail })

  push('node>=20', Number(process.versions.node.split('.')[0]) >= 20, process.versions.node)
  push('宿主目录', Boolean(cfg.hostRoot), cfg.hostRoot || '未找到')
  push(basename(cfg.binaryPath || '') || 'language_server', existsSync(cfg.binaryPath || ''), cfg.binaryPath || '')
  push('app.asar', existsSync(cfg.asarPath || ''), cfg.asarPath || '')

  // 可写性：在 asar 同目录试写临时文件（hostRoot 缺失时不碰当前工作目录）
  let writable = false
  if (cfg.asarPath || cfg.hostRoot) {
    try {
      const probe = join(cfg.asarPath ? dirname(cfg.asarPath) : join(cfg.hostRoot, 'resources'), '.agarmor-write-test')
      writeFileSync(probe, 'x')
      rmSync(probe, { force: true })
      writable = true
    } catch { writable = false }
  }
  push('resources 可写', writable, writable ? '' : (cfg.hostRoot ? '被占用或权限不足' : '未找到宿主目录'))

  // 应用在跑 / 端口被占都是装好之后的常态，按信息项报，不算环境不合格
  const app = processRunning('Antigravity.exe')
  push('Antigravity 状态', true, app.running ? '运行中 → 写 exe/asar 会 deferred；重启用 agarmor app restart' : '未运行 → 可直接写 exe/asar')
  for (const port of [cfg.divert?.port ?? 50100, cfg.hud?.port ?? 50101]) {
    const d = await diagnosePort(cfg, port)
    push(`端口 ${port}`, true, d.state + ' · ' + d.detail)
  }

  // 出站代理诊断：显式暴露 SOCKS5/PAC 忽略提示，帮助排查 #45（model unavailable）
  const eg = resolveEgress(cfg)
  push('出站出口', true, eg.ignoredProxy
    ? `${describeEgress(eg)}（已忽略不支持协议 ${eg.ignoredProxy}，请改用 HTTP 代理或 Clash mixed-port）`
    : describeEgress(eg))

  // 钩子悬空：hooks.json 里 `node <路径>` 指向不存在的文件 → 每次工具调用都会挂
  try {
    const dangling = danglingHooks(cfg)
    push('钩子命令可解析', dangling.length === 0, dangling.length ? dangling.slice(0, 3).join(' ; ') : '')
  } catch (e) { push('钩子命令可解析', false, '检查失败: ' + (e?.message || e)) }

  const ok = items.every((i) => i.ok)
  if (flags.json) { console.log(JSON.stringify({ ok, items }, null, 2)); return ok ? EXIT.OK : EXIT.ACTION }
  for (const i of items) console.log(`${i.ok ? 'OK  ' : 'WARN'} ${i.name}${i.detail ? '  ' + i.detail : ''}`)
  return ok ? EXIT.OK : EXIT.ACTION
}
