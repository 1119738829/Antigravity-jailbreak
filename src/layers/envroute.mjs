// 零改盘环境变量路由层（--zero-patch）：
// 通过官方 language_server.exe 原生支持的 CLOUD_CODE_URL 环境变量将流量改道到本地 divert 代理，
// 免修改 app.asar 与 language_server.exe（保官方数字签名 + 保官方自动更新 + 兼容所有汉化包）。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite } from '../util/fs.mjs'
import { IS_MAC, IS_WIN } from '../util/platform.mjs'
import { ROOT } from '../util/paths.mjs'
import { log } from '../util/log.mjs'

export function expectedRouteUrl(cfg) {
  const port = Number(cfg?.divert?.port || 50100)
  return `http://127.0.0.1:${port}`
}

function readWinUserEnv(name) {
  if (!IS_WIN) return null
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], {
      encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    const m = String(out || '').match(new RegExp(`${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+)`))
    return m ? m[1].trim() : null
  } catch { return null }
}

function writeWinUserEnv(name, value) {
  if (!IS_WIN) return false
  execFileSync('reg', ['add', 'HKCU\\Environment', '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], {
    encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: 'ignore',
  })
  // 广播 WM_SETTINGCHANGE，让之后新启动的桌面进程（包括 Antigravity）无需注销即可继承 CLOUD_CODE_URL
  try {
    const ps = 'Add-Type -Namespace W -Name N -MemberDefinition \'[DllImport("user32.dll",SetLastError=true,CharSet=CharSet.Auto)]public static extern IntPtr SendMessageTimeout(IntPtr h,uint m,UIntPtr w,string l,uint f,uint t,out UIntPtr r);\'; $r=[UIntPtr]::Zero; [W.N]::SendMessageTimeout([IntPtr]0xffff,0x1A,[UIntPtr]::Zero,"Environment",2,1000,[ref]$r) | Out-Null'
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: 'ignore',
    })
  } catch {}
  return true
}

function deleteWinUserEnv(name) {
  if (!IS_WIN) return false
  try {
    execFileSync('reg', ['delete', 'HKCU\\Environment', '/v', name, '/f'], {
      encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: 'ignore',
    })
    return true
  } catch { return false }
}

function configPathFor(cfg) {
  return cfg?.configPath || join(cfg?.kitRoot || ROOT, 'agarmor.config.json')
}

export function writeRoutingConfig(cfg, routingVal) {
  const p = configPathFor(cfg)
  let raw = {}
  if (existsSync(p)) {
    try { raw = JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) } catch { raw = {} }
  }
  if (routingVal) raw.routing = routingVal
  else if (raw.routing && raw.routing.mode === 'env') delete raw.routing
  atomicWrite(p, JSON.stringify(raw, null, 2) + '\n')
  if (cfg) cfg.routing = raw.routing
  return p
}

export function status(cfg, { skipSystemEnv = false } = {}) {
  const wantUrl = expectedRouteUrl(cfg)
  const notes = []
  let pending = 0

  if (cfg?.routing?.mode !== 'env' || cfg?.routing?.url !== wantUrl) {
    pending++
    notes.push('config-routing-env')
  }
  let sysVal = null
  if (!skipSystemEnv && IS_WIN) {
    sysVal = readWinUserEnv('CLOUD_CODE_URL')
    if (sysVal !== wantUrl) {
      pending++
      notes.push('hkcu-CLOUD_CODE_URL')
    }
  }
  return { layer: 'envroute', pending, notes, wantUrl, sysVal }
}

export function install(cfg, { apply = false, skipSystemEnv = false } = {}) {
  const wantUrl = expectedRouteUrl(cfg)
  const st = status(cfg, { skipSystemEnv })
  if (st.pending === 0) {
    log.info('envroute: aligned (noop)')
    return { changed: false, url: wantUrl }
  }
  log.info(`envroute: CLOUD_CODE_URL=${wantUrl} (${st.pending} pending)`)
  if (!apply) return { changed: false, planned: true, url: wantUrl }

  writeRoutingConfig(cfg, { mode: 'env', url: wantUrl })
  if (!skipSystemEnv) {
    if (IS_WIN) {
      writeWinUserEnv('CLOUD_CODE_URL', wantUrl)
    } else if (IS_MAC) {
      try { execFileSync('launchctl', ['setenv', 'CLOUD_CODE_URL', wantUrl], { timeout: 5000, stdio: 'ignore' }) } catch {}
    }
  }
  process.env.CLOUD_CODE_URL = wantUrl
  log.ok(`envroute: 已配置零改盘环境变量 CLOUD_CODE_URL=${wantUrl}（重启 Antigravity 生效）`)
  return { changed: true, url: wantUrl }
}

export function rollback(cfg, { skipSystemEnv = false } = {}) {
  let removed = false
  if (cfg?.routing?.mode === 'env' || existsSync(configPathFor(cfg))) {
    try {
      const p = configPathFor(cfg)
      if (existsSync(p)) {
        const raw = JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
        if (raw?.routing?.mode === 'env') {
          writeRoutingConfig(cfg, null)
          removed = true
        }
      }
    } catch {}
  }
  if (!skipSystemEnv) {
    if (IS_WIN && deleteWinUserEnv('CLOUD_CODE_URL')) removed = true
    else if (IS_MAC) {
      try { execFileSync('launchctl', ['unsetenv', 'CLOUD_CODE_URL'], { timeout: 5000, stdio: 'ignore' }); removed = true } catch {}
    }
  }
  delete process.env.CLOUD_CODE_URL
  return { removed, reason: removed ? 'removed' : 'nothing' }
}
