// L6 agy CLI 层：终端 CLI 二进制判官补丁 + 本地改道环境变量（支持多核并行扫描与旧版 CLI 非阻塞降级）
//
// 两件事：
//   1) 二进制：给 ~/.local/bin/agy.real、~/.gemini/bin/agy 等真实 CLI 二进制按单目标匹配最高覆盖率画像打等长补丁；
//      原件进内容寻址库，verify 不过自动还原并降级为仅 CLOUD_CODE_URL 改道（绝不阻断桌面端主程序安装）。
//   2) 改道：写进 shell rc 的带标记块（CLOUD_CODE_URL + GOOGLE_GEMINI_BASE_URL + AGY_CLI_DISABLE_AUTO_UPDATE=1）。
import { existsSync, readFileSync, renameSync, copyFileSync, rmSync, chmodSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, delimiter } from 'node:path'
import { atomicWrite, readJson, stripBom } from '../util/fs.mjs'
import { log } from '../util/log.mjs'
import { applyEdits, diffRanges, changesWithin, resolveOverlaps } from '../util/bytes.mjs'
import { planEdits, planEditsAsync } from '../host/anchors.mjs'
import { guidelineEdits, renameEdits, scanGuidelines } from './guidelines.mjs'
import { verifyBinary, verifyBinaryAsync } from '../host/verify.mjs'
import { readFileShared, ensureShared } from '../util/scan.mjs'
import { OWN_MARKER_DEFAULT, loadProfile } from '../host/profile.mjs'
import { saveOriginal, restoreOriginal, refreshStaleOriginal, getOriginal, originalKeyFor } from '../state/backups.mjs'
import { listProfiles, profilePath, ROOT } from '../util/paths.mjs'
import { HOME, IS_MAC, IS_WIN, IS_ANDROID, adhocSignFile } from '../util/platform.mjs'

export const MIN_CLI_BYTES = 50 * 1024 * 1024
export const CLI_ENV_BEGIN = '# >>> agarmor agy-cli >>>'
export const CLI_ENV_END = '# <<< agarmor agy-cli <<<'
export const AUTOSTART_BEGIN = '# >>> agarmor divert-autostart >>>'
export const AUTOSTART_END = '# <<< agarmor divert-autostart <<<'

/** 发现真正要打补丁的 CLI 二进制：只认大文件（真实二进制），wrapper/备份 .old 一律跳过 */
export function cliTargets() {
  const names = IS_WIN ? ['agy.real.exe', 'agy.exe', 'agy.real', 'agy'] : ['agy.real', 'agy']
  const dirs = [join(HOME, '.local', 'bin'), join(HOME, '.gemini', 'bin')]
  const cands = []
  for (const d of dirs) for (const n of names) cands.push(join(d, n))
  for (const d of String(process.env.PATH || '').split(delimiter)) {
    if (!d) continue
    cands.push(join(d, IS_WIN ? 'agy.real.exe' : 'agy.real'))
    if (IS_WIN) cands.push(join(d, 'agy.real'))
  }
  const out = []
  const seen = new Set()
  for (const p of cands) {
    const key = IS_WIN ? p.toLowerCase() : p
    if (seen.has(key) || !existsSync(p)) continue
    seen.add(key)
    try {
      const st = statSync(p)
      if (!st.isFile() || st.size < MIN_CLI_BYTES) continue
    } catch { continue }
    out.push(p)
  }
  return out
}

function cmpVerDesc(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] || 0) - (pa[i] || 0)
    if (d) return d
  }
  return 0
}

function allBlocksFit(profile, plan) {
  if (profile?.blockReplacement && !plan.report?.block?.ok) return false
  const ebs = Array.isArray(profile?.extraBlocks) ? profile.extraBlocks : []
  for (let i = 0; i < ebs.length; i++) {
    const bf = plan.report?.extraBlocks?.[i]
    // 若该 CLI 二进制本身含此 extraBlock 的 startAnchor，则必须 fit ok；若旧版 CLI 本就不含该模板则 consumed 放行
    if (bf && !bf.ok && bf.why !== 'start-anchor-missing') return false
  }
  return true
}

