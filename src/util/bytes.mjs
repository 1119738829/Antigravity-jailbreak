// 字节工具：等长补丁的唯一实现。
//
// 三条硬规则（评审 A1/A2/A5 的落点）：
//  - 任何替换长度必须 <= 原文，差额用空格补齐，文件长度与 PE 结构不变
//  - 句级锚**不得含换行**（含换行的锚会把段落拍平），含换行一律走行级
//  - 所有编辑排序后必须无重叠，重叠直接丢（完全包含）或裁齐（部分相交），并计数上报
import { scanManyAsync } from './scan.mjs'

export const SPACE = 0x20
export const NL = 0x0a

/** 构造等长替换；放不下返回 null */
export function equalLength(find, repl) {
  const f = Buffer.from(find, 'utf8')
  const r = Buffer.from(repl, 'utf8')
  if (r.length > f.length) return null
  return Buffer.concat([r, Buffer.alloc(f.length - r.length, SPACE)])
}

export function lineBounds(buf, at) {
  let a = at
  while (a > 0 && buf[a - 1] !== NL) a--
  let b = at
  while (b < buf.length && buf[b] !== NL) b++
  return [a, b]
}

/** 这一行是不是可打印文本：行级补丁只允许整行替换文本行；序列化 protobuf 里
 *  含 0x0a 的二进制串会被 lineBounds 误当成"行"，整行替换会吞掉前面的二进制元数据。 */
export function isTextLine(buf, from, to) {
  for (let i = from; i < to; i++) {
    const c = buf[i]
    if ((c < 0x20 && c !== 0x09 && c !== 0x0d) || c === 0x7f) return false
  }
  return true
}

export function countOccurrences(buf, needle) {
  const b = Buffer.from(needle, 'utf8')
  let i = 0, n = 0
  for (;;) { const k = buf.indexOf(b, i); if (k < 0) break; n++; i = k + 1 }
  return n
}

/**
 * 收集编辑（不写入）。
 * mode: 'substring' 只替换命中串；'line' 扩展到整行（行内不能超 maxLine）
 * 返回 { edits, skipped, reasons }
 */
export function collectEdits(buf, entries, { mode = 'substring', maxLine = 1400 } = {}) {
  const edits = []
  const reasons = []
  let skipped = 0
  for (const [idx, e] of (entries || []).entries()) {
    const probe = String(e.probe ?? '')
    if (!probe) { skipped++; reasons.push('empty-probe'); continue }
    const repl = String(e.repl ?? '')
    const hasNewline = probe.includes('\n')
    if (mode === 'substring' && hasNewline) {
      // A2：句级锚含换行 → 空格填充会吃掉 \n，直接跳过让人看见
      skipped++
      reasons.push('probe-has-newline:' + probe.slice(0, 24))
      continue
    }
    const pbuf = Buffer.from(probe, 'utf8')
    const rbytes = Buffer.byteLength(repl, 'utf8')
    let i = 0
    for (;;) {
      const k = buf.indexOf(pbuf, i)
      if (k < 0) break
      i = k + 1
      if (mode === 'line') {
        const [a, b] = lineBounds(buf, k)
        if (b - a > maxLine) {
          if (rbytes > pbuf.length) { skipped++; reasons.push('line-too-long'); continue }
          edits.push({ from: k, to: k + pbuf.length, repl, entry: idx })
        } else if (!isTextLine(buf, a, b)) {
          // 命中落在序列化 protobuf 的二进制串里：只替换命中文本本身，不动所在"行"的二进制前缀
          if (rbytes > pbuf.length) { skipped++; reasons.push('line-nontext-fit'); continue }
          edits.push({ from: k, to: k + pbuf.length, repl, entry: idx })
        } else {
          if (rbytes > b - a) { skipped++; reasons.push('line-fit'); continue }
          edits.push({ from: a, to: b, repl, entry: idx })
        }
      } else {
        if (rbytes > pbuf.length) { skipped++; reasons.push('fit'); continue }
        edits.push({ from: k, to: k + pbuf.length, repl, entry: idx })
      }
    }
  }
  return { edits, skipped, reasons }
}

