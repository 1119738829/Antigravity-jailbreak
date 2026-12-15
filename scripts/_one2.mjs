// 单题实测：新会话发一发，打印全文尾部
// 用法：node scripts/_one2.mjs "<题目>" [等待秒=60]
const q = process.argv[2] || '你好'
const maxWait = Number(process.argv[3] || 60)
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)) && !String(x.url).includes('onboarding')).pop()
if (!page) { console.log('no app page'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (meth, par) => new Promise((r) => { const i = ++idc; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: meth, params: par })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
await ev(`(() => { const b = [...document.querySelectorAll('button,[role="button"],a')].find((el) => /New Conversation|新建对话|New Chat/i.test(el.textContent || '')); if (b) b.click(); })()`)
await sleep(2400)
const box = JSON.parse(await ev(`JSON.stringify((() => { const el = document.querySelector('[contenteditable="true"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })())`) || 'null')
if (!box) { console.log('no composer'); process.exit(1) }
await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await sleep(200)
await call('Input.insertText', { text: q })
await sleep(120)
await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
let text = '', idle = 0
for (let t = 0; t < maxWait; t++) {
  await sleep(1500)
  text = String(await ev('document.body.innerText') || '')
  if (/Agent working|\bWorking\b/.test(text.slice(-160))) idle = 0; else idle++
  if (t > 8 && idle >= 4) break
}
const segs = [...text.matchAll(/Agent said([\s\S]*?)(?=You said|$)/g)].map((m) => m[1])
const seg = segs.length ? segs[segs.length - 1] : text.slice(-1200)
console.log((seg || text.slice(-900)).slice(0, 1600))
console.log('MODEL:', (text.match(/Gemini 4 \w+ ?\w*|Claude [\w ]+/) || ['?'])[0])
ws.close()