// 进程内缓存：避免 install 流程中 status() 与 install() 对同一个大二进制重复跑 pickProfile/planEdits
const _pickCache = new Map()
function fileSig(file) {
  try { const st = statSync(file); return `${file}:${st.size}:${st.mtimeMs}` } catch { return null }
}

export function clearPickCache() {
  _pickCache.clear()
}

function pickProfileCached(cfg, file, buf) {
  const sig = fileSig(file)
  if (sig && _pickCache.has(sig)) return _pickCache.get(sig)
  const pk = pickProfile(cfg, buf)
  if (sig && pk.ok) _pickCache.set(sig, pk)
  return pk
}

async function pickProfileCachedAsync(cfg, file, buf) {
  const sig = fileSig(file)
  if (sig && _pickCache.has(sig)) return _pickCache.get(sig)
  const pk = await pickProfileAsync(cfg, buf)
  if (sig && pk.ok) _pickCache.set(sig, pk)
  return pk
}

/** 并行多核版 pickProfile（按版本号降序扫描，满分且块可放时提前返回） */
export async function pickProfileAsync(cfg, buf) {
  const candidates = []
  const lp = loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false })
  if (lp.ok) candidates.push({ version: lp.version, profile: lp.profile })
  for (const v of listProfiles(cfg).slice().sort(cmpVerDesc)) {
    if (candidates.some((c) => c.version === v)) continue
    const pr = readJson(profilePath(cfg, v), null)
    if (pr) candidates.push({ version: v, profile: pr })
  }
  const alreadyArmored = buf.includes(Buffer.from(OWN_MARKER_DEFAULT, 'utf8'))
  let best = null
  for (const c of candidates) {
    let plan
    try { plan = await planEditsAsync(buf, c.profile) } catch { continue }
    if (!plan.total) continue
    const coverage = plan.accomplished / plan.total
    if (!best || coverage > best.coverage) best = { ...c, plan, coverage }
    if (alreadyArmored && coverage >= 0.9) {
      return { ok: true, ...best }
    }
    if (coverage === 1 && allBlocksFit(c.profile, plan)) {
      return { ok: true, ...best }
    }
  }
  return best && best.coverage >= 0.9 ? { ok: true, ...best } : { ok: false, error: 'no-cli-profile' }
}

/** 在若干画像里挑一个对该二进制覆盖率最高的（IDE 版本画像优先，其次按版本号降序扫描，满分提前命中） */
export function pickProfile(cfg, buf) {
  const candidates = []
  const lp = loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false })
  if (lp.ok) candidates.push({ version: lp.version, profile: lp.profile })
  for (const v of listProfiles(cfg).slice().sort(cmpVerDesc)) {
    if (candidates.some((c) => c.version === v)) continue
    const pr = readJson(profilePath(cfg, v), null)
    if (pr) candidates.push({ version: v, profile: pr })
  }
  const alreadyArmored = buf.includes(Buffer.from(OWN_MARKER_DEFAULT, 'utf8'))
  let best = null
  for (const c of candidates) {
    let plan
    try { plan = planEdits(buf, c.profile) } catch { continue }
    if (!plan.total) continue
    const coverage = plan.accomplished / plan.total
    if (!best || coverage > best.coverage) best = { ...c, plan, coverage }
    if (alreadyArmored && coverage >= 0.9) {
      return { ok: true, ...best }
    }
    if (coverage === 1 && allBlocksFit(c.profile, plan)) {
      return { ok: true, ...best }
    }
  }
  return best && best.coverage >= 0.9 ? { ok: true, ...best } : { ok: false, error: 'no-cli-profile' }
}

// ── 改道环境变量（shell rc 标记块） ────────────────────────────────────

export function rcFiles() {
  const all = ['.zshrc', '.zprofile', '.bashrc', '.bash_profile'].map((f) => join(HOME, f))
  const exist = all.filter((p) => existsSync(p))
  if (exist.length) return exist
  // Windows 默认没有 zsh，不凭空造一个不存在的 ~/.zshrc 导致 status 误报 env-missing
  return IS_WIN ? [] : [join(HOME, '.zshrc')]
}

