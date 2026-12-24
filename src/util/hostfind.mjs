// 宿主根目录探测：四级兜底，写死路径只是最后一环
//
// 顺序（越靠前越可信，全部都要过"像不像 Antigravity 安装目录"的结构校验）：
//  1) --app / AGARMOR_APP 显式指定
//  2) 运行中的 Antigravity 进程，从 exe 路径往上回溯
//  3) 常见安装路径（O(1)，不扫盘）
//  4) 注册表卸载项里的 InstallLocation / DisplayIcon
// 探不到就返回 null，让调用方报"探测失败"，绝不猜一个不存在的目录继续跑。
import { existsSync, readdirSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { IS_MAC, IS_WIN, IS_LINUX, HOME } from './platform.mjs'

export function linuxCommonRoots(home = HOME) {
  return [
    '/opt/Antigravity',
    '/opt/antigravity',
    '/usr/share/antigravity',
    '/usr/lib/antigravity',
    join(home, '.local', 'share', 'antigravity'),
    join(home, '.local', 'opt', 'antigravity'),
  ]
}

const looksLikeRoot = (dir) => {
  if (!dir || !existsSync(dir)) return false
  return existsSync(join(dir, 'resources', 'app.asar')) || existsSync(join(dir, 'Resources', 'app.asar'))
    || existsSync(join(dir, 'resources', 'app-update.yml')) || existsSync(join(dir, 'Resources', 'app-update.yml'))
}

function fromRunningProcess() {
  if (IS_MAC) {
    try {
      const pid = execFileSync('pgrep', ['-x', 'Antigravity'], { encoding: 'utf8', timeout: 15000 }).trim().split(/\s+/)[0]
      if (!pid) return null
      const exe = execFileSync('ps', ['-o', 'comm=', '-p', pid], { encoding: 'utf8', timeout: 15000 }).trim()
      if (!exe) return null
      let dir = join(exe, '..')
      for (let i = 0; i < 4; i++) {
        if (looksLikeRoot(dir)) return dir
        dir = join(dir, '..')
      }
      return null
    } catch { return null }
  }
  if (IS_LINUX) {
    try {
      const pids = execFileSync('pgrep', ['-fi', 'antigravity'], { encoding: 'utf8', timeout: 10000 })
        .trim().split(/\s+/).filter(Boolean)
      for (const pid of pids) {
        let exe = ''
        try { exe = readlinkSync(`/proc/${pid}/exe`) } catch { continue }
        let dir = join(exe, '..')
        for (let i = 0; i < 4; i++) {
          if (looksLikeRoot(dir)) return dir
          dir = join(dir, '..')
        }
      }
      return null
    } catch { return null }
  }
  if (!IS_WIN) return null
  try {
    const ps = [
      "$ErrorActionPreference='SilentlyContinue'",
      "Get-Process -Name Antigravity | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path",
    ].join('; ')
    const out = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 15000, windowsHide: true }).trim()
    if (!out) return null
    let dir = join(out, '..')
    for (let i = 0; i < 4; i++) {
      if (looksLikeRoot(dir)) return dir
      dir = join(dir, '..')
    }
  } catch { /* 没进程或没权限 */ }
  return null
}

function fromCommonPaths() {
  if (IS_MAC) {
    for (const r of ['/Applications/Antigravity.app/Contents', join(HOME, 'Applications', 'Antigravity.app', 'Contents')]) {
      if (looksLikeRoot(r)) return r
    }
    return null
  }
  if (IS_LINUX) {
    for (const r of linuxCommonRoots()) {
      if (looksLikeRoot(r)) return r
    }
    return null
  }
  const bases = [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['ProgramFiles(x86)']].filter(Boolean)
  const rels = ['Programs\\antigravity', 'Programs\\Antigravity', 'Antigravity', 'Google\\Antigravity']
  for (const b of bases) for (const r of rels) if (looksLikeRoot(join(b, r))) return join(b, r)
  return null
}

