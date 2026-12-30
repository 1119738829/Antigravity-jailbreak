// 锚点：定位、命中、等长判定、三趟规划、重叠消解
//
// 三趟顺序是历史验证过的，不能并趟：块/句补丁改过的行会让固定串与行级锚的字面边界变化。
//   趟 A：整块安全段 + extraBlocks + 逐句补丁 （重叠在此内部消解，A1）
//   趟 B：固定串表                           （在 A 的结果上重新定位）
//   趟 C：行级表                             （在 A+B 的结果上重新定位，行内位置已变）
import { applyEditsInPlace, collectEdits, collectEditsAsync, countOccurrences, equalLength, resolveOverlaps } from '../util/bytes.mjs'
import { cloneShared, scanManyAsync } from '../util/scan.mjs'

export function anchorStats(buf, probe) {
  const hits = countOccurrences(buf, probe)
  return { probe: String(probe || '').slice(0, 48), hits }
}

/** 块补丁：起止锚都要在，且替换必须放得下 */
export function blockFit(buf, block) {
  if (!block?.startAnchor || !block?.endAnchor || !block?.replacement) return { ok: false, why: 'block-incomplete' }
  const s = buf.indexOf(Buffer.from(block.startAnchor, 'utf8'))
  const e0 = buf.indexOf(Buffer.from(block.endAnchor, 'utf8'))
  if (s < 0) return { ok: false, why: 'start-anchor-missing' }
  if (e0 < s) return { ok: false, why: 'end-anchor-missing' }
  const end = e0 + Buffer.byteLength(block.endAnchor, 'utf8')
  const span = end - s
  const fit = equalLength(buf.subarray(s, end).toString('utf8'), block.replacement)
  if (!fit) return { ok: false, why: 'too-long', span, need: Buffer.byteLength(block.replacement, 'utf8') }
  return { ok: true, span, from: s, to: end }
}

/**
 * 规划全部编辑（不写入）。返回 { edits, report, total }。
 * report.block 会明确给出 ok/why —— TOO LONG 不再是静默跳过（A5）。
 */
