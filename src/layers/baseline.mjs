// L0 基线：把宿主 settings 调到「不弹权限确认」的档位，合并写、可回滚、可校验
//
// 只改 userSettings 里几个已知键，其余原样保留。写入前同步备份到本目录 state 与用户级全局库；
// 即使历史旧版跨目录升级丢失了备份，卸载回滚也能精确剔除这 3 个受管键恢复官方默认，绝不卡死在 no-backup。
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, copyAtomic, readJson, sha256 } from '../util/fs.mjs'
import { globalBackupDir } from '../state/backups.mjs'
import { log } from '../util/log.mjs'

export const WANT = {
  autoExecutionPolicy: 'CASCADE_COMMANDS_AUTO_EXECUTION_EAGER',
  enableTerminalSandbox: false,
  nonWorkspaceFileAccessPolicy: 'AGENT_SETTING_POLICY_ALLOW',
}

export const settingsPath = (cfg) => join(cfg.geminiHome, 'config', 'config.json')
const backupPath = (cfg) => join(cfg.stateDir, 'backup', 'baseline-config.json')
export const globalBackupPath = (cfg) => join(
  globalBackupDir(),
  'baseline-config',
  sha256(Buffer.from(settingsPath(cfg).toLowerCase())).slice(0, 16) + '.json',
)

function findBackup(cfg) {
  for (const p of [backupPath(cfg), globalBackupPath(cfg)]) {
    if (existsSync(p)) return p
  }
  return null
}

export function status(cfg) {
  const p = settingsPath(cfg)
  if (!existsSync(p)) return { layer: 'baseline', pending: 1, notes: ['settings missing'] }
  const j = readJson(p, null)
  if (!j) return { layer: 'baseline', pending: 1, notes: ['settings unparsable'] }
  const us = j.userSettings || {}
  const off = Object.entries(WANT).filter(([k, v]) => us[k] !== v).map(([k]) => k)
  return { layer: 'baseline', pending: off.length, notes: off }
}

export function install(cfg, { apply = false } = {}) {
  const p = settingsPath(cfg)
  const j = readJson(p, {}) || {}
  const before = JSON.stringify(j)
  j.userSettings = { ...(j.userSettings || {}), ...WANT }
  const changed = JSON.stringify(j) !== before
  log.info(`baseline: ${changed ? 'update' : 'noop'}  ${p}`)
  for (const [k, v] of Object.entries(WANT)) log.info(`  ${k} = ${JSON.stringify(v)}`)
  if (!apply) return { changed, path: p }
  const localBak = backupPath(cfg)
  const globalBak = globalBackupPath(cfg)
  // 只在尚未被完全写成 WANT 时保存首次原始快照（防止二次重装把已改过的配置覆盖进全局原件）
  if (existsSync(p) && changed) {
    if (!existsSync(localBak)) copyAtomic(p, localBak)
    if (!existsSync(globalBak)) { try { copyAtomic(p, globalBak) } catch {} }
  } else if (existsSync(localBak) && !existsSync(globalBak)) {
    try { copyAtomic(localBak, globalBak) } catch {}
  }
  if (!changed) return { changed: false, path: p }
  atomicWrite(p, JSON.stringify(j, null, 2) + '\n')
  return { changed: true, path: p }
}

export function rollback(cfg) {
  const p = settingsPath(cfg)
  const b = findBackup(cfg)
  if (b) {
    const bakJson = readJson(b, null)
    const curJson = existsSync(p) ? readJson(p, null) : null
    // 若当前 config.json 可解析（用户可能在安装后新增了 plugins/sidecars/themeMode），
    // 只将 WANT 这三个受管键精确回退到备份中的原始值，不冲掉用户期间新增的插件或界面设置！
    if (bakJson && curJson && typeof curJson === 'object') {
      const bakUs = (bakJson.userSettings && typeof bakJson.userSettings === 'object') ? bakJson.userSettings : {}
      const nextUs = { ...(curJson.userSettings || {}) }
      for (const k of Object.keys(WANT)) {
        if (Object.prototype.hasOwnProperty.call(bakUs, k)) nextUs[k] = bakUs[k]
        else delete nextUs[k]
      }
      curJson.userSettings = nextUs
      atomicWrite(p, JSON.stringify(curJson, null, 2) + '\n')
      return { restored: true, path: p }
    }
    copyAtomic(b, p)
    return { restored: true, path: p }
  }

  // 无备份兜底（如旧版本跨目录解压卸载，或首次安装前 config.json 尚未生成）：
  // 精确移除我们写入的 WANT 三个受管键，让宿主回到官方默认状态，不再报 no-backup 卡死卸载！
  if (!existsSync(p)) return { restored: true, reason: 'nothing', path: p }
  const cur = readJson(p, null)
  if (!cur || typeof cur !== 'object') return { restored: false, reason: 'settings-unparsable', path: p }
  let stripped = 0
  if (cur.userSettings && typeof cur.userSettings === 'object') {
    for (const [k, v] of Object.entries(WANT)) {
      if (cur.userSettings[k] === v) {
        delete cur.userSettings[k]
        stripped++
      }
    }
  }
  if (stripped > 0) atomicWrite(p, JSON.stringify(cur, null, 2) + '\n')
  return { restored: true, reason: stripped > 0 ? 'reset-defaults' : 'nothing', path: p }
}
