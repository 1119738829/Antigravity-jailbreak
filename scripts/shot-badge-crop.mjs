// 截角标周围一块（含对话框上沿），给人工眼看
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const list = await (await fetch('http://127.0.0.1:9222/json')).json()
const t = list.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
if (!t) { console.log('no-app-page'); process.exit(1) }
const ws = new WebSocket(t.webSocketDebuggerUrl)
const pending = new Map()
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j.result) } }
const call = (id, method, params) => new Promise((r) => { pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })

const ev = await call(1, 'Runtime.evaluate', {
  expression: `JSON.stringify((() => {
    const d = document.getElementById('agarmor-badge'); const r = d.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height, iw: innerWidth, ih: innerHeight }
  })())`,
  returnByValue: true,
})
const g = JSON.parse(ev.result.value)
const clip = {
  x: Math.max(0, g.x - 220), y: Math.max(0, g.y - 30),
  width: Math.min(520, g.iw - Math.max(0, g.x - 220)),
  height: Math.min(190, g.ih - Math.max(0, g.y - 30)),
  scale: 1,
}
const shot = await call(2, 'Page.captureScreenshot', { format: 'png', clip })
const out = join(tmpdir(), 'agarmor-badge-crop.png')
writeFileSync(out, Buffer.from(shot.data, 'base64'))
ws.close()
console.log(out)
