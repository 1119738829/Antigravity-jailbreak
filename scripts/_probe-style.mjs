// 检查新样式：角标透明绿/发光/小点，水印存在且够大
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const b = document.getElementById('agarmor-badge')
  const w = document.getElementById('agarmor-watermark')
  const bs = b ? getComputedStyle(b) : null
  const ws2 = w ? getComputedStyle(w) : null
  const dot = b && b.querySelector('.ag-dot')
  return {
    badge: b ? { bg: bs.backgroundColor, blur: bs.backdropFilter, border: bs.borderColor, textShadow: bs.textShadow, dot: !!dot, dotAnim: dot && getComputedStyle(dot).animationName } : null,
    watermark: w ? { exists: true, text: w.textContent, fontSize: ws2.fontSize, opacity: ws2.opacity, color: ws2.color, blend: ws2.mixBlendMode, pe: ws2.pointerEvents, z: ws2.zIndex } : { exists: false },
  }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
