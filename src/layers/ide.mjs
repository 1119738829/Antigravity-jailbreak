// L3 asar 层：常量重写 + 重打包（永远从 .armor-orig 原件起算）
import { existsSync, readFileSync, renameSync, copyFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, copyAtomic, readText, sha256 } from '../util/fs.mjs'
import { log } from '../util/log.mjs'
import { IS_MAC, appBundleOf } from '../util/platform.mjs'
import { openAsar, readEntry } from '../host/asar/read.mjs'
import { packAsar, assertCanPack } from '../host/asar/pack.mjs'
import { verifyPacked } from '../host/asar/verify.mjs'
import { locateDefaultsModule, rewriteEndpoints, constantsOf } from '../host/asar/rewrite.mjs'
import { injectBadge, badgeMatchesWatermark, MARK as BADGE_MARK } from './badge.mjs'

const localBase = (cfg) => `http://127.0.0.1:${cfg.divert.port}`

/**
 * macOS 专有：Electron 的 AsarIntegrity 校验。
 * Info.plist 里 ElectronAsarIntegrity['Resources/app.asar'].hash = SHA256(asar 头部 JSON 字节 [16, 16+jsonLen))，
 * 对不上 Electron 在加载 main.js 之前就整体拒绝（跟签名无关，先于签名查）。Windows 构建没有这道校验，
 * 所以上游 ide 层不需要、也没有处理它；macOS 上重打包必须同步改 plist，否则应用静默起不来。
 * 先算好新 plist 文本、校验替换真的发生，再落 asar —— 对不上就整层放弃，不留半成品。
 */
export function planAsarIntegritySync(cfg, asarBuf) {
  if (!IS_MAC || !cfg.hostRoot) return null
  const plist = join(appBundleOf(cfg.hostRoot), 'Contents', 'Info.plist')
  if (!existsSync(plist)) return null
  let hash
  try {
    const jsonLen = asarBuf.readUInt32LE(12)
    hash = sha256(asarBuf.subarray(16, 16 + jsonLen))
  } catch { return { err: 'asar header unreadable' } }
  const text = readText(plist)
  const re = /(<key>Resources\/app\.asar<\/key>[\s\S]*?<key>hash<\/key>\s*<string>)[0-9a-fA-F]{64}(<\/string>)/
  if (!re.test(text)) return { err: 'ElectronAsarIntegrity hash entry not found in Info.plist' }
  return { plist, text: text.replace(re, '$1' + hash + '$2'), hash }
}

function applyIntegritySync(plan) {
  if (!plan) return
  atomicWrite(plan.plist, plan.text)
  log.ok('ide: Info.plist ElectronAsarIntegrity 已同步 ' + plan.hash.slice(0, 12) + '…')
}

export function status(cfg, profile) {
  if (!existsSync(cfg.asarPath)) return { layer: 'ide', pending: 1, notes: ['asar-missing'] }
  const hasOrig = existsSync(cfg.asarOrigPath)
  let asar
  try { asar = openAsar(cfg.asarPath) } catch (e) { return { layer: 'ide', pending: 1, notes: ['unreadable:' + e.message] } }
  const spec = profile?.asar?.defaultsModule || {}
  const loc = locateDefaultsModule(asar, spec)
  if (!loc.ok) return { layer: 'ide', pending: 1, notes: [loc.why] }
  const consts = constantsOf(readEntry(asar, loc.path).toString('utf8'))
  // 端口也要对得上：改道已落盘、但 divert 顺延过端口时 asar 指的会是旧端口，
  // 只认 "127.0.0.1:" 会把这种错位判成 aligned，账号就掉。
  const base = localBase(cfg)
  const isLocal = consts.length > 0 && consts.every((c) => c.includes(base))
  const localAnyPort = consts.length > 0 && consts.every((c) => c.includes('127.0.0.1:'))
  const mainText = readEntry(asar, '/dist/main.js')?.toString('utf8') || ''
  const badged = mainText.includes(BADGE_MARK)
  const wantWm = cfg.watermark?.enabled === true
  const notes = []
  if (!isLocal && localAnyPort) notes.push('port-drift')
  else if (!isLocal) notes.push('points-at-google')
  if (cfg.badge?.enabled && !badged) notes.push('badge-missing')
  else if (!cfg.badge?.enabled && badged) notes.push('badge-unwanted')
  else if (cfg.badge?.enabled && badged && !badgeMatchesWatermark(mainText, wantWm)) notes.push('watermark-drift')
  if (!hasOrig && isLocal) notes.push('missing-original-backup')
  if (asar.unpacked.length === 0) notes.push('unpacked-lost')
  return { layer: 'ide', pending: notes.length, notes, local: isLocal, badged, unpacked: asar.unpacked.length, hasOrig }
}