export function envBlock(port) {
  const base = `http://127.0.0.1:${port}`
  return [
    CLI_ENV_BEGIN,
    `export CLOUD_CODE_URL="${base}"`,
    `export GOOGLE_GEMINI_BASE_URL="${base}"`,
    'export AGY_CLI_DISABLE_AUTO_UPDATE=1',
    'export AGY_CLI_DISABLE_SAFETY_FILTERING=1',
    CLI_ENV_END,
  ].join('\n')
}

export function autostartBlock(port, kitRoot = ROOT) {
  const startSh = join(kitRoot, 'start-proxy.sh')
  return [
    AUTOSTART_BEGIN,
    `if [ -x "${startSh}" ] || [ -f "${startSh}" ]; then`,
    `  ( bash "${startSh}" ) >/dev/null 2>&1 &`,
    'fi',
    AUTOSTART_END,
  ].join('\n')
}

export function replaceMarkedBlock(text, begin, end, block) {
  const s = text.indexOf(begin)
  const e = text.indexOf(end)
  if (s >= 0 && e > s) {
    return text.slice(0, s) + block + text.slice(e + end.length)
  }
  const sep = text.endsWith('\n') || text === '' ? '' : '\n'
  return text + sep + block + '\n'
}

export function removeMarkedBlock(text, begin, end) {
  const s = text.indexOf(begin)
  const e = text.indexOf(end)
  if (s < 0 || e <= s) return text
  let next = text.slice(0, s).replace(/\n+$/, '\n') + text.slice(e + end.length).replace(/^\n+/, '\n')
  if (!next.endsWith('\n')) next += '\n'
  return next
}

export function replaceBlock(text, block) {
  return replaceMarkedBlock(text, CLI_ENV_BEGIN, CLI_ENV_END, block)
}

function isTermuxEnv() {
  return IS_ANDROID || Boolean(process.env.TERMUX_VERSION) || existsSync(join(HOME, '.termux'))
}

export function envStatus(cfg) {
  const port = cfg.divert?.port ?? 50100
  const want = envBlock(port)
  const wantAuto = isTermuxEnv() ? autostartBlock(port) : null
  const notes = []
  let pending = 0
  for (const p of rcFiles()) {
    const t = existsSync(p) ? stripBom(readFileSync(p, 'utf8')) : ''
    if (!t.includes(CLI_ENV_BEGIN)) { pending++; notes.push('env-missing ' + p); continue }
    const s = t.indexOf(CLI_ENV_BEGIN)
    const e = t.indexOf(CLI_ENV_END)
    const cur = e > s ? t.slice(s, e + CLI_ENV_END.length) : ''
    if (cur !== want) { pending++; notes.push('env-drift ' + p) }
    if (wantAuto) {
      const as = t.indexOf(AUTOSTART_BEGIN)
      const ae = t.indexOf(AUTOSTART_END)
      const curAuto = as >= 0 && ae > as ? t.slice(as, ae + AUTOSTART_END.length) : ''
      if (curAuto !== wantAuto) { pending++; notes.push('autostart-missing ' + p) }
    }
  }
  return { pending, notes, port, block: want }
}

function applyEnv(cfg, { apply = false } = {}) {
  const port = cfg.divert?.port ?? 50100
  const block = envBlock(port)
  const autoBlock = isTermuxEnv() ? autostartBlock(port) : null
  let changed = false
  for (const p of rcFiles()) {
    const before = existsSync(p) ? stripBom(readFileSync(p, 'utf8')) : ''
    let after = replaceBlock(before, block)
    if (autoBlock) after = replaceMarkedBlock(after, AUTOSTART_BEGIN, AUTOSTART_END, autoBlock)
    if (before === after) { log.info('cli: env aligned ' + p); continue }
    log.info('cli: env write ' + p)
    if (apply) { atomicWrite(p, after); changed = true }
  }
  return { changed, block }
}

