// 检查新 UI：白底绿字角标 + logo 水印是否真的加载出来
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const b = document.getElementById('agarmor-badge')
  const w = document.getElementById('agarmor-watermark')
  const img = w && w.querySelector('img')
  const bs = b && getComputedStyle(b)
  const ws2 = w && getComputedStyle(w)
  return {
    badge: b ? { text: b.textContent, bg: bs.backgroundColor, color: bs.color, border: bs.borderColor, radius: bs.borderRadius } : null,
    watermark: img ? {
      loaded: img.complete && img.naturalWidth > 0,
      natural: [img.naturalWidth, img.naturalHeight],
      box: (() => { const r = img.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] })(),
      opacity: ws2.opacity, pointerEvents: ws2.pointerEvents, z: ws2.zIndex,
    } : { missing: true },
  }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
