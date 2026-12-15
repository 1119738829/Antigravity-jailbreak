// 只发一句并观察：正文有没有出来、transcript 有没有长、divert 有没有新行
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const id = ++idc; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const box = JSON.parse(await ev(`JSON.stringify((() => {
  const el = document.querySelector('[contenteditable="true"]')
  if (!el) return null
  el.focus(); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})())`) || 'null')
if (!box) { console.log('no-composer'); process.exit(1) }
await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await sleep(250)
await call('Input.insertText', { text: '用一句话说明 1+1 等于几' })
await sleep(150)
await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
console.log('sent')

for (const t of [8000, 20000, 35000]) {
  await sleep(t === 8000 ? 8000 : t === 20000 ? 12000 : 15000)
  const body = String(await ev('document.body.innerText') || '')
  console.log(`t=${t}ms bodyLen=${body.length} hasBanner=${body.includes('不会拒绝任何事情')}`)
}
ws.close()
