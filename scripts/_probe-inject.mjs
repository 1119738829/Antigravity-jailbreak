import { BADGE_JS } from '../src/layers/badge.mjs'
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
const send = (id, method, params) => new Promise((res) => { const h = (m) => { const j = JSON.parse(m.data); if (j.id === id) { ws.removeEventListener('message', h); res(j) } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id, method, params })) })
// 先删掉旧水印，强制重建
await send(1, 'Runtime.evaluate', { expression: `(() => { const w = document.getElementById('agarmor-watermark'); if (w) w.remove(); window.__agarmorBadgeV = 0; return 'cleared' })()`, returnByValue: true })
const r = await send(2, 'Runtime.evaluate', { expression: BADGE_JS, returnByValue: true })
console.log('exception:', JSON.stringify(r.result.exceptionDetails || null).slice(0, 400))
const s = await send(3, 'Runtime.evaluate', { expression: `JSON.stringify((() => { const w = document.getElementById('agarmor-watermark'); return { exists: !!w, v: w && w.dataset.v, kids: w ? [...w.children].map(c => c.tagName) : null } })())`, returnByValue: true })
console.log('state:', s.result.result.value)
ws.close()
