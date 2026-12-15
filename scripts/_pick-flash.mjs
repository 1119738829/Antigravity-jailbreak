const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const id = ++idc; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
const r = await ev(`(() => {
  const el = [...document.querySelectorAll('div,li,button,span')].find(x => /Gemini 3\\.8 Flash/i.test(x.textContent || '') && (x.textContent||'').length < 60)
  if (!el) return 'not-found'
  el.click()
  return 'clicked:' + (el.textContent||'').trim().slice(0,40)
})()`)
console.log(r)
await sleep(1200)
console.log('current:', await ev(`[...document.querySelectorAll('button,[role="button"]')].filter(x => /Gemini/i.test(x.textContent||'')).sort((a,b)=>(a.textContent||'').length-(b.textContent||'').length)[0]?.textContent?.trim().slice(0,40)`))
ws.close()