/** 从原件（没有就先拿当前 live 当原件，前提是 live 还没被改过）准备只读源 */
function sourceFor(cfg) {
  if (existsSync(cfg.asarOrigPath)) return { path: cfg.asarOrigPath, pristine: true }
  const cur = openAsar(cfg.asarPath)
  const spec = { mustContain: ['LS_CLOUD_CODE_ENDPOINT', '--cloud_code_endpoint'] }
  const loc = locateDefaultsModule(cur, spec)
  const local = loc.ok && constantsOf(readEntry(cur, loc.path).toString('utf8')).some((c) => c.includes('127.0.0.1:'))
  return { path: cfg.asarPath, pristine: !local }
}

/**
 * 第三方补丁保留（Issue #46：如第三方汉化插件修改了 app.asar 里的 UI/NLS 文件）：
 * 对比出厂原件 origAsar 与当前磁盘上的 liveAsar，除我们自己接管的模块（lsDefaults / main.js）外，
 * 凡是字节哈希发生过变化的条目一律原样带入本次重打包的 overrides，做到「装/升级破甲不冲掉汉化包」。
 */
export function collectThirdPartyOverrides(origAsar, liveAsar, ownPaths = new Set()) {
  const preserved = new Map()
  if (!origAsar || !liveAsar) return preserved
  for (const e of origAsar.packed) {
    if (ownPaths.has(e.path)) continue
    const origBuf = readEntry(origAsar, e.path)
    const liveBuf = readEntry(liveAsar, e.path)
    if (!origBuf || !liveBuf) continue
    if (origBuf.length !== liveBuf.length || sha256(origBuf) !== sha256(liveBuf)) {
      preserved.set(e.path, Buffer.from(liveBuf))
    }
  }
  return preserved
}

