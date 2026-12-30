// 并行扫描 worker：共享主线程的 SharedArrayBuffer，零拷贝执行多模式 Buffer.indexOf
import { parentPort } from 'node:worker_threads'

parentPort.on('message', ({ id, sab, byteOffset, byteLength, needles, firstOnly }) => {
  const buf = Buffer.from(sab, byteOffset, byteLength)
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
  parentPort.postMessage({ id, out })
})
