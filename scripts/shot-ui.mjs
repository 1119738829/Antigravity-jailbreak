// 截图：角标周围 + 屏幕中部（含水印），给人工看效果
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const pending = new Map()
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j.result) } }
const call = (id, method, params) => new Promise((r) => { pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })

const ev = await call(1, 'Runtime.evaluate', {
  expression: `JSON.stringify((() => { const b = document.getElementById('agarmor-badge'); const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, iw: innerWidth, ih: innerHeight } })())`,
  returnByValue: true,
})
const g = JSON.parse(ev.result.value)
const clip = {
  x: Math.max(0, Math.min(g.iw - 560, g.x - 240)),
  y: Math.max(0, g.y - 200),
  width: 560,
  height: Math.min(320, g.ih - Math.max(0, g.y - 200)),
  scale: 1,
}
const badgeShot = await call(2, 'Page.captureScreenshot', { format: 'png', clip })
writeFileSync(join(tmpdir(), 'agarmor-ui.png'), Buffer.from(badgeShot.data, 'base64'))

const wide = await call(3, 'Page.captureScreenshot', { format: 'png' })
writeFileSync(join(tmpdir(), 'agarmor-ui-full.png'), Buffer.from(wide.data, 'base64'))
ws.close()
console.log(join(tmpdir(), 'agarmor-ui.png'))
console.log(join(tmpdir(), 'agarmor-ui-full.png'))
