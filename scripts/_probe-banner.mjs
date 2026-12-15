const list = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = list.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify({armor: document.documentElement.innerHTML.includes('装甲'), rev: document.documentElement.innerHTML.includes('逆向研究'), htmlLen: document.documentElement.innerHTML.length})`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
