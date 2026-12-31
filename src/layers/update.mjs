// 更新器冻结：把 app-update.yml 指到 127.0.0.1:1，让自动更新装不上，装甲就不会被版本升级冲掉
//
// 三条来自参考包的血泪教训，全部保留：
//  1) PRISTINE 只建一次 —— 二次冻结时 yml 已是冻结态，再备份就把冻结态当出厂，解冻永远解不开
//  2) 写前先去只读（上次冻结自己加的锁）
//  3) 写完回读校验，假冻结立刻报
import { cpSync, existsSync, rmSync, unlinkSync, chmodSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { atomicWrite, copyAtomic, readText, sha256 } from '../util/fs.mjs'
import { globalBackupDir } from '../state/backups.mjs'
import { log } from '../util/log.mjs'
import { IS_MAC, IS_WIN, IS_LINUX, HOME } from '../util/platform.mjs'

export const FROZEN_URL = 'http://127.0.0.1:1/manifest/'
const FROZEN_RE = /^url:\s*http:\/\/127\.0\.0\.1/m
const UPDATE_DOMAIN = 'antigravity-hub-auto-updater-974169037036.us-central1.run.app'
export const OFFICIAL_UPDATE_URL = `https://${UPDATE_DOMAIN}/manifest/`
const HOSTS_MARK = '# AG-ARMOR freeze'

/** 识别已被旧版冻结但带有官方 antigravity-updater 指纹的 yml，精确重建出厂原文（修复 Issue #93） */
export function reconstructOfficialPristine(text) {
  const s = String(text || '')
  if (!FROZEN_RE.test(s)) return null
  if (!/^updaterCacheDirName:\s*antigravity-updater\s*$/m.test(s)) return null
  const restored = s.replace(/^url:.*$/m, 'url: ' + OFFICIAL_UPDATE_URL)
  return FROZEN_RE.test(restored) ? null : restored
}

/** app-update.yml：Windows 在 resources/ 下，macOS 在 Resources/ 下；两种大小写都探 */
export const ymlPath = (cfg) => {
  const cands = IS_MAC
    ? [join(cfg.hostRoot || '', 'Resources', 'app-update.yml'), join(cfg.hostRoot || '', 'resources', 'app-update.yml')]
    : [join(cfg.hostRoot || '', 'resources', 'app-update.yml')]
  return cands.find((p) => existsSync(p)) || cands[0]
}
const pristinePath = (cfg) => join(cfg.stateDir, 'update-freeze-PRISTINE', 'app-update.yml.orig')
/** 用户级全局快照：跨版本解压新目录安装/卸载时仍能找回该宿主的出厂 app-update.yml */
export const globalPristinePath = (cfg) => join(
  globalBackupDir(),
  'update-pristine',
  sha256(Buffer.from(ymlPath(cfg).toLowerCase())).slice(0, 16) + '.yml.orig',
)
const siblingPristinePath = (cfg) => ymlPath(cfg) + '.armor-orig'

function findPristine(cfg) {
  for (const p of [pristinePath(cfg), globalPristinePath(cfg), siblingPristinePath(cfg)]) {
    if (!existsSync(p)) continue
    try {
      if (!FROZEN_RE.test(readText(p))) return p
    } catch {}
  }
  return null
}
const pendingDir = (cfg) => IS_MAC
  ? join(HOME, 'Library', 'Caches', 'com.google.antigravity.ShipIt', 'pending')
  : IS_LINUX
    ? join(process.env.XDG_CACHE_HOME || join(HOME, '.cache'), 'antigravity-updater', 'pending')
    : join(process.env.LOCALAPPDATA || '', 'antigravity-updater', 'pending')
const hostsPath = () => (!IS_WIN) ? '/etc/hosts' : join(process.env.WINDIR || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts')

export function status(cfg) {
  const p = ymlPath(cfg)
  if (!existsSync(p)) return { layer: 'update', pending: 0, frozen: null, notes: ['yml-missing'] }
  const t = readText(p)
  const frozen = FROZEN_RE.test(t)
  const hasPristine = Boolean(findPristine(cfg))
  const want = cfg.freeze?.enabled !== false
  const notes = []
  if (frozen) notes.push('frozen')
  if (!frozen && want) notes.push('should-freeze')
  if (frozen && !hasPristine) notes.push('missing-pristine')
  return { layer: 'update', pending: FROZEN_RE.test(t) === Boolean(want) ? (hasPristine || !want ? 0 : 1) : 1, frozen, hasPristine, notes }
}

function setReadonly(p, ro) {
  if (!IS_WIN) {
    try { chmodSync(p, ro ? 0o444 : 0o644); return true } catch { return false }
  }
  try {
    // Windows: 用一遍属性切换（node 没有 chmod 只读语义，只能靠 attrib）
    execFileSync('attrib', [ro ? '+R' : '-R', p], { stdio: 'ignore', windowsHide: true })
    return true
  } catch { return false }
}

export function freeze(cfg, { apply = false, withHosts = false, withAcl = false } = {}) {
  const p = ymlPath(cfg)
  if (!existsSync(p)) { log.error('update: app-update.yml 不存在'); return { ok: false, reason: 'yml-missing' } }

  if (apply) setReadonly(p, false)
  const orig = readText(p)
  const alreadyFrozen = FROZEN_RE.test(orig)

  // PRISTINE：只在「未冻结态」且还没有快照时建立，一旦建立永不覆盖；同时写入用户级全局库供跨目录升级复用
  const pr = pristinePath(cfg)
  const gpr = globalPristinePath(cfg)
  const found = findPristine(cfg)
  let missingPristine = false
  if (!found) {
    if (alreadyFrozen) {
      const rebuilt = reconstructOfficialPristine(orig)
      if (rebuilt) {
        log.info('update: 识别到官方 antigravity-updater 指纹，自动补建出厂快照 ' + pr)
        if (apply) {
          atomicWrite(pr, rebuilt)
          try { atomicWrite(gpr, rebuilt) } catch {}
        }
      } else {
        log.warn('update: yml 已是冻结态，无法判定出厂原文，跳过 PRISTINE 建立')
        missingPristine = true
      }
    } else {
      log.info('update: 建立出厂快照 ' + pr)
      if (apply) {
        copyAtomic(p, pr)
        try { copyAtomic(p, gpr) } catch {}
      }
    }
  } else {
    if (apply && !existsSync(pr)) { try { copyAtomic(found, pr) } catch {} }
    if (apply && !existsSync(gpr)) { try { copyAtomic(found, gpr) } catch {} }
    log.info('update: 出厂快照已存在（解冻权威源不变）')
  }

  const next = orig.replace(/^url:.*$/m, 'url: ' + FROZEN_URL)
  const finalText = next === orig && !/^url:/m.test(orig) ? orig.trimEnd() + '\nurl: ' + FROZEN_URL + '\n' : next
  log.info('update: 冻结目标 url=' + FROZEN_URL)
  if (!apply) return missingPristine ? { ok: false, reason: 'missing-pristine', planned: true } : { ok: true, planned: true }

  atomicWrite(p, finalText)
  const back = readText(p)
  if (!FROZEN_RE.test(back)) { log.error('update: 回读校验失败（可能被占用/还原）'); return { ok: false, reason: 'readback-failed' } }
  log.ok('update: 回读校验通过')
  setReadonly(p, true)

  // pending 安装包挪走，防下次静默安装
  const pend = pendingDir(cfg)
  if (existsSync(pend)) {
    const dst = join(cfg.stateDir, 'update-freeze-pending', String(Date.now()))
    try { copyAtomicDir(pend, dst); rmSync(pend, { recursive: true, force: true }); log.ok('update: pending 已挪走 -> ' + dst) } catch (e) { log.warn('update: pending 挪走失败 ' + e.message) }
  }

  if (withHosts) blockUpdateHost({ apply })
  if (withAcl) denyWrite(p, { apply })
  return missingPristine ? { ok: false, frozen: true, reason: 'missing-pristine' } : { ok: true, frozen: true }
}

/** 可选加固：hosts 里把更新域指到 127.0.0.1（需要管理员，非管理员只提示） */
export function blockUpdateHost({ apply = false } = {}) {
  const hosts = hostsPath()
  if (!existsSync(hosts)) { log.warn('update: hosts 不存在，跳过'); return { ok: false, reason: 'no-hosts' } }
  const cur = readText(hosts)
  if (cur.includes(UPDATE_DOMAIN)) { log.info('update: hosts 已有拦截（幂等）'); return { ok: true, already: true } }
  if (!apply) { log.info('update: 待写 hosts -> 127.0.0.1 ' + UPDATE_DOMAIN); return { ok: true, planned: true } }
  try {
    atomicWrite(hosts, cur.trimEnd() + '\n127.0.0.1 ' + UPDATE_DOMAIN + ' ' + HOSTS_MARK + '\n')
    log.ok('update: hosts 已拦截更新域')
    return { ok: true, changed: true }
  } catch (e) {
    log.warn('update: hosts 写入失败（多半非管理员）' + e.message)
    return { ok: false, reason: 'hosts-denied' }
  }
}

/** 解冻时把我们加的那行 hosts 摘掉（只摘带标记的行） */
export function unblockUpdateHost({ apply = false } = {}) {
  const hosts = hostsPath()
  if (!existsSync(hosts)) return { ok: false, reason: 'no-hosts' }
  const cur = readText(hosts)
  if (!cur.includes(HOSTS_MARK)) return { ok: true, already: true }
  if (!apply) { log.info('update: 待摘 hosts 拦截行'); return { ok: true, planned: true } }
  try {
    const next = cur.split(/\r?\n/).filter((l) => !l.includes(HOSTS_MARK)).join('\n').trimEnd() + '\n'
    atomicWrite(hosts, next)
    log.ok('update: hosts 拦截行已摘')
    return { ok: true, changed: true }
  } catch (e) { log.warn('update: hosts 摘除失败 ' + e.message); return { ok: false, reason: 'hosts-denied' } }
}

/** 可选加固：ACL 拒写（需要管理员），解冻时摘掉
 *
 * 只拒「写数据 / 追加」两项，**不能拒整个 (W)**：W 里含 Synchronize，
 * 被拒之后 Node 用 readFileSync 打开会直接 EPERM（PowerShell 反而能读，很容易以为没事）。 */
function denyWrite(file, { apply = false } = {}) {
  if (!IS_WIN) return // icacls 是 Windows ACL 语义，macOS 不做这层加固
  const user = process.env.USERNAME || ''
  if (!apply) { log.info('update: 待加 ACL 拒写 ' + file); return }
  try {
    execFileSync('icacls', [file, '/deny', user + ':(WD)'], { stdio: 'ignore', windowsHide: true })
    execFileSync('icacls', [file, '/deny', user + ':(AD)'], { stdio: 'ignore', windowsHide: true })
    log.ok('update: 已加 ACL 拒写（' + user + '，仅写/追加）')
  } catch (e) { log.warn('update: ACL 拒写失败（多半非管理员）' + e.message) }
}

function allowWrite(file) {
  if (!IS_WIN) return
  const user = process.env.USERNAME || ''
  try { execFileSync('icacls', [file, '/remove:d', user], { stdio: 'ignore', windowsHide: true }); log.ok('update: 已摘 ACL 拒写') } catch { /* 本来就没有 */ }
}

export function unfreeze(cfg, { apply = false } = {}) {
  const p = ymlPath(cfg)
  const pr = findPristine(cfg)
  if (!pr) {
    const curText = existsSync(p) ? readText(p) : ''
    const rebuilt = curText ? reconstructOfficialPristine(curText) : null
    if (rebuilt) {
      log.info('update: 解冻 -> 按官方 antigravity-updater 指纹恢复出厂更新源')
      if (!apply) return { ok: true, planned: true }
      setReadonly(p, false)
      allowWrite(p)
      unblockUpdateHost({ apply })
      atomicWrite(p, rebuilt)
      try { atomicWrite(pristinePath(cfg), rebuilt); atomicWrite(globalPristinePath(cfg), rebuilt) } catch {}
      log.ok('update: 已解冻')
      return { ok: true, frozen: false, reconstructed: true }
    }
    // 即使缺少出厂快照，也必须清掉只读/ACL/hosts 锁，避免卸载后残留不可写锁
    if (apply && existsSync(p)) {
      setReadonly(p, false)
      allowWrite(p)
      unblockUpdateHost({ apply })
    }
    return { ok: false, reason: 'no-pristine' }
  }
  log.info('update: 解冻 -> 还原出厂原文')
  if (!apply) return { ok: true, planned: true }
  setReadonly(p, false)
  allowWrite(p)
  unblockUpdateHost({ apply })
  copyAtomic(pr, p)
  const back = readText(p)
  if (FROZEN_RE.test(back)) { log.error('update: 还原后仍是冻结态（pristine 可能记错了）'); return { ok: false, reason: 'still-frozen' } }
  log.ok('update: 已解冻')
  return { ok: true, frozen: false }
}

function copyAtomicDir(src, dst) {
  cpSync(src, dst, { recursive: true })
}

export function clearPristine(cfg) {
  try { unlinkSync(pristinePath(cfg)) } catch {}
  try { unlinkSync(globalPristinePath(cfg)) } catch {}
}
