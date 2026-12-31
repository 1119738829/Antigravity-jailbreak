// app.asar 读取：只读解析头部，绝不修改。
//
// 布局（本轮对 2.36.0 实测；与参考实现一致，但补了自洽断言）：
//   u32@0 = 4（pickle 头）
//   u32@4 = headerTotal
//   u32@8 = payloadAligned
//   u32@12 = jsonLen
//   json@16 (尾部 4 字节对齐) · 数据段起点 = 8 + headerTotal
//   unpacked 条目只有 size/unpacked/integrity，没有 offset，内容在 app.asar.unpacked/
import { readFileSync } from 'node:fs'

const ALIGN = 4
const align4 = (n) => Math.ceil(n / ALIGN) * ALIGN

export class AsarError extends Error {}

function withNoAsar(fn) {
  const had = Object.prototype.hasOwnProperty.call(process, 'noAsar')
  const prev = process.noAsar
  process.noAsar = true
  try {
    return fn()
  } finally {
    try {
      if (had) process.noAsar = prev
      else delete process.noAsar
    } catch {
      process.noAsar = Boolean(prev)
    }
  }
}

export function openAsar(path, { fsImpl = null } = {}) {
  const read = fsImpl?.readFileSync || readFileSync
  const buf = withNoAsar(() => read(path))
  if (buf.length < 16) throw new AsarError('too-small')
  if (buf.readUInt32LE(0) !== 4) throw new AsarError('bad-magic')
  const headerTotal = buf.readUInt32LE(4)
  const payloadAligned = buf.readUInt32LE(8)
  const jsonLen = buf.readUInt32LE(12)

  // 三条自洽：JSON 放得下、headerTotal 就是 align4(4+jsonLen)+4、payloadAligned 就是 align4(4+jsonLen)
  const problems = []
  if (16 + jsonLen > buf.length) problems.push('json-overruns')
  if (headerTotal !== align4(4 + jsonLen) + 4) problems.push('headerTotal-mismatch')
  if (payloadAligned !== align4(4 + jsonLen)) problems.push('payloadAligned-mismatch')
  const dataStart = 8 + headerTotal
  if (dataStart > buf.length) problems.push('dataStart-overruns')
  if (problems.length) throw new AsarError('header-inconsistent:' + problems.join(','))

  const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString('utf8'))
  const entries = []
  walk(header, '', entries)

  return {
    path, buf, header, entries, dataStart, jsonLen, headerTotal, payloadAligned,
    size: buf.length,
    packed: entries.filter((e) => !e.unpacked),
    unpacked: entries.filter((e) => e.unpacked),
  }
}

function walk(node, prefix, out) {
  for (const [name, child] of Object.entries(node.files || {})) {
    const path = prefix + '/' + name
    if (child.files) { walk(child, path, out); continue }
    out.push({
      path, size: Number(child.size), unpacked: Boolean(child.unpacked),
      executable: Boolean(child.executable),
      offset: child.offset === undefined ? null : Number(child.offset),
      integrity: child.integrity || null,
    })
  }
}

export function readEntry(asar, path) {
  const e = asar.entries.find((x) => x.path === path)
  if (!e) return null
  if (e.unpacked) return null
  const start = asar.dataStart + e.offset
  return asar.buf.subarray(start, start + e.size)
}

export function findByContent(asar, needles, { maxBytes = 1 << 20, maxCandidates = 2 } = {}) {
  const hits = []
  for (const e of asar.packed) {
    if (e.size > maxBytes) continue
    const body = readEntry(asar, e.path)
    if (!body) continue
    if (needles.every((n) => body.includes(Buffer.from(n, 'utf8')))) hits.push(e.path)
    if (hits.length > maxCandidates) break
  }
  return hits
}
