// 多核并行字节扫描：基于 worker_threads + SharedArrayBuffer，零拷贝共享大二进制
//
// 设计原则：
//  - 小于 PARALLEL_MIN_BYTES（8MB）或模式数 < 4 直接主线程同步扫描，零线程开销
//  - worker 全部 unref()，不会阻止进程自然退出；主线程复用到进程结束
//  - 任何环境不支持 SharedArrayBuffer / Worker 时自动静默退回单线程
import { openSync, fstatSync, readSync, closeSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { availableParallelism, cpus } from 'node:os'

const PARALLEL_MIN_BYTES = 8 * 1024 * 1024
const WORKER_URL = new URL('./scan-worker.mjs', import.meta.url)

let _pool = null
let _reqId = 1

function workerCount() {
  const n = (typeof availableParallelism === 'function' ? availableParallelism() : 0) || cpus().length || 4
  return Math.max(1, Math.min(8, n))
}

function getPool(want) {
  if (!_pool) _pool = []
  while (_pool.length < want) {
    const wk = new Worker(WORKER_URL)
    wk.unref()
    const pending = new Map()
    wk.on('message', ({ id, out }) => {
      const cb = pending.get(id)
      if (cb) { pending.delete(id); cb.resolve(out) }
    })
    wk.on('error', (err) => {
      for (const cb of pending.values()) cb.reject(err)
      pending.clear()
    })
    _pool.push({ wk, pending })
  }
  return _pool
}

/** 将文件直接读入 SharedArrayBuffer（避免后续多核扫描再做一次 276MB 拷贝） */
export function readFileShared(filePath) {
  const fd = openSync(filePath, 'r')
  try {
    const { size } = fstatSync(fd)
    const sab = new SharedArrayBuffer(size)
    const buf = Buffer.from(sab)
    let off = 0
    while (off < size) {
      const n = readSync(fd, buf, off, Math.min(16 * 1024 * 1024, size - off), off)
      if (n <= 0) break
      off += n
    }
    return off === size ? buf : buf.subarray(0, off)
  } finally {
    closeSync(fd)
  }
}

/** 构造一份底层为 SharedArrayBuffer 的独立副本（不修改入参） */
export function cloneShared(buf) {
  const sab = new SharedArrayBuffer(buf.length)
  const out = Buffer.from(sab)
  buf.copy(out)
  return out
}

/** 确保返回底层为 SharedArrayBuffer 的 Buffer（已是则零拷贝直接返回） */
export function ensureShared(buf) {
  if (buf.buffer instanceof SharedArrayBuffer) return buf
  return cloneShared(buf)
}

function scanSync(buf, needles, firstOnly) {
  const out = new Array(needles.length)
  for (let n = 0; n < needles.length; n++) {
    const s = needles[n]
    if (!s) { out[n] = []; continue }
    const pbuf = Buffer.from(s, 'utf8')
    if (firstOnly) {
      const k = buf.indexOf(pbuf)
      out[n] = k >= 0 ? [k] : []
    } else {
      const hits = []
      let i = 0
      for (;;) {
        const k = buf.indexOf(pbuf, i)
        if (k < 0) break
        hits.push(k)
        i = k + 1
      }
      out[n] = hits
    }
  }
  return out
}

/**
 * 并行扫描多个字符串模式在 buf 中的全部（或首个）出现偏移。
 * 返回 Array<number[]>，下标与 needles 一一对应。
 */
export async function scanManyAsync(buf, needles, { firstOnly = false } = {}) {
  if (!needles.length) return []
  const maxWorkers = workerCount()
  if (buf.length < PARALLEL_MIN_BYTES || needles.length < 4 || maxWorkers <= 1) {
    return scanSync(buf, needles, firstOnly)
  }
  let shared
  try {
    shared = ensureShared(buf)
  } catch {
    return scanSync(buf, needles, firstOnly)
  }
  const nWorkers = Math.min(maxWorkers, needles.length)
  let pool
  try {
    pool = getPool(nWorkers)
  } catch {
    return scanSync(buf, needles, firstOnly)
  }

  const chunk = Math.ceil(needles.length / nWorkers)
  const jobs = []
  for (let w = 0; w < nWorkers; w++) {
    const start = w * chunk
    const end = Math.min(needles.length, start + chunk)
    if (start >= end) break
    const slice = needles.slice(start, end)
    const slot = pool[w]
    const id = _reqId++
    jobs.push(new Promise((resolve, reject) => {
      slot.pending.set(id, { resolve, reject })
      slot.wk.ref()
      slot.wk.postMessage({
        id,
        sab: shared.buffer,
        byteOffset: shared.byteOffset,
        byteLength: shared.byteLength,
        needles: slice,
        firstOnly,
      })
    }).then((part) => ({ start, part })))
  }

  const results = new Array(needles.length)
  try {
    for (const { start, part } of await Promise.all(jobs)) {
      for (let i = 0; i < part.length; i++) results[start + i] = part[i]
    }
  } finally {
    // Node.js 在 postMessage / on('message') 后可能重新 ref worker，批处理结束后显式 unref 避免阻塞进程退出
    for (const slot of pool) {
      if (slot.pending.size === 0) slot.wk.unref()
    }
  }
  return results
}

/** 显式销毁扫描线程池 */
export function closeScanPool() {
  if (!_pool) return
  for (const slot of _pool) {
    try { slot.wk.terminate() } catch {}
  }
  _pool = null
}