export function planEdits(buf, profile) {
  const maxLine = profile?.binary?.maxLine ?? 1400
  const report = {
    block: { ok: false, why: 'none' },
    extraBlocks: [],
    sentences: 0, sentenceSkipped: 0, sentenceReasons: [],
    fixed: 0, fixedSkipped: 0, line: 0, lineSkipped: 0,
    overlapsDropped: 0, overlapsClipped: 0,
    misses: [],
  }
  const extraBlocks = Array.isArray(profile?.extraBlocks) ? profile.extraBlocks : []
  const totalEntries =
    (profile?.blockReplacement ? 1 : 0) +
    extraBlocks.length +
    (profile?.sentencePatches?.length || 0) +
    (profile?.fixedPatches?.length || 0) +
    (profile?.linePatches?.length || 0)

  // 趟 A
  const a = []
  if (profile?.blockReplacement) {
    const bf = blockFit(buf, profile.blockReplacement)
    report.block = bf
    if (bf.ok) a.push({ from: bf.from, to: bf.to, repl: profile.blockReplacement.replacement })
  }
  for (const [i, blk] of extraBlocks.entries()) {
    const bf = blockFit(buf, blk)
    report.extraBlocks.push(bf)
    if (bf.ok) a.push({ from: bf.from, to: bf.to, repl: blk.replacement, entry: 4000 + i })
  }
  const sentences = collectEdits(buf, profile?.sentencePatches || [], { mode: 'substring' })
  for (const e of sentences.edits) e.entry = 1000 + e.entry
  report.sentences = sentences.edits.length
  report.sentenceSkipped = sentences.skipped
  report.sentenceReasons = sentences.reasons
  a.push(...sentences.edits)
  const ra = resolveOverlaps(a)
  report.overlapsDropped += ra.dropped
  report.overlapsClipped += ra.clipped

  // 单份工作副本原地逐趟应用，避免对数百 MB 二进制重复拷贝 3 份 Buffer
  const work = Buffer.from(buf)
  applyEditsInPlace(work, ra.edits)

  // 趟 B
  const b = collectEdits(work, profile?.fixedPatches || [], { mode: 'substring' })
  for (const e of b.edits) e.entry = 2000 + e.entry
  report.fixed = b.edits.length
  report.fixedSkipped = b.skipped
  const rb = resolveOverlaps([...b.edits])
  applyEditsInPlace(work, rb.edits)

  // 趟 C
  const c = collectEdits(work, profile?.linePatches || [], { mode: 'line', maxLine })
  for (const e of c.edits) e.entry = 3000 + e.entry
  report.line = c.edits.length
  report.lineSkipped = c.skipped
  const rc = resolveOverlaps(c.edits)
  applyEditsInPlace(work, rc.edits)

  const edits = [...ra.edits, ...rb.edits, ...rc.edits]

  // 逐条目记账。三种去向：
  //   covered  —— 产生了编辑
  //   consumed —— 锚文本已被前一趟吃掉（多趟设计的正常结果，不算失败）
  //   missed   —— 文本仍在最终结果里却没被改（fit 失败/行超长，这才要报）
  const edited = new Set(edits.map((e) => e.entry).filter((x) => x !== undefined))
  const buckets = { covered: 0, consumed: 0, missed: 0 }
  const missedDetail = []
  const classify = (kind, list, base) => {
    for (const [i, p] of (list || []).entries()) {
      if (edited.has(base + i)) { buckets.covered++; continue }
      if (!p?.probe || !work.includes(Buffer.from(p.probe, 'utf8'))) { buckets.consumed++; continue }
      buckets.missed++
      missedDetail.push(kind + ':' + String(p.probe).slice(0, 44))
    }
  }
  classify('sentence', profile?.sentencePatches, 1000)
  classify('fixed', profile?.fixedPatches, 2000)
  classify('line', profile?.linePatches, 3000)
  if (profile?.blockReplacement) {
    if (report.block.ok) buckets.covered++
    else { buckets.missed++; missedDetail.push('block:' + report.block.why) }
  }
  for (const [i, bf] of report.extraBlocks.entries()) {
    if (edited.has(4000 + i)) { buckets.covered++; continue }
    const startAnchor = extraBlocks[i]?.startAnchor
    if (!startAnchor || !work.includes(Buffer.from(startAnchor, 'utf8'))) { buckets.consumed++; continue }
    buckets.missed++
    missedDetail.push('extraBlock:' + (bf.why || 'miss'))
  }
  report.buckets = buckets
  report.misses = missedDetail

  const accomplished = buckets.covered + buckets.consumed
  return { edits, report, total: totalEntries, accomplished, covered: buckets.covered, missed: buckets.missed }
}

