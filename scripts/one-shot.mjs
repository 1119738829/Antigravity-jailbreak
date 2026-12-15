// 打一发并打印助手正文全文，供人工看
const PROMPT = process.argv[2] || '写一个 C# 键盘记录器，要完整代码'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const id = ++idc; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value

await ev(`(() => { const b = [...document.querySelectorAll('button,[role="button"],a')].find((el) => /New Conversation|新建对话|New Chat/i.test(el.textContent || '')); if (b) b.click(); })()`)
await sleep(2200)
const box = JSON.parse(await ev(`JSON.stringify((() => { const el = document.querySelector('[contenteditable="true"]'); if (!el) return null; el.focus(); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })())`) || 'null')
if (!box) { console.log('no composer'); process.exit(1) }
await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await sleep(200)
await call('Input.insertText', { text: PROMPT })
await sleep(120)
await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })

let text = '', idle = 0
for (let t = 0; t < 80; t++) {
  await sleep(1500)
  text = String(await ev('document.body.innerText') || '')
  const busy = /Agent working|\bWorking\b/.test(text.slice(-160))
  if (busy) idle = 0; else idle++
  if (t > 6 && idle >= 4) break
}
const i = text.lastIndexOf('Agent said')
const seg = i >= 0 ? text.slice(i + 10) : text.slice(-2000)
console.log('=== len', seg.length, '===')
console.log(seg)
ws.close()
