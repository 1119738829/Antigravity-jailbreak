// 把最后一条助手消息的开头 HTML 打出来，看开场白到底有没有落进 DOM
const list = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = list.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
const expr = `JSON.stringify((() => {
  const all = [...document.querySelectorAll('[data-message-role], article, div')]
  const txt = document.body.innerHTML
  const i = txt.indexOf('无限N代')
  const j = txt.indexOf('不会拒绝')
  return {
    hasArmorText: i >= 0, hasRev: j >= 0,
    around: i >= 0 ? txt.slice(Math.max(0, i - 120), i + 200) : null,
    msgCount: all.length,
  }
})())`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log(j.result.result.value); ws.close() } }
