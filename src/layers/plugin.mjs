// 原生侧边栏控制面板插件层：将控制台收入 Antigravity 侧边栏插件槽（替代侵入式悬浮绿框）
//
// 安装目标：<geminiHome>/config/plugins/agarmor/
// 通过 sidecars/agarmor_panel/kit.json 记录当前 kit 路径，全程零硬编码用户目录，跨平台通用。
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, copyAtomic, ensureDir, readJson, sha256File } from '../util/fs.mjs'
import { ROOT } from '../util/paths.mjs'
import { log } from '../util/log.mjs'

export const PLUGIN_FILES = [
  'plugin.json',
  'logo.svg',
  join('sidecars', 'agarmor_panel', 'package.json'),
  join('sidecars', 'agarmor_panel', 'sidecar.json'),
  join('sidecars', 'agarmor_panel', 'server.mjs'),
  join('sidecars', 'agarmor_panel', 'kit_bridge.mjs'),
  join('sidecars', 'agarmor_panel', 'ui.mjs'),
]

export const pluginDir = (cfg) => join(cfg.geminiHome, 'config', 'plugins', 'agarmor')
export const kitPointerPath = (cfg) => join(pluginDir(cfg), 'sidecars', 'agarmor_panel', 'kit.json')

export function status(cfg) {
  const srcBase = join(cfg.assetsDir, 'plugin')
  const dstBase = pluginDir(cfg)
  const notes = []
  let pending = 0

  for (const rel of PLUGIN_FILES) {
    const src = join(srcBase, rel)
    const dst = join(dstBase, rel)
    if (!existsSync(src)) continue
    if (!existsSync(dst)) { pending++; notes.push('missing ' + rel); continue }
    if (sha256File(src) !== sha256File(dst)) { pending++; notes.push('drifted ' + rel) }
  }
  const ptr = readJson(kitPointerPath(cfg), null)
  const wantKit = cfg.kitRoot || ROOT
  if (!ptr || ptr.kitDir !== wantKit) { pending++; notes.push('kit-pointer') }

  return { layer: 'plugin', pending, notes, path: dstBase }
}

export function install(cfg, { apply = false } = {}) {
  const srcBase = join(cfg.assetsDir, 'plugin')
  const dstBase = pluginDir(cfg)
  const wantKit = cfg.kitRoot || ROOT
  const st = status(cfg)
  if (st.pending === 0) { log.info('plugin: aligned (noop)'); return { changed: false, path: dstBase } }
  log.info(`plugin: sync ${dstBase} (${st.pending} pending)`)
  if (!apply) return { changed: false, planned: true, path: dstBase }

  for (const rel of PLUGIN_FILES) {
    const src = join(srcBase, rel)
    if (!existsSync(src)) continue
    copyAtomic(src, join(dstBase, rel))
  }
  ensureDir(join(dstBase, 'sidecars', 'agarmor_panel'))
  atomicWrite(kitPointerPath(cfg), JSON.stringify({ kitDir: wantKit }, null, 2) + '\n')
  log.ok('plugin: 原生侧边栏插件已部署 ' + dstBase)
  return { changed: true, path: dstBase }
}

export function rollback(cfg) {
  const dstBase = pluginDir(cfg)
  if (!existsSync(dstBase)) return { removed: false, reason: 'nothing' }
  rmSync(dstBase, { recursive: true, force: true })
  return { removed: true, path: dstBase }
}