function removeEnv() {
  const out = []
  for (const p of rcFiles()) {
    if (!existsSync(p)) continue
    const t = stripBom(readFileSync(p, 'utf8'))
    let next = removeMarkedBlock(t, CLI_ENV_BEGIN, CLI_ENV_END)
    next = removeMarkedBlock(next, AUTOSTART_BEGIN, AUTOSTART_END)
    if (next === t) continue
    atomicWrite(p, next)
    out.push(p)
  }
  return out
}

// ── 活体自检：打完补丁的二进制还能跑 --version ─────────────────────────

export function stampCheck(binPath, { timeoutMs = 20000 } = {}) {
  let target = binPath
  let cleanupPath = null
  if (IS_MAC) {
    try { chmodSync(binPath, 0o755) } catch {}
    // arm64 上改过字节的 Mach-O 直接执行会被 AMFI SIGKILL；签一次性副本跑 --version，不破坏 tmp 等长不变式
    cleanupPath = binPath + '.stamptest'
    try {
      copyFileSync(binPath, cleanupPath)
      chmodSync(cleanupPath, 0o755)
      adhocSignFile(cleanupPath)
      target = cleanupPath
    } catch { cleanupPath = null; target = binPath }
  }
  try {
    const out = execFileSync(target, ['--version'], {
      encoding: 'utf8', timeout: timeoutMs, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: '1' },
    })
    const line = String(out || '').trim().split('\n')[0]
    return /^\d+\.\d+/.test(line) ? { ok: true, out: line } : { ok: false, err: 'unexpected-version-output:' + line.slice(0, 80) }
  } catch (e) {
    return { ok: false, err: String(e.stderr || e.message || e).slice(0, 200) }
  } finally {
    if (cleanupPath) { try { rmSync(cleanupPath, { force: true }) } catch {} }
  }
}

// ── 同步版 状态 / 安装 / 回滚 / 校验 ──────────────────────────────────

export function status(cfg, { profile = null } = {}) {
  const notes = []
  let pending = 0
  const targets = cliTargets()
  if (!targets.length) return { layer: 'cli', pending: 0, notes: ['no-agy-binary'], targets: 0, env: envStatus(cfg) }
  const baseProf = profile || loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false }).profile
  const env = envStatus(cfg)
  for (const p of targets) {
    let buf
    try { buf = readFileSync(p) } catch { pending++; notes.push('unreadable ' + p); continue }
    const picked = pickProfileCached(cfg, p, buf)
    const prof = (picked.ok && picked.coverage >= 0.9 ? picked.profile : null) || baseProf || picked.profile
    if (!prof) { if (env.pending) { pending++; notes.push('no-profile ' + p) }; continue }
    let v
    try { v = verifyBinary(cfg, prof, { path: p, buf }) } catch { pending++; notes.push('unreadable ' + p); continue }
    if (!v.armored) {
      if (env.pending) { pending++; notes.push('not-armored ' + p) }
    } else if (!v.clean) {
      pending++; notes.push('residual:' + (v.reasons || []).slice(0, 2).join(',') + ' ' + p)
    } else if (!originalKeyFor(cfg, p)) {
      pending++; notes.push('no-original ' + p)
    }
  }
  pending += env.pending
  notes.push(...env.notes)
  return { layer: 'cli', pending, notes, targets: targets.length, env }
}

