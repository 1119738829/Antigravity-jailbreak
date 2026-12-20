// 探活：落盘 exe/asar 之后必须能证明宿主还活着、且 LS 连的是 divert
import { execFileSync } from 'node:child_process'
import { IS_MAC, shortName } from '../util/platform.mjs'

export function processRunning(name) {
  if (IS_MAC) {
    try {
      const out = execFileSync('pgrep', ['-x', shortName(name)], { encoding: 'utf8', timeout: 10000 }).trim()
      return { running: Boolean(out), raw: out.split(/\s+/)[0] || '' }
    } catch (e) { return { running: false, error: e.message } }
  }
  try {
    const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/NH'], { encoding: 'utf8', windowsHide: true })
    return { running: /\.exe|image name/i.test(out) && !/no tasks/i.test(out), raw: out.split(/\r?\n/)[0] || '' }
  } catch (e) { return { running: false, error: e.message } }
}

export function listening(port) {
  if (IS_MAC) {
    try {
      const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 10000 }).trim()
      const pid = out.split(/\s+/).filter(Boolean)[0] || null
      return { listening: Boolean(pid), line: pid ? `pid ${pid}` : null }
    } catch (e) { return { listening: false, error: e.message } }
  }
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true })
    const hit = out.split(/\r?\n/).find((l) => l.includes(':' + port) && /LISTENING/i.test(l))
    return { listening: Boolean(hit), line: hit ? hit.trim() : null }
  } catch (e) { return { listening: false, error: e.message } }
}

/** 一条最小请求：能拿到 200 或 401（鉴权错）都说明通道在 */
export async function probeHttp(url, { timeoutMs = 8000 } = {}) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: 'GET', signal: ac.signal })
    return { ok: res.status < 500, status: res.status }
  } catch (e) { return { ok: false, error: e.message } } finally { clearTimeout(t) }
}

export async function aliveReport(cfg) {
  const app = processRunning('Antigravity.exe')
  const ls = processRunning('language_server.exe')
  const divert = listening(cfg.divert?.port ?? 50100)
  const http = divert.listening ? await probeHttp(`http://127.0.0.1:${cfg.divert?.port ?? 50100}/__agarmor_alive`) : { ok: false }
  const reasons = []
  if (!app.running) reasons.push('app-not-running')
  if (!ls.running) reasons.push('ls-not-running')
  if (!divert.listening) reasons.push('divert-not-listening')
  return { app, ls, divert, http, reasons, ok: reasons.length === 0 }
}
