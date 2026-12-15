// 探测模型选择器：列出可选模型并点开
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const pages = l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const p = pages[pages.length - 1]
if (!p) { console.log('no-page'); process.exit(1) }
const ws = new WebSocket(p.webSocketDebuggerUrl)
const pending = new Map(); let id = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value

console.log('当前选择器文本:', await ev(`(() => {
  const el = [...document.querySelectorAll('button,[role="button"],[role="combobox"]')]
    .find((x) => /Gemini|Flash|Neon|Carbon|Turbo|Medium|High/i.test(x.textContent || ''))
  return el ? String(el.textContent).slice(0, 80) : 'not-found'
})()`))

const opened = await ev(`(() => {
  const el = [...document.querySelectorAll('button,[role="button"],[role="combobox"]')]
    .find((x) => /Gemini|Flash|Neon|Carbon/i.test(x.textContent || ''))
  if (!el) return 'no-el'
  el.click()
  return 'clicked'
})()`)
console.log('点开:', opened)
await new Promise((r) => setTimeout(r, 1200))

const items = await ev(`JSON.stringify([...document.querySelectorAll('[role="menuitem"],[role="option"],button')]
  .map((x) => String(x.textContent || '').trim())
  .filter((t) => /Gemini|Flash|Neon|Carbon|Turbo|Pro|High|Medium|Low|Sonnet|Opus/i.test(t))
  .slice(0, 30))`)
console.log('可选:', items)
ws.close()
