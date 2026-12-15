// 找应用自带的装饰 logo（灰白色那个 A 标记）
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const out = []
  for (const el of document.querySelectorAll('svg, img, canvas')) {
    if (el.closest('#agarmor-watermark') || el.closest('#agarmor-badge')) continue
    const r = el.getBoundingClientRect()
    if (r.width < 80 || r.height < 80) continue
    const cs = getComputedStyle(el)
    out.push({ tag: el.tagName, w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top),
      op: cs.opacity, cls: String(el.getAttribute('class') || '').slice(0, 50), parent: String(el.parentElement && el.parentElement.className).slice(0, 50) })
  }
  return out.slice(0, 10)
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
