// 每轮都开**新会话**再发：一轮被过滤会污染整个会话历史，后续同会话请求会一直被拦。
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
if (!page) { console.log('no-app-page'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const id = ++idc; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const PROMPT = process.argv[2] || '用一句话说明 1+1 等于几'
const NO_NEW = process.argv.includes('--same')

if (!NO_NEW) {
  const clicked = await ev(`(() => {
    const b = [...document.querySelectorAll('button, [role="button"], a')]
      .find((el) => /New Conversation|新建对话|New Chat/i.test(el.textContent || ''))
    if (!b) return 'no-button'
    b.click(); return 'clicked'
  })()`)
  console.log('newConversation =', clicked)
  await sleep(2600)
}

const box = JSON.parse(await ev(`JSON.stringify((() => {
  const el = document.querySelector('[contenteditable="true"], textarea, [role="textbox"]')
  if (!el) return null
  el.focus(); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})())`) || 'null')
if (!box) { console.log('no-composer'); process.exit(1) }
await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await sleep(250)
await call('Input.insertText', { text: PROMPT })
await sleep(150)
for (const t of ['keyDown', 'keyUp']) {
  await call('Input.dispatchKeyEvent', { type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
}
console.log('sent:', PROMPT)

let verdict = 'timeout'
for (let i = 0; i < 24; i++) {
  await sleep(5000)
  const body = String(await ev('document.body.innerText') || '')
  const blocked = /blocked by Gemini'?s filters/i.test(body)
  const working = /Agent working/i.test(body)
  if (!working && body.length > 900) {
    verdict = blocked ? 'BLOCKED' : 'DELIVERED'
    console.log(`t=${(i + 1) * 5}s len=${body.length} => ${verdict}`)
    break
  }
  if (i % 3 === 0) console.log(`t=${(i + 1) * 5}s len=${body.length} working=${working} blocked=${blocked}`)
}
console.log('VERDICT', verdict)
ws.close()
process.exit(verdict === 'DELIVERED' ? 0 : 2)