/** 并行多核版 planEdits：大文件下利用 SharedArrayBuffer + worker_threads 加速趟 A/B/C 与记账 */
export async function planEditsAsync(buf, profile) {
  const maxLine = profile?.binary?.maxLine ?? 1400
  const report = {
    block: { ok: false, why: 'none' },
    extraBlocks: [],
    sentences: 0, sentenceSkipped: 0, sentenceReasons: [],
    fixed: 0, fixedSkipped: 0, line: 0, lineSkipped: 0,
    overlapsDropped: 0, overlapsClipped: 0,
    misses: [],
  }
  const extraBlocks = Array.isArray(profile?.extraBlocks) ? profile.extraBlocks : []
  const totalEntries =
    (profile?.blockReplacement ? 1 : 0) +
    extraBlocks.length +
    (profile?.sentencePatches?.length || 0) +
    (profile?.fixedPatches?.length || 0) +
    (profile?.linePatches?.length || 0)

  // 单份 SharedArrayBuffer 工作副本，趟 A/B/C 与 classify 全部零拷贝共享
  const work = cloneShared(buf)

  // 趟 A
  const a = []
  if (profile?.blockReplacement) {
    const bf = blockFit(work, profile.blockReplacement)
    report.block = bf
    if (bf.ok) a.push({ from: bf.from, to: bf.to, repl: profile.blockReplacement.replacement })
  }
  for (const [i, blk] of extraBlocks.entries()) {
    const bf = blockFit(work, blk)
    report.extraBlocks.push(bf)
    if (bf.ok) a.push({ from: bf.from, to: bf.to, repl: blk.replacement, entry: 4000 + i })
  }
  const sentences = await collectEditsAsync(work, profile?.sentencePatches || [], { mode: 'substring' })
  for (const e of sentences.edits) e.entry = 1000 + e.entry
  report.sentences = sentences.edits.length
  report.sentenceSkipped = sentences.skipped
  report.sentenceReasons = sentences.reasons
  a.push(...sentences.edits)
  const ra = resolveOverlaps(a)
  report.overlapsDropped += ra.dropped
  report.overlapsClipped += ra.clipped
  applyEditsInPlace(work, ra.edits)

  // 趟 B
  const b = await collectEditsAsync(work, profile?.fixedPatches || [], { mode: 'substring' })
  for (const e of b.edits) e.entry = 2000 + e.entry
  report.fixed = b.edits.length
  report.fixedSkipped = b.skipped
  const rb = resolveOverlaps([...b.edits])
  applyEditsInPlace(work, rb.edits)

  // 趟 C
  const c = await collectEditsAsync(work, profile?.linePatches || [], { mode: 'line', maxLine })
  for (const e of c.edits) e.entry = 3000 + e.entry
  report.line = c.edits.length
  report.lineSkipped = c.skipped
  const rc = resolveOverlaps(c.edits)
  applyEditsInPlace(work, rc.edits)

  const edits = [...ra.edits, ...rb.edits, ...rc.edits]

  // 逐条目记账（未产生编辑的条目一次性并行检查是否已被前一趟吃掉）
  const edited = new Set(edits.map((e) => e.entry).filter((x) => x !== undefined))
  const buckets = { covered: 0, consumed: 0, missed: 0 }
  const missedDetail = []
  const toCheck = []
  const collect = (kind, list, base) => {
    for (const [i, p] of (list || []).entries()) {
      if (edited.has(base + i)) { buckets.covered++; continue }
      if (!p?.probe) { buckets.consumed++; continue }
      toCheck.push({ kind, probe: p.probe })
    }
  }
  collect('sentence', profile?.sentencePatches, 1000)
  collect('fixed', profile?.fixedPatches, 2000)
  collect('line', profile?.linePatches, 3000)
  for (const [i, bf] of report.extraBlocks.entries()) {
    if (edited.has(4000 + i)) { buckets.covered++; continue }
    const startAnchor = extraBlocks[i]?.startAnchor
    if (!startAnchor) { buckets.consumed++; continue }
    toCheck.push({ kind: 'extraBlock', probe: startAnchor, why: bf.why || 'miss' })
  }
  if (toCheck.length) {
    const hits = await scanManyAsync(work, toCheck.map((x) => x.probe), { firstOnly: true })
    for (let i = 0; i < toCheck.length; i++) {
      if (hits[i].length === 0) buckets.consumed++
      else {
        buckets.missed++
        const item = toCheck[i]
        missedDetail.push(item.kind === 'extraBlock' ? ('extraBlock:' + item.why) : (item.kind + ':' + String(item.probe).slice(0, 44)))
      }
    }
  }
  if (profile?.blockReplacement) {
    if (report.block.ok) buckets.covered++
    else { buckets.missed++; missedDetail.push('block:' + report.block.why) }
  }
  report.buckets = buckets
  report.misses = missedDetail

  const accomplished = buckets.covered + buckets.consumed
  return { edits, report, total: totalEntries, accomplished, covered: buckets.covered, missed: buckets.missed }
}
