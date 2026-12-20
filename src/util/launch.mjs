// 启动宿主：必须经 WMI Create。
// 坑：从本会话（每条命令一个短命 pwsh）用 Start-Process 起的 GUI 子进程，
// 会随控制台作业结束被杀掉，表现为「应用静默退出、main.log 不写」。
// macOS 没有这个坑：`open -a <bundle> --args ...` 经 launchd 拉起，进程与终端脱钩。
import { execFileSync } from 'node:child_process'
import { IS_MAC, shortName } from './platform.mjs'

export function launchApp(exePath, extraArgs = []) {
  if (IS_MAC) {
    // exePath 可能是 .app bundle，也可能传到 Contents/MacOS/Antigravity，统一收敛到 bundle
    const i = exePath.indexOf('.app/')
    const bundle = i >= 0 ? exePath.slice(0, i + 4) : exePath
    execFileSync('open', ['-a', bundle, '--args', ...extraArgs], { encoding: 'utf8', timeout: 30000 })
    let pid = null
    try { pid = Number(execFileSync('pgrep', ['-x', 'Antigravity'], { encoding: 'utf8', timeout: 10000 }).trim().split(/\s+/)[0]) || null } catch {}
    return { pid }
  }
  const line = ['"' + exePath + '"', ...extraArgs].join(' ')
  const args = [
    '-NoProfile', '-NonInteractive', '-Command',
    `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${line}' }; $r.ProcessId`,
  ]
  const out = execFileSync('powershell.exe', args, { encoding: 'utf8', timeout: 30000, windowsHide: true }).trim()
  return { pid: Number(out) || null }
}

export function isRunning(name = 'Antigravity.exe') {
  if (IS_MAC) {
    try {
      const out = execFileSync('pgrep', ['-x', shortName(name)], { encoding: 'utf8', timeout: 10000 }).trim()
      return Boolean(out)
    } catch { return false }
  }
  try {
    const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/NH'], { encoding: 'utf8', windowsHide: true })
    return /\.exe/i.test(out) && !/no tasks/i.test(out)
  } catch { return false }
}

export function killApp(names = ['Antigravity.exe', 'language_server.exe']) {
  for (const n of names) {
    if (IS_MAC) {
      try { execFileSync('pkill', ['-x', shortName(n)], { stdio: 'ignore' }) } catch {}
    } else {
      try { execFileSync('taskkill', ['/IM', n, '/F'], { stdio: 'ignore', windowsHide: true }) } catch {}
    }
  }
}
