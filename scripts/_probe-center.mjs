// 看窗口正中到底被谁盖着（打印每层的背景色与尺寸）
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const els = document.elementsFromPoint(innerWidth / 2, innerHeight / 2)
  return els.slice(0, 10).map((el) => {
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect()
    return { tag: el.tagName, id: el.id || '', cls: String(el.className).slice(0, 40),
      bg: cs.backgroundColor, w: Math.round(r.width), h: Math.round(r.height),
      flag: el.dataset.agarmorBg || '' }
  })
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
