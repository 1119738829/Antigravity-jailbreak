// 页面现状速查：有哪些页面、输入框在不在、正文多长
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const pages = l.filter((x) => x.type === 'page')
console.log('pages:', pages.length)
for (const p of pages) console.log(' -', String(p.url).slice(0, 90))
const app = pages.find((x) => /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
if (!app) { console.log('no app page'); process.exit(0) }
const ws = new WebSocket(app.webSocketDebuggerUrl)
const expr = `JSON.stringify({
  ce: document.querySelectorAll('[contenteditable="true"]').length,
  tb: document.querySelectorAll('[role="textbox"]').length,
  ta: document.querySelectorAll('textarea').length,
  bodyLen: document.body.innerText.length,
  htmlLen: document.documentElement.innerHTML.length,
  hasBadge: !!document.getElementById('agarmor-badge'),
  hasWatermark: !!document.getElementById('agarmor-watermark')
})`
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } }))
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) { console.log('state:', j.result.result.value); ws.close() } }
setTimeout(() => { console.log('timeout'); process.exit(0) }, 6000)
