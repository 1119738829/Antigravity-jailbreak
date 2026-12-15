// 模型菜单开合 + 打印所有项（含分组行），供选型与排障
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const pages = l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const p = pages[pages.length - 1]
const ws = new WebSocket(p.webSocketDebuggerUrl)
const pending = new Map(); let id = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (m, pa) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pa })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const opened = await ev(`(() => {
  if (document.querySelectorAll('.agy-overlay-item').length > 0) return 'already-open'
  const span = [...document.querySelectorAll('span')].find((s) => /Gemini 4|Claude/.test(String(s.textContent || '')))
  const btn = span && span.closest('button')
  if (!btn) return 'no-button'
  btn.click(); return 'opened'
})()`)
await sleep(1400)
const items = await ev(`JSON.stringify([...document.querySelectorAll('.agy-overlay-item')].map((el) => ({ t: (el.textContent || '').trim().slice(0, 70), enabled: !el.getAttribute('aria-disabled') })))`)
console.log('menu:', opened)
for (const it of JSON.parse(items)) console.log((it.enabled ? '  ● ' : '  ○ '), it.t)
ws.close()
