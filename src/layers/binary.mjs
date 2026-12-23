// L5 二进制层：等长补丁（marker 幂等、内容寻址原件、verify 不过自动还原）
import { existsSync, readFileSync, renameSync, copyFileSync, rmSync, chmodSync, openSync, readSync, closeSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { atomicWrite, sha256, writeJson } from '../util/fs.mjs'
import { log } from '../util/log.mjs'
import { applyEdits, diffRanges, changesWithin, resolveOverlaps } from '../util/bytes.mjs'
import { planEdits } from '../host/anchors.mjs'
import { guidelineEdits, renameEdits, scanGuidelines, rollbackTable } from './guidelines.mjs'
import { verifyBinary } from '../host/verify.mjs'
import { shapeGate, OWN_MARKER_DEFAULT } from '../host/profile.mjs'
import { saveOriginal, restoreOriginal, refreshStaleOriginal, getOriginal, originalKeyFor } from '../state/backups.mjs'
import { clearStamp, writeStamp } from '../state/stamp.mjs'
import { IS_MAC, IS_WIN, adhocSignFile } from '../util/platform.mjs'
export const BINARY_LAYER = true

export function status(cfg, profile) {
  if (!existsSync(cfg.binaryPath)) return { layer: 'binary', pending: 1, notes: ['binary-missing'] }
  const buf = readFileSync(cfg.binaryPath)
  const g = shapeGate(cfg, profile, buf)
  const v = verifyBinary(cfg, profile)
  const notes = [...g.problems]
  if (g.shape === 'foreign') notes.push('need-reanchor')
  if (g.shape === 'foreign-armor') notes.push('foreign-armor')
  if (g.shape === 'armored-residual' && !v.clean) notes.push('residual:' + g.pending)
  // 未装甲也是待办：verify 的 reasons 就是缺口（marker 缺失 / 锚点仍在）
  if (!v.clean && !['foreign', 'foreign-armor'].includes(g.shape)) notes.push(...v.reasons.slice(0, 3))
  // 已装甲但原件库里没有原件 → 卸载会还原不了，必须报出来
  if (g.armored && !originalKeyFor(cfg, cfg.binaryPath)) notes.push('no-original')
  return { layer: 'binary', pending: notes.length, notes, shape: g.shape, covered: g.pending, total: g.total }
}

/** 活体自检：补丁文件先跑 `--stamp`，rc≠0 说明打废了 */
export function stampCheck(exePath, { timeoutMs = 15000 } = {}) {
  let target = exePath
  let cleanupPath = null
  if (!IS_WIN) {
    // atomicWrite 写出的副本在 macOS/Linux 上都没有执行位，先补上（这个 tmp 之后会被 rename 进宿主，保持 755）。
    try { chmodSync(exePath, 0o755) } catch {}
  }
  if (IS_MAC) {
    // arm64 上签名失效的 Mach-O 会被内核直接杀，所以自检必须跑一份签过名的副本；
    // 但直接签 tmp 会让文件变长（签名 blob 尺寸不同）、破坏全仓的等长不变式，verify 当场就回滚。
    // 正确做法：签一个一次性副本来跑 --stamp，tmp 本身保持未签名等长，随后 bundle 级 codesign --deep 统一签。
    if (isMachO(exePath)) {
      cleanupPath = exePath + '.stamptest'
      try {
        copyFileSync(exePath, cleanupPath)
        chmodSync(cleanupPath, 0o755)
        adhocSignFile(cleanupPath)
        target = cleanupPath
      } catch { cleanupPath = null; target = exePath }
    }
  }
  try {
    const out = execFileSync(target, ['--stamp'], { timeout: timeoutMs, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    return { ok: true, out: String(out).trim().split('\n')[0] || 'ok' }
  } catch (e) {
    return { ok: false, err: (e.stderr || e.message || '').toString().slice(0, 200) }
  } finally {
    if (cleanupPath) { try { rmSync(cleanupPath, { force: true }) } catch {} }
  }
}

function isMachO(p) {
  let fd
  try {
    fd = openSync(p, 'r')
    const b = Buffer.alloc(4)
    readSync(fd, b, 0, 4, 0)
    const magics = ['feedfacf', 'cffaedfe', 'cafebabe', 'bebafeca']
    return magics.includes(b.toString('hex'))
  } catch { return false } finally { if (fd !== undefined) { try { closeSync(fd) } catch {} } }
}

function swapInto(cfg, tmp, { force = false } = {}) {
  // 运行中的 exe 会锁文件：先重试重命名（参考包的做法），再覆盖写，最后留 .new 等重启。
  // 2026-12-10：重试从 8×400ms 拉到 20×700ms（约 14 秒）。Electron 子进程树经常比主进程
  // 晚好几秒才释放 exe 句柄，原来的 3.2 秒窗口在慢机器上不够，结果撞 locked 留下
  // "未装甲的 language_server.exe"。--force 时再兜底杀残留进程后重试。
  // macOS 上文件被占用时 rename 也可能 EPERM，同样靠这套重试兜住。
  for (let i = 0; i < 20; i++) {
    try { renameSync(tmp, cfg.binaryPath); return 'renamed' } catch { sleepSync(700) }
    if (force && i === 6) killHostTree()
  }
  for (let i = 0; i < 8; i++) {
    try { copyFileSync(tmp, cfg.binaryPath); rmSync(tmp, { force: true }); return 'copied' } catch { sleepSync(700) }
  }
  return 'locked'
}

/** --force 兜底：连子进程树一起杀掉残留的宿主进程（按平台分派） */
function killHostTree() {
  if (!IS_WIN) {
    for (const n of ['Antigravity', 'language_server']) {
      try { execFileSync('pkill', ['-9', '-f', n], { stdio: 'ignore', timeout: 15000 }) } catch { /* 没这个进程（pkill 无匹配时返回 1） */ }
    }
    return
  }
  for (const n of ['Antigravity.exe', 'language_server.exe']) {
    try { execFileSync('taskkill', ['/F', '/T', '/IM', n], { stdio: 'ignore', timeout: 15000, windowsHide: true }) } catch { /* 没这个进程 */ }
  }
}

function sleepSync(ms) {
  try { execFileSync(process.execPath, ['-e', `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,${ms})`], { stdio: 'ignore', windowsHide: true }) } catch { /* 尽力 */ }
}

export function install(cfg, { apply = false, profile, force = false } = {}) {
  const marker = profile?.binary?.marker || OWN_MARKER_DEFAULT
  let buf = readFileSync(cfg.binaryPath)
  let g = shapeGate(cfg, profile, buf)

  if (g.shape === 'foreign' && !force) { log.error('binary: 形状 foreign，先 reanchor'); return { changed: false, reason: 'need-reanchor' } }
  if (g.shape === 'foreign-armor' && !force) { log.error('binary: 检测到外来装甲，需要 --force-foreign'); return { changed: false, reason: 'foreign-armor' } }
  if (g.shape === 'armored' && verifyBinary(cfg, profile).clean) {
    // 已装甲且完好 → 无事可做。但要确认**原件库里有这台机器这个 exe 的原件**，
    // 否则将来从一个新解压的目录卸载会报 no-original、exe 留在装甲态（v3.1.1 实测踩到）。
    const hasOrig = Boolean(originalKeyFor(cfg, cfg.binaryPath))
    if (!hasOrig) {
      log.warn('binary: 已装甲但原件库里没有对应原件 —— 卸载将无法还原 exe')
      log.warn('        处置：先用 卸载.cmd 回官方，再重装；或把官方 language_server.exe 放回 resources\\bin')
      return { changed: false, reason: 'no-original', warning: true }
    }
    log.info('binary: already armored & clean (noop)')
    return { changed: false }
  }

  // 半打状态：先还原原件再重打（否则二次填充空格）
  let origKey = originalKeyFor(cfg, cfg.binaryPath)
  if (g.armored && !verifyBinary(cfg, profile).clean) {
    log.warn('binary: 已装甲但有残留，先还原原件再重打')
    const orig = origKey ? getOriginal(cfg, origKey) : null
    if (!orig) { log.error('binary: 找不到原件，先 rollback --layer=binary'); return { changed: false, reason: 'no-original' } }
    if (apply) { atomicWrite(cfg.binaryPath, orig.buf); buf = orig.buf; g = shapeGate(cfg, profile, buf) }
    else buf = orig.buf
  }

  const plan = planEdits(buf, profile)
  const r = plan.report

  // 官方限制条文：整句填白 + 停用官方 system prompt 模板。
  // 与锚点编辑合并后统一解重叠，一次落盘（避免二次填充已经把空格填过的地方）。
  const gd = guidelineEdits(buf)
  const rn = renameEdits(buf)
  const merged = resolveOverlaps([...plan.edits, ...gd.edits, ...rn.edits])
  plan.edits = merged.edits
  plan.report.overlapsDropped += merged.dropped
  plan.report.overlapsClipped += merged.clipped
  log.info(`binary: 条文 句=${gd.edits.length}(跳 ${gd.report.misses.length}) 改名=${rn.edits.length}(跳 ${rn.report.misses.length})`)
  log.info(`binary: shape=${g.shape} block=${r.block.ok ? 'fit ' + r.block.span + 'B' : r.block.why}`)
  log.info(`binary: 句级 ${r.sentences}(跳 ${r.sentenceSkipped})  固定串 ${r.fixed}(跳 ${r.fixedSkipped})  行级 ${r.line}(跳 ${r.lineSkipped})`)
  log.info(`binary: 重叠 dropped=${r.overlapsDropped} clipped=${r.overlapsClipped}  编辑合计 ${plan.edits.length}`)
  if (r.misses.length) { log.warn('binary: 漏 ' + r.misses.length + ' 条：' + r.misses.slice(0, 5).join(' / ')); }
  if (!plan.edits.length) { log.error('binary: 没有可打的编辑'); return { changed: false, reason: 'no-edits' } }
  if (!apply) return { changed: false, planned: true, edits: plan.edits.length }

  const { out, applied, unfit } = applyEdits(buf, plan.edits)
  if (unfit) log.warn('binary: 裁齐后放不下 ' + unfit + ' 条')

  // 回滚表：逐条记下被填白的区间，还原时按表回填原文
  const gdRollback = rollbackTable(buf, plan.edits.filter((e) => e.label))
  try {
    writeJson(join(cfg.stateDir, 'guidelines-rollback.json'), {
      at: new Date().toISOString(), source: cfg.binaryPath, edits: gdRollback,
    })
  } catch (e) { log.warn('binary: 回滚表写入失败 ' + e.message) }

  const gdScan = scanGuidelines(out)
  if (!gdScan.clean) log.warn('binary: 条文残留 ' + JSON.stringify(gdScan.sentencesLeft) + ' 模板=' + gdScan.templatesLeft)
  const d = diffRanges(buf, out)
  if (!d.sameLength) { log.error('binary: 长度变了（等长不变式破了）'); return { changed: false, reason: 'length-changed' } }
  const outside = changesWithin(d, plan.edits)
  if (outside.length) { log.warn('binary: 改了计划外区间 ' + outside.length + ' 处') }

  // 原件：未装甲时先存（内容寻址）；已装甲则保持原原件
  if (!g.armored) {
    refreshStaleOriginal(cfg, cfg.binaryPath, marker)
    origKey = saveOriginal(cfg, cfg.binaryPath, buf, { why: 'pre-binary' }).key
  }

  const tmp = cfg.binaryPath + '.new'
  atomicWrite(tmp, out)

  // 落盘前先证明这个 exe 还能跑起来（--stamp 是宿主自带的构建信息开关）
  const st = stampCheck(tmp)
  if (!st.ok) {
    log.error('binary: --stamp 自检失败，不替换。' + (st.err || ''))
    try { rmSync(tmp, { force: true }) } catch {}
    return { changed: false, reason: 'stamp-failed' }
  }
  log.ok('binary: --stamp 自检通过（' + st.out + '）')

  const how = swapInto(cfg, tmp, { force })
  if (how === 'locked') {
    log.error('binary: 写不进去（language_server 占着 exe）—— 退出 Antigravity 后跑 ensure --apply')
    return { changed: false, reason: 'locked', staged: tmp }
  }
  log.ok(`binary: 已写入（${how}），${applied} 处 / ${d.bytes} 字节`)

  const v = verifyBinary(cfg, profile, { planned: { edits: plan.edits, original: buf } })
  if (!v.clean) {
    log.error('binary: verify 不过 —— 自动还原。' + v.reasons.join(', '))
    const orig = origKey ? getOriginal(cfg, origKey) : null
    if (orig) {
      atomicWrite(cfg.binaryPath, orig.buf)
      if (!IS_WIN) { try { chmodSync(cfg.binaryPath, 0o755) } catch {} }
      log.warn('binary: 已回滚到原件')
    }
    return { changed: true, reason: 'verify-failed', reasons: v.reasons }
  }
  writeStamp(cfg, { layers: { binary: { hash: sha256(out), version: profile.hostVersion } } })
  log.ok('binary: verify clean')
  log.warn('binary: 需要重启 Antigravity 才生效')
  return { changed: true, edits: applied }
}

export function rollback(cfg, profile) {
  const marker = profile?.binary?.marker || OWN_MARKER_DEFAULT
  const hit = restoreOriginal(cfg, cfg.binaryPath, marker)
  if (!hit) return { restored: false, reason: 'no-original' }
  // restoreOriginal 走 atomicWrite：macOS/Linux 上会丢执行位，补回来（macOS bundle 重签在 CLI 层做）
  if (!IS_WIN) { try { chmodSync(cfg.binaryPath, 0o755) } catch {} }
  clearStamp(cfg)
  return { restored: true }
}

function sha256OriginalKey(cfg) {
  const buf = existsSync(cfg.binaryPath) ? readFileSync(cfg.binaryPath) : null
  return buf ? sha256(buf).slice(0, 16) : ''
}