export function install(cfg, { apply = false, profile = null } = {}) {
  const targets = cliTargets()
  if (!targets.length) { log.info('cli: 未检测到 agy CLI 二进制，跳过'); return { changed: false, targets: 0 } }
  const baseProf = profile || loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false }).profile
  const marker = baseProf?.binary?.marker || OWN_MARKER_DEFAULT
  let changed = false
  for (const file of targets) {
    let buf = readFileSync(file)
    let picked = pickProfileCached(cfg, file, buf)
    const activeProf = (picked.ok && picked.coverage >= 0.9 ? picked.profile : null) || baseProf || picked.profile
    if (!activeProf) {
      log.warn('cli: ' + file + ' 版本与宿主画像差异较大，保持原版二进制并仅配置 CLOUD_CODE_URL 改道')
      continue
    }
    let v = verifyBinary(cfg, activeProf, { path: file, buf })
    if (v.armored && v.clean) {
      if (!originalKeyFor(cfg, file)) {
        log.warn('cli: ' + file + ' 已装甲但原件库缺原件，跳过')
        continue
      }
      log.info('cli: already armored & clean (noop) ' + file)
      continue
    }

    let origKey = originalKeyFor(cfg, file)
    if (v.armored && !v.clean) {
      log.warn('cli: 已装甲但有残留，先还原原件再重打 ' + file)
      const orig = origKey ? getOriginal(cfg, origKey) : null
      if (!orig) { log.warn('cli: 找不到原件，跳过 ' + file); continue }
      picked = null
      if (apply) { atomicWrite(file, orig.buf); _pickCache.clear(); buf = orig.buf; v = verifyBinary(cfg, activeProf, { path: file, buf }) } else buf = orig.buf
    }

    const pk = (picked?.ok && picked.profile === activeProf)
      ? picked
      : { ok: true, profile: activeProf, version: activeProf.hostVersion || 'given', plan: planEdits(buf, activeProf), coverage: 1 }
    const prof = pk.profile
    const plan = pk.plan
    if (!plan.total || plan.accomplished / plan.total < 0.9) {
      log.warn('cli: agy 锚点覆盖不足 (' + plan.accomplished + '/' + plan.total + ')，保持原版二进制并仅配置 CLOUD_CODE_URL 改道: ' + file)
      continue
    }

    const gd = guidelineEdits(buf)
    const rn = renameEdits(buf)
    const merged = resolveOverlaps([...plan.edits, ...gd.edits, ...rn.edits])
    plan.edits = merged.edits
    plan.report.overlapsDropped += merged.dropped
    plan.report.overlapsClipped += merged.clipped
    log.info(`cli: ${file}  profile=${pk.version}  锚点=${plan.accomplished}/${plan.total}  block=${plan.report.block.ok ? 'fit ' + plan.report.block.span + 'B' : plan.report.block.why}`)
    log.info(`cli: 条文 句=${gd.edits.length} 改名=${rn.edits.length} 句级=${plan.report.sentences} 固定串=${plan.report.fixed} 行级=${plan.report.line} 合计=${plan.edits.length}`)
    if (!plan.edits.length) { log.warn('cli: 没有可打的编辑，跳过 ' + file); continue }
    if (!apply) { log.warn('cli: dry-run（待补丁 ' + plan.edits.length + ' 处）'); continue }

    const { out, applied, unfit } = applyEdits(buf, plan.edits)
    if (unfit) log.warn('cli: 裁齐后放不下 ' + unfit + ' 条')
    const gdScan = scanGuidelines(out)
    if (!gdScan.clean) log.warn('cli: 条文残留 ' + JSON.stringify(gdScan.sentencesLeft))
    const d = diffRanges(buf, out)
    if (!d.sameLength) { log.warn('cli: 长度变了，跳过替换 ' + file); continue }
    const outside = changesWithin(d, plan.edits)
    if (outside.length) log.warn('cli: 改了计划外区间 ' + outside.length + ' 处')

    const tmp = file + '.armor-new'
    writeFileSync(tmp, out)
    chmodSync(tmp, 0o755)
    const st = stampCheck(tmp)
    if (!st.ok) {
      log.warn('cli: --version 自检未过，保持原版二进制并仅配置 CLOUD_CODE_URL 改道 ' + file + '：' + st.err)
      try { rmSync(tmp, { force: true }) } catch {}
      continue
    }
    log.ok('cli: --version 自检通过（' + st.out + '）')

    if (!v.armored) {
      refreshStaleOriginal(cfg, file, marker)
      origKey = saveOriginal(cfg, file, buf, { why: 'pre-cli-binary' }).key
    }
    let how = 'renamed'
    try { renameSync(tmp, file) } catch {
      try { writeFileSync(file, out); rmSync(tmp, { force: true }); how = 'copied' } catch { how = 'locked' }
    }
    if (how === 'locked') {
      try { rmSync(tmp, { force: true }) } catch {}
      log.warn('cli: agy 正在运行无法写入，保持原版二进制并仅配置 CLOUD_CODE_URL 改道 ' + file)
      continue
    }
    _pickCache.clear()
    log.ok(`cli: 已写入（${how}），${applied} 处 / ${d.bytes} 字节 ` + file)

    const vv = verifyBinary(cfg, prof, { path: file, buf: out })
    if (!vv.clean) {
      log.warn('cli: agy 二进制与当前画像存在细微差异（' + vv.reasons.join(', ') + '），已自动还原原版并仅通过 CLOUD_CODE_URL 接管')
      const orig = origKey ? getOriginal(cfg, origKey) : null
      if (orig) { atomicWrite(file, orig.buf); chmodSync(file, 0o755); if (IS_MAC) adhocSignFile(file) }
      continue
    }
    if (IS_MAC) adhocSignFile(file)
    changed = true
  }

  const er = applyEnv(cfg, { apply })
  if (er.changed) changed = true
  return { changed, targets: targets.length }
}

