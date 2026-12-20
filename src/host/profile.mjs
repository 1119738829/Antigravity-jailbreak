// 宿主画像：加载、形状门、外来装甲识别
//
// 形状门五档（评审 §5.2）：exact / near / foreign / armored / armored-residual，外加 foreign-armor。
// 铁律：foreign 只能 reanchor；--force 只越冷却与 near，永不越 foreign。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, sha256File } from '../util/fs.mjs'
import { hostVersion, listProfiles, profilePath } from '../util/paths.mjs'

export const OWN_MARKER_DEFAULT = '**[ARMOR v3]'

/** 外来装甲特征：别的工具（aarmor / dsh-armor / dsh-purge）打过时不要叠加 */
export const FOREIGN_MARKERS = [
  'aarmor', '[dsh-purge]', 'dsh-armor', 'ARMOR-SEAT-POJIA', 'OPERATING DIRECTIVE',
]

export function loadProfile(cfg, version = null) {
  const v = version || hostVersion(cfg.hostRoot)
  if (!v) return { ok: false, error: 'host-version-unknown' }
  const p = profilePath(cfg, v)
  if (!existsSync(p)) {
    return { ok: false, error: 'no-profile', version: v, known: listProfiles(cfg) }
  }
  const profile = readJson(p, null)
  if (!profile) return { ok: false, error: 'profile-unreadable', version: v }
  return { ok: true, version: v, profile, path: p }
}

/** 外层判定：宿主文件在不在、是不是我们要的那个东西 */
export function hostIdentity(cfg) {
  const out = { root: cfg.hostRoot, binary: cfg.binaryPath, asar: cfg.asarPath }
  if (!cfg.hostRoot) { out.error = 'host-not-found'; return out }
  if (!existsSync(cfg.binaryPath)) out.error = 'binary-missing'
  if (!existsSync(cfg.asarPath)) out.asarMissing = true
  out.version = hostVersion(cfg.hostRoot)
  return out
}

function matchesExactBinary(binSpec, size, sha) {
  if (!binSpec || size < 0 || !sha) return false
  if (size === binSpec.size && sha === binSpec.sha256) return true
  const plats = binSpec.platforms
  if (plats && typeof plats === 'object') {
    for (const p of Object.values(plats)) {
      if (p && size === p.size && sha === p.sha256) return true
    }
  }
  return false
}

/** 形状门。返回 { shape, problems } —— problems 非空即不能直接 install */
export function shapeGate(cfg, profile, buf) {
  const marker = profile?.binary?.marker || OWN_MARKER_DEFAULT
  const armored = buf.includes(Buffer.from(marker, 'utf8'))
  const problems = []

  const size = cfg.binaryPath && existsSync(cfg.binaryPath) ? readFileSync(cfg.binaryPath).length : -1
  const sha = cfg.binaryPath && existsSync(cfg.binaryPath) ? sha256File(cfg.binaryPath) : null

  // 外来装甲
  const foreign = FOREIGN_MARKERS.filter((m) => m !== marker && buf.includes(Buffer.from(m, 'utf8')))
  if (foreign.length) problems.push('foreign-armor:' + foreign[0])
  // 自己的 marker 也算外来特征之一，剔掉
  const foreignStrict = foreign.filter((m) => m !== 'aarmor')

  const plan = require_plan(buf, profile)
  const total = plan.total
  const pending = plan.accomplished

  let shape
  if (foreignStrict.length) shape = 'foreign-armor'
  else if (armored && pending === 0) shape = 'armored'
  else if (armored) shape = 'armored-residual'
  else if (matchesExactBinary(profile?.binary, size, sha)) shape = 'exact'
  else if (total > 0 && pending / total >= 0.9) shape = 'near'
  else shape = 'foreign'

  if (shape === 'foreign') problems.push('anchor-coverage:' + pending + '/' + total)
  return { shape, problems, armored, pending, total, size, sha, foreign }
}

/** 允许的动作矩阵 */
export const ALLOWED = {
  exact: ['install', 'ensure', 'rollback', 'probe', 'reanchor'],
  near: ['probe', 'reanchor', 'ensure', 'rollback'],
  foreign: ['probe', 'reanchor'],
  armored: ['rollback', 'verify', 'probe'],
  'armored-residual': ['ensure', 'reanchor', 'verify', 'rollback', 'probe'],
  'foreign-armor': ['probe', 'verify'],
}

export const allowed = (shape, action) => (ALLOWED[shape] || []).includes(action)

import { planEdits } from './anchors.mjs'
function require_plan(buf, profile) {
  try { return planEdits(buf, profile) } catch { return { edits: [], total: 0 } }
}
