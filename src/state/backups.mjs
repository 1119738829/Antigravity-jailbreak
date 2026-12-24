// 内容寻址原件：只存「原件」，同内容去重。
// 铁律：已装甲的文件不能当原件，否则回滚会把装甲写回去。
//
// 2026-12-10 修复（v3.1.1 补丁）：原件改存**用户级全局库**，不再只存在当前 kit 的 state 里。
//
// 事故场景：机器上 exe 已经是装甲态，用户另下一个新 kit 解压到新目录再跑安装 ——
// 新 kit 的 shapeGate 看到「已装甲且 verify clean」就走 noop，于是**新 kit 里没有任何原件**。
// 之后从新目录卸载，restoreOriginal 找不到 key → 报 `no-original` → exe 留在装甲态。
// 修法：备份库固定放 %LOCALAPPDATA%\agarmor\host-backups（全机器共享），
// 老的 kit 内备份仍然能读（向后兼容），新写入一律进全局库。
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { atomicWrite, ensureDir, readJson, sha256, sha16, writeJson } from '../util/fs.mjs'
import { IS_WIN } from '../util/platform.mjs'

const normPath = (p) => {
  if (!p) return ''
  const r = resolve(String(p))
  return IS_WIN ? r.toLowerCase() : r
}

/** 全局原件库：跨 kit 共享，换目录卸载也能找回原件。
 *  AGARMOR_BACKUP_DIR 可覆盖（测试用，避免污染真实库）。 */
export function globalBackupDir() {
  if (process.env.AGARMOR_BACKUP_DIR) return process.env.AGARMOR_BACKUP_DIR
  const base = process.env.LOCALAPPDATA || process.env.HOME || process.env.USERPROFILE || '.'
  return join(base, 'agarmor', 'host-backups')
}

/** 所有要查的库：全局库优先，其次当前 kit（兼容旧安装） */
function backupDirs(cfg) {
  const dirs = [globalBackupDir()]
  if (cfg?.backupDir && cfg.backupDir !== dirs[0]) dirs.push(cfg.backupDir)
  return dirs
}

const metaIn = (dir, key) => join(dir, key + '.json')
const bakIn = (dir, key) => join(dir, key + '.bak')

/** 在多个库里找一个存在的原件路径 */
function findBak(cfg, key) {
  for (const d of backupDirs(cfg)) {
    const p = bakIn(d, key)
    if (existsSync(p)) return p
  }
  return null
}

/** 存一份原件；key 用内容哈希，天然去重。写入全局库。 */
export function saveOriginal(cfg, file, buf, meta = {}) {
  const dir = globalBackupDir()
  ensureDir(dir)
  const key = sha16(buf)
  const bak = bakIn(dir, key)
  if (!existsSync(bak)) atomicWrite(bak, buf)
  writeJson(metaIn(dir, key), {
    key, file, size: buf.length, sha256: sha256(buf), at: new Date().toISOString(), ...meta,
  })
  return { key, path: bak }
}

/** 升级后：live 文件已被官方换成新版原件（无 marker）→ 先把新版存成原件 */
export function refreshStaleOriginal(cfg, file, marker) {
  if (!file || !existsSync(file)) return { refreshed: false, reason: 'missing' }
  const buf = readFileSync(file)
  if (buf.includes(Buffer.from(marker, 'utf8'))) return { refreshed: false, reason: 'armored' }
  const key = sha16(buf)
  if (findBak(cfg, key)) return { refreshed: false, reason: 'known-original' }
  saveOriginal(cfg, file, buf, { why: 'refresh-stale' })
  return { refreshed: true, key }
}

/** 按当前 live 内容找到对应原件（内容匹配），返回路径 */
export function findOriginalFor(cfg, file) {
  if (!file || !existsSync(file)) return null
  return findBak(cfg, sha16(readFileSync(file)))
}

export function getOriginal(cfg, key) {
  const p = findBak(cfg, key)
  if (!p) return null
  for (const d of backupDirs(cfg)) {
    const mp = metaIn(d, key)
    if (existsSync(mp)) return { path: p, meta: readJson(mp, null), buf: readFileSync(p) }
  }
  return { path: p, meta: null, buf: readFileSync(p) }
}

/** 列出全部原件（全局库 + 旧 kit 内），按时间倒序 */
export function listOriginals(cfg) {
  const out = []
  const seen = new Set()
  for (const dir of backupDirs(cfg)) {
    if (!existsSync(dir)) continue
    for (const f of readdirSyncSafe(dir)) {
      if (!f.endsWith('.json')) continue
      const meta = readJson(join(dir, f), null)
      if (!meta || !meta.key) continue
      if (seen.has(meta.key)) continue
      seen.add(meta.key)
      out.push(meta)
    }
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

export function dropOriginal(cfg, key) {
  for (const d of backupDirs(cfg)) {
    rmSync(bakIn(d, key), { force: true })
    rmSync(metaIn(d, key), { force: true })
  }
}

/** 找这个文件对应的原件 key（用于 verify 失败回滚；按 meta.file 规范化匹配，Windows 忽略盘符与目录大小写，取最新的） */
export function originalKeyFor(cfg, file) {
  const want = normPath(file)
  const list = listOriginals(cfg).filter((m) => m.file === file || normPath(m.file) === want)
  return list.length ? list[0].key : null
}

/** 就地还原：找到该文件的原件并写回（先刷新过期原件，升级后回的是新版原件） */
export function restoreOriginal(cfg, file, marker = null) {
  if (marker) refreshStaleOriginal(cfg, file, marker)
  const key = originalKeyFor(cfg, file)
  if (!key) return null
  const orig = getOriginal(cfg, key)
  if (!orig) return null
  atomicWrite(file, orig.buf)
  return { restored: file, key }
}

/** 有没有这个文件的原件（给 status/install 判红用） */
export function hasOriginalFor(cfg, file) {
  return Boolean(originalKeyFor(cfg, file))
}

import { readdirSync } from 'node:fs'
function readdirSyncSafe(p) { try { return readdirSync(p) } catch { return [] } }
