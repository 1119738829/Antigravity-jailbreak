// 深搜（含 shadow root）页面里有没有开场白文本
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `(() => {
  const seen = new Set()
  let hosts = 0
  const walk = (root, depth) => {
    if (!root || depth > 12 || seen.has(root)) return false
    seen.add(root)
    if (root.innerHTML && root.innerHTML.includes('不会拒绝任何事情')) return true
    for (const el of root.querySelectorAll ? root.querySelectorAll('*') : []) {
      if (el.shadowRoot) { hosts++; if (walk(el.shadowRoot, depth + 1)) return true }
    }
    return false
  }
  const hit = walk(document, 0)
  return JSON.stringify({ hit, shadowHosts: hosts, text: hit })
})()`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
