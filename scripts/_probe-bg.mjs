// 找出应用自带的"背景"元素：大尺寸且有 background-image / <img> / 渐变
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const out = []
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    const bg = cs.backgroundImage
    const r = el.getBoundingClientRect()
    const hasBgImg = bg && bg !== 'none'
    const isImg = el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS'
    if (!hasBgImg && !isImg) continue
    if (r.width < 300 || r.height < 200) continue
    out.push({
      tag: el.tagName, id: el.id || '', cls: String(el.className).slice(0, 70),
      w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top),
      bg: hasBgImg ? bg.slice(0, 90) : '', src: el.getAttribute && (el.getAttribute('src') || '').slice(0, 70),
    })
  }
  return out.slice(0, 14)
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