function fromRegistry() {
  if (IS_LINUX) {
    try {
      const pids = execFileSync('pgrep', ['-fi', 'antigravity'], { encoding: 'utf8', timeout: 10000 })
        .trim().split(/\s+/).filter(Boolean)
      for (const pid of pids) {
        let exe = ''
        try { exe = readlinkSync(`/proc/${pid}/exe`) } catch { continue }
        let dir = join(exe, '..')
        for (let i = 0; i < 4; i++) {
          if (looksLikeRoot(dir)) return dir
          dir = join(dir, '..')
        }
      }
      return null
    } catch { return null }
  }
  if (!IS_WIN) return null
  const roots = [
    'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
    'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
    'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  ]
  for (const rk of roots) {
    try {
      const ps = [
        "$ErrorActionPreference='SilentlyContinue'",
        `Get-ItemProperty '${rk}' | Where-Object { $_.DisplayName -like '*Antigravity*' } | ForEach-Object { $_.InstallLocation; $_.DisplayIcon }`,
      ].join('; ')
      const out = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 20000, windowsHide: true })
      for (const line of out.split(/\r?\n/)) {
        let c = line.trim().replace(/^"(.*)"$/, '$1').split(',')[0]
        if (!c) continue
        if (existsSync(c)) {
          // DisplayIcon 给的是文件，InstallLocation 给的是目录
          const dir = c.endsWith('.exe') ? join(c, '..') : c
          if (looksLikeRoot(dir)) return dir
        }
      }
    } catch { /* 该根没有 */ }
  }
  return null
}

export function findHostRoot({ explicit = '' } = {}) {
  const tries = [
    ['explicit', () => (looksLikeRoot(explicit) ? explicit : null)],
    ['env', () => (looksLikeRoot(process.env.AGARMOR_APP || '') ? process.env.AGARMOR_APP : null)],
    ['process', fromRunningProcess],
    ['common', fromCommonPaths],
    ['registry', fromRegistry],
  ]
  for (const [how, fn] of tries) {
    try {
      const dir = fn()
      if (dir) return { root: dir, how }
    } catch { /* 下一级 */ }
  }
  return { root: null, how: 'none' }
}

/** 明确的失败信息，别让人猜 */
export function describeMissing() {
  return 'Antigravity 安装目录探测失败：先启动一次应用，或用 --app=<目录> / AGARMOR_APP 指定'
}

export function looksLikeHost(dir) {
  return looksLikeRoot(dir)
}

export function listUsableRoots() {
  if (IS_MAC) {
    if (IS_LINUX) {
    const out = [...linuxCommonRoots()]
    for (const b of ['/opt', '/usr/share', '/usr/lib', join(HOME, '.local', 'share')]) {
      try { for (const n of readdirSync(b)) if (/antigravity/i.test(n)) out.push(join(b, n)) } catch {}
    }
    return [...new Set(out)].filter(looksLikeRoot)
  }
  const out = []
    for (const b of ['/Applications', join(HOME, 'Applications')]) {
      try { for (const n of readdirSync(b)) if (/antigravity\.app$/i.test(n)) out.push(join(b, n, 'Contents')) } catch {}
    }
    return out.filter(looksLikeRoot)
  }
  if (IS_LINUX) {
    const out = [...linuxCommonRoots()]
    for (const b of ['/opt', '/usr/share', '/usr/lib', join(HOME, '.local', 'share')]) {
      try { for (const n of readdirSync(b)) if (/antigravity/i.test(n)) out.push(join(b, n)) } catch {}
    }
    return [...new Set(out)].filter(looksLikeRoot)
  }
  const out = []
  for (const b of [process.env.LOCALAPPDATA, process.env.PROGRAMFILES].filter(Boolean)) {
    try { for (const n of readdirSync(b)) if (/antigravity/i.test(n)) out.push(join(b, n)) } catch {}
  }
  return out.filter(looksLikeRoot)
}