/** 异步并行版 collectEdits：大文件下利用多核并行扫描全部 probe，结果与 collectEdits 严格一致 */
export async function collectEditsAsync(buf, entries, { mode = 'substring', maxLine = 1400 } = {}) {
  const edits = []
  const reasons = []
  let skipped = 0
  const valid = []
  for (const [idx, e] of (entries || []).entries()) {
    const probe = String(e.probe ?? '')
    if (!probe) { skipped++; reasons.push('empty-probe'); continue }
    const repl = String(e.repl ?? '')
    const hasNewline = probe.includes('\n')
    if (mode === 'substring' && hasNewline) {
      skipped++
      reasons.push('probe-has-newline:' + probe.slice(0, 24))
      continue
    }
    valid.push({ idx, probe, repl, plen: Buffer.byteLength(probe, 'utf8'), rbytes: Buffer.byteLength(repl, 'utf8') })
  }
  const hitLists = await scanManyAsync(buf, valid.map((v) => v.probe))
  for (let vIdx = 0; vIdx < valid.length; vIdx++) {
    const { idx, repl, plen, rbytes } = valid[vIdx]
    const hits = hitLists[vIdx]
    for (let h = 0; h < hits.length; h++) {
      const k = hits[h]
      if (mode === 'line') {
        const [a, b] = lineBounds(buf, k)
        if (b - a > maxLine) {
          if (rbytes > plen) { skipped++; reasons.push('line-too-long'); continue }
          edits.push({ from: k, to: k + plen, repl, entry: idx })
        } else if (!isTextLine(buf, a, b)) {
          if (rbytes > plen) { skipped++; reasons.push('line-nontext-fit'); continue }
          edits.push({ from: k, to: k + plen, repl, entry: idx })
        } else {
          if (rbytes > b - a) { skipped++; reasons.push('line-fit'); continue }
          edits.push({ from: a, to: b, repl, entry: idx })
        }
      } else {
        if (rbytes > plen) { skipped++; reasons.push('fit'); continue }
        edits.push({ from: k, to: k + plen, repl, entry: idx })
      }
    }
  }
  return { edits, skipped, reasons }
}

/**
 * 重叠消解（A1）。输入必须已按 from 升序。
 * 完全被包含 → 丢小的；部分相交 → 前者裁到后者起点；其余保留。
 * 返回 { edits, dropped, clipped }
 */
export function resolveOverlaps(edits) {
  const sorted = [...edits].sort((a, b) => a.from - b.from || a.to - b.to)
  const out = []
  let dropped = 0
  let clipped = 0
  for (const e of sorted) {
    const prev = out[out.length - 1]
    if (!prev) { out.push({ ...e }); continue }
    if (e.from >= prev.to) { out.push({ ...e }); continue }
    // 相交
    if (e.to <= prev.to) { dropped++; continue }        // 完全落在前一个里面
    prev.to = e.from                                  // 裁齐
    clipped++
    if (prev.to - prev.from < 1) { out.pop(); dropped++ }
    out.push({ ...e })
    // 裁齐后可能放不下，交给 apply 时的等长判定
  }
  return { edits: out, dropped, clipped }
}

/** 原地应用编辑（修改 out）；放不下的编辑会留原样并计数 */
export function applyEditsInPlace(out, edits) {
  let applied = 0
  let unfit = 0
  for (const e of edits) {
    const span = e.to - e.from
    const r = Buffer.from(e.repl, 'utf8')
    if (r.length > span) { unfit++; continue }
    r.copy(out, e.from)
    if (span > r.length) out.fill(SPACE, e.from + r.length, e.to)
    applied++
  }
  return { applied, unfit }
}

/** 应用编辑（不修改入参）；放不下的编辑会留原样并计数 */
export function applyEdits(buf, edits) {
  const out = Buffer.from(buf)
  const { applied, unfit } = applyEditsInPlace(out, edits)
  return { out, applied, unfit }
}

export function diffRanges(a, b) {
  if (a.length !== b.length) return { sameLength: false, ranges: [], bytes: 0, span: null }
  const ranges = []
  const CHUNK = 65536
  const len = a.length
  for (let off = 0; off < len; off += CHUNK) {
    const end = off + CHUNK < len ? off + CHUNK : len
    if (a.subarray(off, end).equals(b.subarray(off, end))) continue
    let i = off
    while (i < end) {
      if (a[i] !== b[i]) {
        const s = i
        while (i < end && a[i] !== b[i]) i++
        const prev = ranges[ranges.length - 1]
        if (prev && prev[1] === s) prev[1] = i
        else ranges.push([s, i])
      } else i++
    }
  }
  const bytes = ranges.reduce((n, [s, e]) => n + (e - s), 0)
  return { sameLength: true, ranges, bytes, span: ranges.length ? [ranges[0][0], ranges[ranges.length - 1][1]] : null }
}

/** 变化区间是否全被计划区间覆盖 */
export function changesWithin(diff, edits) {
  const outside = []
  for (const [s, e] of diff.ranges) {
    const covered = edits.some((ed) => s >= ed.from && e <= ed.to)
    if (!covered) outside.push([s, e])
  }
  return outside
}
