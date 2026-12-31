// 平台抽象（macOS 移植）：上游只支持 Windows，这里把平台差异收敛到一处。
// Windows 行为保持原样；darwin 分支只在 process.platform==='darwin' 时生效。
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

export const IS_MAC = process.platform === 'darwin'
export const IS_WIN = process.platform === 'win32'
export const IS_LINUX = process.platform === 'linux'
export const IS_ANDROID = process.platform === 'android'
export const IS_LINUX_LIKE = IS_LINUX || IS_ANDROID
export const IS_POSIX = !IS_WIN
export const HOME = homedir()

/** 'Antigravity.exe' -> 'Antigravity'（macOS 进程名没有 .exe 后缀） */
export const shortName = (name) => String(name || '').replace(/\.exe$/i, '')

/** 从 Contents 目录推出 .app bundle 路径（非 mac 或非 bundle 时原样返回） */
export function appBundleOf(hostRoot) {
  if (!hostRoot) return hostRoot
  return basename(hostRoot) === 'Contents' ? dirname(hostRoot) : hostRoot
}

/** 单个 Mach-O 文件 ad-hoc 签名（arm64 上未签名/签名失效的可执行文件会被内核直接杀）。 */
export function adhocSignFile(file) {
  if (!IS_MAC || !file) return { ok: false, skipped: true }
  try {
    execFileSync('codesign', ['--force', '--sign', '-', file], { stdio: 'ignore', timeout: 120000 })
    return { ok: true }
  } catch (e) {
    return { ok: false, err: e.message }
  }
}

/**
 * 改过 app.asar / language_server / app-update.yml 之后，bundle 的代码签名整体失效，
 * 不重签应用根本起不来——这一步在 Windows 上不存在，macOS 上是硬前置。
 * 只对真实 .app bundle 生效；单测里的临时目录（hostRoot 不是 Contents/Pods）直接跳过。
 *
 * 注意顺序：language_server 是 Resources/bin 下的独立 Mach-O，`codesign --deep` 只把它当
 * 资源封进 CodeResources、不会给它自己的签名——文件里还留着 Google 的旧签名但内容已改，
 * AMFI 在 Electron spawn 它时直接 SIGKILL（Startup failed: Language server exited ... signal=SIGKILL）。
 * 所以必须先给它单独 ad-hoc 签名，再 --deep 签 bundle 把新签名封进去。
 */
export function signAppBundle(cfg) {
  if (!IS_MAC || !cfg?.hostRoot) return { ok: false, skipped: true }
  const bundle = appBundleOf(cfg.hostRoot)
  if (!bundle.endsWith('.app')) return { ok: false, skipped: true }
  if (!existsSync(join(bundle, 'Contents', 'MacOS'))) return { ok: false, skipped: true }
  if (cfg.binaryPath && existsSync(cfg.binaryPath)) {
    const ls = adhocSignFile(cfg.binaryPath)
    if (!ls.ok) return { ok: false, bundle, err: 'language_server 单独签名失败：' + ls.err }
  }
  try {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'ignore', timeout: 300000 })
    return { ok: true, bundle }
  } catch (e) {
    return { ok: false, bundle, err: e.message }
  }
}
