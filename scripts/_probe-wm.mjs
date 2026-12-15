const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => { const w = document.getElementById('agarmor-watermark'); if (!w) return { none: true }; const r = w.getBoundingClientRect(); const cs = getComputedStyle(w); const sp = w.firstElementChild; const sr = sp && sp.getBoundingClientRect(); return { rect: [r.left, r.top, r.width, r.height], span: sr && [sr.left, sr.top, sr.width, sr.height], op: cs.opacity, disp: cs.display, vis: cs.visibility, color: cs.color, blend: cs.mixBlendMode, z: cs.zIndex } })())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
