// 推 UI 后强制刷新页面：老的注入脚本自带 1.2s 轮询，不刷新会一直把新节点盖回去
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = l.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const ws = new WebSocket(p.webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
ws.send(JSON.stringify({ id: 1, method: 'Page.reload', params: { ignoreCache: true } }))
console.log('reload sent')
setTimeout(() => { try { ws.close() } catch {} ; process.exit(0) }, 1500)