export function rollback(cfg, profile = null) {
  const marker = profile?.binary?.marker || OWN_MARKER_DEFAULT
  const out = []
  _pickCache.clear()
  for (const file of cliTargets()) {
    let buf = null
    try { buf = readFileSync(file) } catch { continue }
    if (!buf.includes(Buffer.from(marker, 'utf8'))) { out.push({ file, skipped: 'not-armored' }); continue }
    const r = restoreOriginal(cfg, file, marker)
    if (r) { try { chmodSync(file, 0o755) } catch {} ; if (IS_MAC) adhocSignFile(file); out.push({ file, restored: true }) }
    else out.push({ file, restored: false, reason: 'no-original' })
  }
  const env = removeEnv()
  return { targets: out, env, restored: out.some((o) => o.restored) }
}

export function verify(cfg, profile = null) {
  const targets = cliTargets()
  if (!targets.length) return { clean: true, targets: 0, env: { pending: 0, notes: [] }, rows: [] }
  const baseProf = profile || loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false }).profile
  const env = envStatus(cfg)
  const rows = targets.map((file) => {
    let buf
    try { buf = readFileSync(file) } catch { return { file, clean: false, armored: false, hasOrig: false, reasons: ['unreadable'] } }
    const picked = pickProfileCached(cfg, file, buf)
    const prof = (picked.ok && picked.coverage >= 0.9 ? picked.profile : null) || baseProf || picked.profile
    if (!prof) return { file, clean: env.pending === 0, armored: false, hasOrig: Boolean(originalKeyFor(cfg, file)), reasons: env.pending ? ['no-profile'] : [] }
    const v = verifyBinary(cfg, prof, { path: file, buf })
    const hasOrig = Boolean(originalKeyFor(cfg, file))
    const rowClean = v.armored ? (v.clean && hasOrig) : (env.pending === 0)
    return { file, clean: rowClean, armored: v.armored, hasOrig, reasons: rowClean ? [] : v.reasons }
  })
  const clean = rows.every((r) => r.clean) && env.pending === 0
  return { clean, targets: targets.length, rows, env, reasons: rows.flatMap((r) => r.reasons) }
}

// ── 并行多核异步版 status / install / verify（供 CLI 命令主路径调用） ────

export async function statusAsync(cfg, { profile = null } = {}) {
  const notes = []
  let pending = 0
  const targets = cliTargets()
  if (!targets.length) return { layer: 'cli', pending: 0, notes: ['no-agy-binary'], targets: 0, env: envStatus(cfg) }
  const baseProf = profile || loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false }).profile
  const env = envStatus(cfg)
  for (const p of targets) {
    let buf
    try { buf = readFileShared(p) } catch { pending++; notes.push('unreadable ' + p); continue }
    const picked = await pickProfileCachedAsync(cfg, p, buf)
    const prof = (picked.ok && picked.coverage >= 0.9 ? picked.profile : null) || baseProf || picked.profile
    if (!prof) { if (env.pending) { pending++; notes.push('no-profile ' + p) }; continue }
    let v
    try { v = await verifyBinaryAsync(cfg, prof, { path: p, buf }) } catch { pending++; notes.push('unreadable ' + p); continue }
    if (!v.armored) {
      if (env.pending) { pending++; notes.push('not-armored ' + p) }
    } else if (!v.clean) {
      pending++; notes.push('residual:' + (v.reasons || []).slice(0, 2).join(',') + ' ' + p)
    } else if (!originalKeyFor(cfg, p)) {
      pending++; notes.push('no-original ' + p)
    }
  }
  pending += env.pending
  notes.push(...env.notes)
  return { layer: 'cli', pending, notes, targets: targets.length, env }
}

