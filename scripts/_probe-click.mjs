// 验证点击角标会打开 O站（拦截 window.open 记录调用参数）
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
const send = (id, expression) => new Promise((res) => {
  const h = (m) => { const j = JSON.parse(m.data); if (j.id === id) { ws.removeEventListener('message', h); res(j.result?.result?.value) } }
  ws.addEventListener('message', h)
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
})
await send(1, `(() => { window.__agOpened = null; const o = window.open; window.open = (...a) => { window.__agOpened = a; return null }; return 'hooked' })()`)
const clicked = await send(2, `(() => { const b = document.getElementById('agarmor-badge'); if (!b) return 'no-badge'; b.click(); return 'clicked' })()`)
const opened = await send(3, `JSON.stringify(window.__agOpened)`)
console.log('click:', clicked, '| window.open 参数:', opened)
ws.close()
