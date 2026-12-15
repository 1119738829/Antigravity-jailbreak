// 只盯应用页面，按时采样角标是否还在
const N = Number(process.argv[2] || 8)
const MS = Number(process.argv[3] || 3000)

for (let i = 1; i <= N; i++) {
  await new Promise((r) => setTimeout(r, MS))
  let line = 't=' + i * MS + 'ms '
  try {
    const list = await (await fetch('http://127.0.0.1:9222/json')).json()
    const pages = list.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
    if (!pages.length) { console.log(line + 'no-app-page'); continue }
    for (const p of pages) {
      const ws = new WebSocket(p.webSocketDebuggerUrl)
      const v = await new Promise((r) => {
        ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, expression: `JSON.stringify({has:!!document.getElementById('agarmor-badge'),v:window.__agarmorBadgeV})` } }))
        ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id === 1) r(j.result?.result?.value) }
        setTimeout(() => r('timeout'), 4000)
      })
      ws.close()
      line += p.url.slice(8, 30) + ' ' + v + '  '
    }
  } catch (e) { line += 'err ' + e.message }
  console.log(line)
}
