// 出站路径：divert 往上游发请求时走哪条路。
//
// 事故背景（论坛 12 楼那份诊断的机制，在本仓同样成立）：
//   asar 把 `--cloud_code_endpoint` 改指本地后，`loadCodeAssist` 这类**账号类请求**也会进本代理；
//   而我们过去只会裸连。用户如果用 Clash TUN 并且关掉了 Windows「系统代理」（ProxyEnable=0），
//   node 发出的裸连接不一定被 TUN 接管 → 15 秒超时 → 502 → 应用卡在 OAuth 换 token，
//   表现为「登录无网络」。所以按"配置 → 环境变量 → 系统代理 → 裸连"依次找出口，并把结果写进日志。
import { execFileSync } from 'node:child_process'
import { connect as netConnect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { IS_MAC, IS_WIN, IS_LINUX } from '../util/platform.mjs'

/** 解析 GNOME gsettings 输出（带或不带外层单引号），仅在 mode='manual' 时拼出代理地址 */
export function parseGnomeProxy(mode, host, port) {
  const unq = (s) => String(s || '').trim().replace(/^'+|'+$/g, '')
  if (unq(mode) !== 'manual') return null
  const h = unq(host)
  const p = Number(unq(port))
  if (!h || !p) return null
  return parseProxyUrl(`http://${h}:${p}`)
}

export const DIRECT = { kind: 'direct', url: '' }

export function parseProxyUrl(raw) {
  if (!raw) return null
  let s = String(raw).trim()
  if (!s) return null
  if (!/^[a-z]+:\/\//i.test(s)) s = 'http://' + s
  try {
    const u = new URL(s)
    if (!/^https?:$/.test(u.protocol)) return null   // socks / PAC 暂不支持，明确返回 null 而不是瞎猜
    if (!u.hostname || !u.port) return null
    // 保留代理认证凭据（http://user:pass@host:port）；无凭据时 url 与原格式完全一致
    const auth = (u.username || u.password) ? `${u.username}${u.password ? ':' + u.password : ''}@` : ''
    return { kind: 'http', url: `${u.protocol}//${auth}${u.hostname}:${u.port}` }
  } catch { return null }
}

const defaultExec = (args) => execFileSync('reg', args, { encoding: 'utf8', windowsHide: true, timeout: 3000 })

/** 读「系统代理」：Windows 走注册表 Internet Settings，macOS 走 scutil --proxy，Linux 走 GNOME gsettings（无桌面则静默返回 null）。给了 run 注入就按老路解析（单测用）。 */
export function systemProxy({ run } = {}) {
  if (!run && IS_MAC) {
    try {
      const out = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', timeout: 3000 })
      const get = (name) => {
        const m = String(out).match(new RegExp('^\\s*' + name + '\\s*:\\s*(.+)$', 'm'))
        return m ? m[1].trim() : ''
      }
      const httpsOn = get('HTTPSEnable') === '1'
      const httpOn = get('HTTPEnable') === '1'
      if (!httpsOn && !httpOn) return null
      const host = httpsOn ? get('HTTPSProxy') : get('HTTPProxy')
      const port = httpsOn ? get('HTTPSPort') : get('HTTPPort')
      if (!host || !port) return null
      return parseProxyUrl(`http://${host}:${port}`)
    } catch { return null }
  }
  if (!run && IS_LINUX) {
    const gget = (schema, key) => {
      try { return execFileSync('gsettings', ['get', schema, key], { encoding: 'utf8', timeout: 2000 }).trim() }
      catch { return '' }
    }
    const mode = gget('org.gnome.system.proxy', 'mode')
    const https = parseGnomeProxy(mode, gget('org.gnome.system.proxy.https', 'host'), gget('org.gnome.system.proxy.https', 'port'))
    if (https) return https
    return parseGnomeProxy(mode, gget('org.gnome.system.proxy.http', 'host'), gget('org.gnome.system.proxy.http', 'port'))
  }
  if (!run && !IS_WIN) return null
  const exec = run || defaultExec
  try {
    const out = exec(['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'])
    const get = (name) => {
      const m = String(out).match(new RegExp(name + '\\s+REG_\\w+\\s+(.+)'))
      return m ? m[1].trim() : ''
    }
    if (get('ProxyEnable') !== '0x1') return null
    const server = get('ProxyServer')
    if (!server) return null
    const part = server.includes('=')
      ? ((server.split(';').find((p) => /^https=/i.test(p)) || server.split(';').find((p) => /^http=/i.test(p)) || '').split('=')[1])
      : server
    return parseProxyUrl(part)
  } catch { return null }
}

/** 我们自己的私有出口变量：与用户的 HTTPS_PROXY 解耦，避免叠车 */
export const PRIVATE_ENV = 'AGARMOR_UPSTREAM_PROXY'

/** 这个代理地址是不是就打在我们自己身上（50100）—— 打在自己身上必须直连，否则环回 */
export function isSelfProxy(p, port = 50100) {
  if (!p?.url) return false
  try {
    const u = new URL(p.url)
    const host = u.hostname.replace(/^\[|\]$/g, '')
    if (!['127.0.0.1', 'localhost', '::1', '0.0.0.0'].includes(host)) return false
    return Number(u.port || 80) === Number(port)
  } catch { return false }
}

/** 识别不支持的代理协议（socks5/socks4/PAC），用于向日志与 doctor 明示原因而非静默直连 */
export function detectUnsupportedProxy(raw) {
  if (!raw || typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s || s === 'direct') return null
  if (/^(?:socks[45]h?|pac):\/\//i.test(s)) return s
  return null
}

/** 判断是否为上级本地代理不可达错误（仅用于自动探测到的 system/env 代理一键回退直连，修复 Issue #45） */
export function isProxyConnectError(err) {
  const code = String(err?.code || '')
  const msg = String(err?.message || err || '')
  if (/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/.test(code)) return true
  return /ECONNREFUSED|proxy-connect-timeout|proxy-connect-\d+|proxy-connect-bad/i.test(msg)
}

/** 显式配置 > 私有环境变量 > HTTPS_PROXY > 系统代理 > 直连（命中自己的一律降为直连） */
export function resolveEgress(cfg = {}, env = process.env, deps = {}) {
  const port = cfg.divert?.port || 50100
  const explicit = cfg.divert?.proxy
  if (explicit === 'direct' || explicit === false) return { ...DIRECT, why: 'config:direct' }
  let ignoredProxy = detectUnsupportedProxy(explicit)
  const fromCfg = parseProxyUrl(explicit)
  if (fromCfg) return selfGuard({ ...fromCfg, why: 'config' }, port)

  const privRaw = env[PRIVATE_ENV]
  if (!ignoredProxy) ignoredProxy = detectUnsupportedProxy(privRaw)
  const fromPrivate = parseProxyUrl(privRaw)
  if (fromPrivate) return selfGuard({ ...fromPrivate, why: 'private-env' }, port)

  const envRaw = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY || env.all_proxy
  if (!ignoredProxy) ignoredProxy = detectUnsupportedProxy(envRaw)
  const fromEnv = parseProxyUrl(envRaw)
  if (fromEnv) return selfGuard({ ...fromEnv, why: 'env' }, port)

  const fromSys = systemProxy(deps)
  if (fromSys) return selfGuard({ ...fromSys, why: 'system' }, port)

  return ignoredProxy
    ? { ...DIRECT, why: 'fallback-direct', ignoredProxy }
    : { ...DIRECT, why: 'fallback-direct' }
}

function selfGuard(e, port) {
  if (!isSelfProxy(e, port)) return e
  return { ...DIRECT, why: e.why + ':self-loop' }
}

export function describeEgress(e) {
  if (e.kind === 'direct') return `direct(${e.why})`
  // 日志/状态/HUD 会展示出口 URL，代理密码要打码不能明文落盘
  const safeUrl = String(e.url || '').replace(/\/\/[^/@]+@/, '//***@')
  return `${safeUrl}(${e.why})`
}

/** 这条路叠车的风险提示：2.39 起客户端自己会读系统代理，我们再跟着读就成了两段 */
export function egressRisk(e) {
  if (e.why === 'env' || e.why === 'system') {
    return `${e.why} 出口可能与客户端自身的系统代理叠车（2.39 起客户端会读系统代理）；不稳就设 ${PRIVATE_ENV} 或 divert.proxy=direct`
  }
  return ''
}

/** 通过 HTTP 代理建到 host:port 的 TLS 隧道（CONNECT） */
export function tunnelViaProxy(proxyUrl, host, port, timeoutMs = 20000) {
  const p = new URL(proxyUrl)
  return new Promise((resolve, reject) => {
    const isTlsProxy = /^https:$/i.test(p.protocol)
    const proxyPort = Number(p.port || (isTlsProxy ? 443 : 80))
    const sock = isTlsProxy
      ? tlsConnect({ host: p.hostname, port: proxyPort, servername: p.hostname })
      : netConnect({ host: p.hostname, port: proxyPort })
    let tls = null
    let done = false
    const fail = (e) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { tls && tls.destroy() } catch {}
      try { sock.destroy() } catch {}
      reject(e)
    }
    const timer = setTimeout(() => fail(new Error('proxy-connect-timeout')), timeoutMs)
    timer.unref && timer.unref()
    const user = p.username ? decodeURIComponent(p.username) : ''
    const pass = p.password ? decodeURIComponent(p.password) : ''
    const proxyAuth = (user || pass) ? 'Proxy-Authorization: Basic ' + Buffer.from(user + ':' + pass).toString('base64') + '\r\n' : ''

    sock.on('error', fail)
    sock.on(isTlsProxy ? 'secureConnect' : 'connect', () => {
      sock.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nProxy-Connection: keep-alive\r\n${proxyAuth}\r\n`)
    })
    let buf = ''
    const onData = (chunk) => {
      buf += chunk.toString('latin1')
      if (!buf.includes('\r\n\r\n')) return
      sock.removeListener('data', onData)
      const line = buf.split('\r\n')[0] || ''
      const m = line.match(/^HTTP\/1\.[01]\s+(\d{3})/)
      const code = m ? Number(m[1]) : 0
      if (code !== 200) { return fail(new Error('proxy-connect-' + (code || 'bad'))) }
      if (done) return
      // 计时器一直保驾到 TLS secureConnect 完成，避免节点抽风卡在 TLS 握手阶段永久挂起
      tls = tlsConnect({ socket: sock, servername: host })
      tls.on('error', fail)
      tls.once('secureConnect', () => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(tls)
      })
    }
    sock.on('data', onData)
  })
}