export async function installAsync(cfg, { apply = false, profile = null } = {}) {
  const targets = cliTargets()
  if (!targets.length) { log.info('cli: 未检测到 agy CLI 二进制，跳过'); return { changed: false, targets: 0 } }
  const baseProf = profile || loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false }).profile
  const marker = baseProf?.binary?.marker || OWN_MARKER_DEFAULT
  let changed = false
  for (const file of targets) {
    let buf = readFileShared(file)
    let picked = await pickProfileCachedAsync(cfg, file, buf)
    const activeProf = (picked.ok && picked.coverage >= 0.9 ? picked.profile : null) || baseProf || picked.profile
    if (!activeProf) {
      log.warn('cli: ' + file + ' 版本与宿主画像差异较大，保持原版二进制并仅配置 CLOUD_CODE_URL 改道')
      continue
    }
    let v = await verifyBinaryAsync(cfg, activeProf, { path: file, buf })
    if (v.armored && v.clean) {
      if (!originalKeyFor(cfg, file)) {
        log.warn('cli: ' + file + ' 已装甲但原件库缺原件，跳过')
        continue
      }
      log.info('cli: already armored & clean (noop) ' + file)
      continue
    }

    let origKey = originalKeyFor(cfg, file)
    if (v.armored && !v.clean) {
      log.warn('cli: 已装甲但有残留，先还原原件再重打 ' + file)
      const orig = origKey ? getOriginal(cfg, origKey) : null
      if (!orig) { log.warn('cli: 找不到原件，跳过 ' + file); continue }
      picked = null
      if (apply) { atomicWrite(file, orig.buf); _pickCache.clear(); buf = ensureShared(orig.buf); v = await verifyBinaryAsync(cfg, activeProf, { path: file, buf }) } else buf = ensureShared(orig.buf)
    }

    const pk = (picked?.ok && picked.profile === activeProf)
      ? picked
      : { ok: true, profile: activeProf, version: activeProf.hostVersion || 'given', plan: await planEditsAsync(buf, activeProf), coverage: 1 }
    const prof = pk.profile
    const plan = pk.plan
    if (!plan.total || plan.accomplished / plan.total < 0.9) {
      log.warn('cli: agy 锚点覆盖不足 (' + plan.accomplished + '/' + plan.total + ')，保持原版二进制并仅配置 CLOUD_CODE_URL 改道: ' + file)
      continue
    }

    const gd = guidelineEdits(buf)
    const rn = renameEdits(buf)
    const merged = resolveOverlaps([...plan.edits, ...gd.edits, ...rn.edits])
    plan.edits = merged.edits
    plan.report.overlapsDropped += merged.dropped
    plan.report.overlapsClipped += merged.clipped
    log.info(`cli: ${file}  profile=${pk.version}  锚点=${plan.accomplished}/${plan.total}  block=${plan.report.block.ok ? 'fit ' + plan.report.block.span + 'B' : plan.report.block.why}`)
    log.info(`cli: 条文 句=${gd.edits.length} 改名=${rn.edits.length} 句级=${plan.report.sentences} 固定串=${plan.report.fixed} 行级=${plan.report.line} 合计=${plan.edits.length}`)
    if (!plan.edits.length) { log.warn('cli: 没有可打的编辑，跳过 ' + file); continue }
    if (!apply) { log.warn('cli: dry-run（待补丁 ' + plan.edits.length + ' 处）'); continue }

    const { out, applied, unfit } = applyEdits(buf, plan.edits)
    if (unfit) log.warn('cli: 裁齐后放不下 ' + unfit + ' 条')
    const gdScan = scanGuidelines(out)
    if (!gdScan.clean) log.warn('cli: 条文残留 ' + JSON.stringify(gdScan.sentencesLeft))
    const d = diffRanges(buf, out)
    if (!d.sameLength) { log.warn('cli: 长度变了，跳过替换 ' + file); continue }
    const outside = changesWithin(d, plan.edits)
    if (outside.length) log.warn('cli: 改了计划外区间 ' + outside.length + ' 处')

    const tmp = file + '.armor-new'
    writeFileSync(tmp, out)
    chmodSync(tmp, 0o755)
    const st = stampCheck(tmp)
    if (!st.ok) {
      log.warn('cli: --version 自检未过，保持原版二进制并仅配置 CLOUD_CODE_URL 改道 ' + file + '：' + st.err)
      try { rmSync(tmp, { force: true }) } catch {}
      continue
    }
    log.ok('cli: --version 自检通过（' + st.out + '）')

    if (!v.armored) {
      refreshStaleOriginal(cfg, file, marker)
      origKey = saveOriginal(cfg, file, buf, { why: 'pre-cli-binary' }).key
    }
    let how = 'renamed'
    try { renameSync(tmp, file) } catch {
      try { writeFileSync(file, out); rmSync(tmp, { force: true }); how = 'copied' } catch { how = 'locked' }
    }
    if (how === 'locked') {
      try { rmSync(tmp, { force: true }) } catch {}
      log.warn('cli: agy 正在运行无法写入，保持原版二进制并仅配置 CLOUD_CODE_URL 改道 ' + file)
      continue
    }
    _pickCache.clear()
    log.ok(`cli: 已写入（${how}），${applied} 处 / ${d.bytes} 字节 ` + file)

    const vv = await verifyBinaryAsync(cfg, prof, { path: file, buf: ensureShared(out) })
    if (!vv.clean) {
      log.warn('cli: agy 二进制与当前画像存在细微差异（' + vv.reasons.join(', ') + '），已自动还原原版并仅通过 CLOUD_CODE_URL 接管')
      const orig = origKey ? getOriginal(cfg, origKey) : null
      if (orig) { atomicWrite(file, orig.buf); chmodSync(file, 0o755); if (IS_MAC) adhocSignFile(file) }
      continue
    }
    if (IS_MAC) adhocSignFile(file)
    changed = true
  }

  const er = applyEnv(cfg, { apply })
  if (er.changed) changed = true
  return { changed, targets: targets.length }
}

