// app.asar 重打包：unpacked 节点原样搬运，只为正文分配 offset，并重算被改文件的 integrity。
//
// 铁律（评审 S1/S2）：
//  - 只从原件起算，不在已重打包产物上二次打包
//  - unpacked 条目不分配 offset、不复制 payload（payload 留在 app.asar.unpacked/）
//  - 写完必须过 verify 的宿主口径四条，否则不许落盘
import { createHash } from 'node:crypto'
import { AsarError } from './read.mjs'

const ALIGN = 4
const align4 = (n) => Math.ceil(n / ALIGN) * ALIGN

/** 逐块 integrity（沿用原 blockSize）——保真度比整块丢弃高 */
export function integrityOf(data, blockSize = 4194304) {
  const bs = blockSize > 0 ? blockSize : 4194304
  const blocks = []
  for (let i = 0; i < data.length; i += bs) {
    blocks.push(createHash('sha256').update(data.subarray(i, i + bs)).digest('hex'))
  }
  if (!blocks.length) blocks.push(createHash('sha256').update(Buffer.alloc(0)).digest('hex'))
  return {
    algorithm: 'SHA256',
    hash: createHash('sha256').update(data).digest('hex'),
    blockSize: bs,
    blocks,
  }
}

/** 从条目表重建树。overrides: path -> Buffer（重写内容） */
export function buildTree(asar, overrides = new Map()) {
  const tree = { files: {} }
  const placed = []
  const byPath = new Map(asar.entries.map((e) => [e.path, e]))
  const paths = [...byPath.keys()].sort()

  for (const path of paths) {
    const e = byPath.get(path)
    const parts = path.split('/').filter(Boolean)
    let dir = tree
    for (let i = 0; i < parts.length - 1; i++) {
      dir.files[parts[i]] ||= { files: {} }
      dir = dir.files[parts[i]]
    }
    const leaf = parts[parts.length - 1]

    if (e.unpacked) {
      // 原样搬运：保留 size / unpacked / executable / integrity
      const node = { size: e.size, unpacked: true }
      if (e.executable) node.executable = true
      if (e.integrity) node.integrity = e.integrity
      dir.files[leaf] = node
      continue
    }

    const body = overrides.has(path) ? overrides.get(path) : readBody(asar, e)
    const node = { size: body.length }
    if (e.executable) node.executable = true
    // integrity 保真：改过的按原 blockSize 重算，没改的原样带过去
    if (overrides.has(path)) node.integrity = integrityOf(body, e.integrity?.blockSize)
    else if (e.integrity) node.integrity = e.integrity
    dir.files[leaf] = node
    placed.push({ leaf: node, body })
  }
  return { tree, placed }
}

function readBody(asar, e) {
  const start = asar.dataStart + e.offset
  return asar.buf.subarray(start, start + e.size)
}

/** 打包：返回 Buffer。placed 顺序即数据段顺序（已按 path 排序） */
export function packAsar(asar, overrides = new Map()) {
  const { tree, placed } = buildTree(asar, overrides)
  let cursor = 0
  for (const p of placed) {
    cursor = align4(cursor)
    p.leaf.offset = String(cursor)
    cursor += p.body.length
  }
  const json = JSON.stringify(tree)
  const jsonLen = Buffer.byteLength(json)
  const payloadAligned = align4(4 + jsonLen)
  const headerTotal = payloadAligned + 4
  const dataStart = 8 + headerTotal
  const total = align4(dataStart + cursor)
  const out = Buffer.alloc(total, 0)
  out.writeUInt32LE(4, 0)
  out.writeUInt32LE(headerTotal, 4)
  out.writeUInt32LE(payloadAligned, 8)
  out.writeUInt32LE(jsonLen, 12)
  out.write(json, 16, 'utf8')
  let c = 0
  for (const p of placed) {
    c = align4(c)
    p.body.copy(out, dataStart + c)
    c += p.body.length
  }
  return { buf: out, packedCount: placed.length, unpackedCount: asar.unpacked.length, dataStart }
}

export function assertCanPack(asar) {
  if (!asar?.header || !asar?.entries?.length) throw new AsarError('nothing-to-pack')
  if (asar.unpacked.some((e) => e.offset !== null)) throw new AsarError('unpacked-has-offset')
}