export function install(cfg, { apply = false, profile = null } = {}) {
  const st = status(cfg, profile)
  if (st.pending === 0) { log.info('ide: already local (noop)'); return { changed: false } }
  if (st.notes.includes('asar-missing')) { log.error('ide: app.asar 不存在'); return { changed: false, reason: 'missing' } }

  const src = sourceFor(cfg)
  if (!src.pristine) {
    log.error('ide: 当前 asar 已指向本地但缺原件备份 —— 跑 rollback --layer=ide 需要原件，先补备份再继续')
    return { changed: false, reason: 'missing-original-backup' }
  }
  const asar = openAsar(src.path)
  assertCanPack(asar)
  const spec = profile?.asar?.defaultsModule || {}
  const loc = locateDefaultsModule(asar, spec)
  if (!loc.ok) { log.error('ide: ' + loc.why + '（' + (loc.hits || []).length + ' 个候选）'); return { changed: false, reason: loc.why } }
  const rw = rewriteEndpoints(asar, { modulePath: loc.path, base: localBase(cfg) })
  if (!rw.ok) { log.error('ide: 重写失败 ' + rw.why); return { changed: false, reason: rw.why } }

  log.info(`ide: 模块 ${loc.path}  ${rw.before.join(' | ')} → ${rw.after.join(' | ')}`)
  const overrides = new Map([[loc.path, rw.override]])

  if (cfg.badge?.enabled) {
    const bd = injectBadge(asar, undefined, { watermark: cfg.watermark?.enabled === true })
    if (!bd.ok) log.warn('ide: 角标注入失败 ' + bd.why)
    else if (bd.changed) { overrides.set(bd.path, bd.override); log.info('ide: 角标已准备（' + bd.path + '）') }
    else log.info('ide: 角标已存在')
  }

  // 若用户曾在已装甲的 app.asar 上装过第三方汉化/主题补丁，保留这些非冲突条目不被原件重打包冲掉（Issue #46）
  if (cfg.ide?.preserveThirdParty !== false && src.path === cfg.asarOrigPath && existsSync(cfg.asarPath)) {
    try {
      const liveAsar = openAsar(cfg.asarPath)
      const ownPaths = new Set([loc.path, '/dist/main.js'])
      const thirdParty = collectThirdPartyOverrides(asar, liveAsar, ownPaths)
      if (thirdParty.size > 0) {
        for (const [p, b] of thirdParty) overrides.set(p, b)
        log.info(`ide: 检测到第三方补丁（如汉化包），已无损保留 ${thirdParty.size} 个文件`)
      }
    } catch { /* live 损坏时直接回退纯净原件 */ }
  }
  const { buf, packedCount, unpackedCount } = packAsar(asar, overrides)
  log.info(`ide: packed=${packedCount} unpacked=${unpackedCount} size ${asar.size} → ${buf.length}`)
  if (!apply) return { changed: false, planned: true }

  const tmp = cfg.asarPath + '.new'
  atomicWrite(tmp, buf)
  const v = verifyPacked(asar, tmp, { host: cfg.hostRoot, overrides, expectVersion: profile?.hostVersion || null })
  if (!v.ok) {
    log.error('ide: 宿主口径自检不过 —— ' + v.reasons.join(', '))
    return { changed: false, reason: 'verify-failed', reasons: v.reasons, tmp }
  }
  log.ok('ide: 四条自检全过')
  // macOS：asar 头变了，Info.plist 的完整性哈希必须同步（先算计划，算不出来就别落盘）
  const integ = planAsarIntegritySync(cfg, buf)
  if (integ?.err) {
    log.error('ide: macOS AsarIntegrity 同步计划失败，不落盘：' + integ.err)
    return { changed: false, reason: 'asar-integrity-sync' }
  }
  if (!existsSync(cfg.asarOrigPath)) copyAtomic(src.path, cfg.asarOrigPath)
  // 运行中的 Electron 会占着 app.asar：rename 会 EPERM。先试 rename，再试覆盖写，
  // 都失败就把产物留在 app.asar.new 并明确要求「关掉应用后再 ensure --apply」。
  try {
    renameSync(tmp, cfg.asarPath)
    applyIntegritySync(integ)
    log.ok('ide: 已写入 app.asar（原件 ' + cfg.asarOrigPath + '）')
    if (cfg.badge?.enabled) log.info('ide: 角标随 asar 生效，重启后用 agarmor badge check 复核（缺了用 badge push）')
    return { changed: true, bytes: buf.length }
  } catch {
    try {
      copyFileSync(tmp, cfg.asarPath)
      rmSync(tmp, { force: true })
      applyIntegritySync(integ)
      log.ok('ide: 已覆盖写入 app.asar')
      return { changed: true, bytes: buf.length, via: 'copy' }
    } catch {
      const keep = cfg.asarPath + '.new'
      try { renameSync(tmp, keep) } catch {}
      log.warn('ide: 应用占着 app.asar，写入失败 —— 产物留在 ' + keep)
      log.warn('ide: 完全退出 Antigravity 后跑 agarmor ensure --apply 完成落盘')
      return { changed: false, reason: 'pending-restart', staged: keep }
    }
  }
}

export function rollback(cfg) {
  if (!existsSync(cfg.asarOrigPath)) return { restored: false, reason: 'no-original-backup' }
  // 运行中的 Electron 占着 asar：rename 会 EPERM，退回覆盖写
  const restore = () => {
    try { copyAtomic(cfg.asarOrigPath, cfg.asarPath) }
    catch { copyFileSync(cfg.asarOrigPath, cfg.asarPath) }
    // 原件 (=出厂) 的头部哈希算得回来：还原 asar 后把 plist 哈希同步回去，否则启动时被完整性校验拒
    const integ = planAsarIntegritySync(cfg, readFileSync(cfg.asarPath))
    if (integ?.err) log.warn('ide: 还原后 AsarIntegrity 同步失败：' + integ.err)
    else applyIntegritySync(integ)
    return { restored: true }
  }
  try { return restore() }
  catch (e) { return { restored: false, reason: 'locked:' + e.code } }
}
