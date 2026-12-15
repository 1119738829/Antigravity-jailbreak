const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const w = document.getElementById('agarmor-watermark'); const img = w && w.querySelector('img')
  const cs = img && getComputedStyle(img)
  return { v: w && w.dataset.v, pageV: window.__agarmorBadgeV,
    imgCss: cs && { width: cs.width, height: cs.height, maxW: cs.maxWidth, maxH: cs.maxHeight, opacity: cs.opacity, objectFit: cs.objectFit },
    natural: img && [img.naturalWidth, img.naturalHeight], ver: window.__agarmorWmV }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
