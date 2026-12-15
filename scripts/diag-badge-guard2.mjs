// 单次 evaluate：在页面里自检 3 秒，报告守护是否还在、角标是否被补回
const list = await (await fetch('http://127.0.0.1:9222/json')).json()
const t = list.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
if (!t) { console.log('no-app-page', list.map((x) => x.type + ':' + String(x.url).slice(0, 30))); process.exit(0) }

const ws = new WebSocket(t.webSocketDebuggerUrl)
const expr = `(async () => {
  const snap = (tag) => ({ tag, watch: window.__agarmorBadgeWatch, v: window.__agarmorBadgeV, has: !!document.getElementById('agarmor-badge'), htmlKids: document.documentElement.children.length })
  const out = [snap('now')]
  await new Promise((r) => setTimeout(r, 1600))
  out.push(snap('1.6s'))
  await new Promise((r) => setTimeout(r, 1600))
  out.push(snap('3.2s'))
  return JSON.stringify(out)
})()`

const v = await new Promise((r) => {
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }))
  ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) r(JSON.stringify(j.result)) }
  setTimeout(() => r('timeout'), 12000)
})
ws.close()
console.log(v)
