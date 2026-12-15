const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const st = document.getElementById('agarmor-badge-style')
  const css = st ? st.textContent : ''
  const i = css.indexOf('#agarmor-watermark')
  return { len: css.length, tail: css.slice(i), sheets: [...document.styleSheets].map(s => { try { return s.cssRules.length } catch(e) { return 'x' } }).slice(-3) }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