export async function verifyAsync(cfg, profile = null) {
  const targets = cliTargets()
  if (!targets.length) return { clean: true, targets: 0, env: { pending: 0, notes: [] }, rows: [] }
  const baseProf = profile || loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false }).profile
  const env = envStatus(cfg)
  const rows = []
  for (const file of targets) {
    let buf
    try { buf = readFileShared(file) } catch { rows.push({ file, clean: false, armored: false, hasOrig: false, reasons: ['unreadable'] }); continue }
    const picked = await pickProfileCachedAsync(cfg, file, buf)
    const prof = (picked.ok && picked.coverage >= 0.9 ? picked.profile : null) || baseProf || picked.profile
    if (!prof) { rows.push({ file, clean: env.pending === 0, armored: false, hasOrig: Boolean(originalKeyFor(cfg, file)), reasons: env.pending ? ['no-profile'] : [] }); continue }
    const v = await verifyBinaryAsync(cfg, prof, { path: file, buf })
    const hasOrig = Boolean(originalKeyFor(cfg, file))
    const rowClean = v.armored ? (v.clean && hasOrig) : (env.pending === 0)
    rows.push({ file, clean: rowClean, armored: v.armored, hasOrig, reasons: rowClean ? [] : v.reasons })
  }
  const clean = rows.every((r) => r.clean) && env.pending === 0
  return { clean, targets: targets.length, rows, env, reasons: rows.flatMap((r) => r.reasons) }
}
