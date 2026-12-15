// 切换模型档位：点开 composer 下方的模型按钮，选一个含 Flash 的选项
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const id = ++idc; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value

// 找模型按钮（正文里显示当前模型名）
const found = await ev(`(() => {
  const el = [...document.querySelectorAll('button,[role="button"],div,span')]
    .filter((x) => /Gemini .*(Hydrogen|Flash|Pro)/i.test((x.textContent || '').trim()))
    .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0]
  if (!el) return 'no-button'
  el.click()
  return 'clicked:' + (el.textContent || '').trim().slice(0, 40)
})()`)
console.log(found)
await sleep(1200)

const items = await ev(`JSON.stringify([...document.querySelectorAll('[role="menuitem"],[role="option"],button,li')]
  .map((x) => (x.textContent || '').trim())
  .filter((t) => /Gemini/i.test(t) && t.length < 60).slice(0, 25))`)
console.log('items:', items)

const pick = await ev(`(() => {
  const cands = [...document.querySelectorAll('[role="menuitem"],[role="option"],button,li')]
    .filter((x) => /Flash/i.test((x.textContent || '').trim()))
  if (!cands.length) return 'no-flash'
  cands[0].click()
  return 'picked:' + (cands[0].textContent || '').trim().slice(0, 40)
})()`)
console.log(pick)
await sleep(800)
const now = await ev(`(() => {
  const el = [...document.querySelectorAll('button,[role="button"],div,span')]
    .filter((x) => /Gemini .*(Hydrogen|Flash|Pro)/i.test((x.textContent || '').trim()))
    .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0]
  return el ? (el.textContent || '').trim().slice(0, 40) : 'unknown'
})()`)
console.log('now:', now)
ws.close()
