// 找到页面里承载消息的节点，打印其祖先链与可见性
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const leafs = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && (e.textContent || '').includes('键盘记录器'))
  const first = leafs[0]
  if (!first) return { none: true, iframes: document.querySelectorAll('iframe').length }
  const chain = []
  let n = first
  for (let i = 0; i < 6 && n; i++) { chain.push(n.tagName + '.' + String(n.className).slice(0, 40)); n = n.parentElement }
  const r = first.getBoundingClientRect()
  return { chain, rect: [r.left, r.top, r.width, r.height], iframes: document.querySelectorAll('iframe').length }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
