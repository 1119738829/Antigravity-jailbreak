const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const els = document.elementsFromPoint(858, 430).map((e) => e.id || (e.tagName + '.' + String(e.className).slice(0, 30)))
  const w = document.getElementById('agarmor-watermark')
  const cs = w && getComputedStyle(w)
  return { stack: els.slice(0, 8), op: cs && cs.opacity, n: document.querySelectorAll('#agarmor-watermark').length, bg: cs && cs.backgroundColor }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
