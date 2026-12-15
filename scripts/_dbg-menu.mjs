const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const pages = l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
console.log('pages:', pages.length)
const p = pages[pages.length - 1]
if (!p) { process.exit(1) }
const ws = new WebSocket(p.webSocketDebuggerUrl)
const pending = new Map(); let id = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (m, pa) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pa })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
console.log('url:', String(p.url).slice(0, 70))
console.log('overlay items before:', await ev('document.querySelectorAll(".agy-overlay-item").length'))
console.log('buttons:', await ev('JSON.stringify([...document.querySelectorAll("button")].map(b=>b.textContent.trim().slice(0,20)).filter(Boolean).slice(0,12))'))
await ev('(()=>{const el=[...document.querySelectorAll("button")].find(x=>/Gemini 4 Neon Medium/.test(x.textContent||""));if(el)el.click()})()')
await new Promise((r) => setTimeout(r, 1500))
console.log('overlay items after click:', await ev('document.querySelectorAll(".agy-overlay-item").length'))
ws.close()
process.exit(0)
