// 点开模型菜单并 dump 可点的项（调试用）
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const pages = l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const p = pages[pages.length - 1]
const ws = new WebSocket(p.webSocketDebuggerUrl)
const pending = new Map(); let id = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (m, pa) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pa })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value

await ev(`(() => {
  const el = [...document.querySelectorAll('button,[role="button"],[role="combobox"]')]
    .find((x) => /Gemini|Claude/i.test(x.textContent || ''))
  if (el) el.click()
})()`)
await new Promise((r) => setTimeout(r, 1500))

const dump = await ev(`JSON.stringify((() => {
  const out = []
  for (const el of document.querySelectorAll('*')) {
    const t = String(el.textContent || '').trim()
    if (!t || t.length > 60) continue
    if (!/Claude|Carbon|Hydrogen|Orchestrator|Neon/i.test(t)) continue
    if (el.children.length > 1) continue
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const clickable = el.closest('[role="menuitem"],[role="option"],button,[tabindex]')
    out.push({ t: t.slice(0, 40), tag: el.tagName, cls: String(el.className).slice(0, 24), clickable: clickable ? clickable.tagName + '.' + String(clickable.className).slice(0, 20) : '', y: Math.round(r.top) })
  }
  return out.slice(0, 25)
})())`)
console.log(dump)
ws.close()
