const wantText = process.argv[2] || ''
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const page = l.filter((x) => x.type === 'page' && String(x.url).includes('onboarding')).pop() || l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url))).pop()
if (!page) { console.log('no page'); process.exit(1) }
const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map(); let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (meth, par) => new Promise((r) => { const i = ++idc; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: meth, params: par })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
const btns = JSON.parse(await ev(`(function(){const out=[];for(const el of document.querySelectorAll('button,a,[role=button]')){const t=(el.innerText||'').trim();if(!t)continue;const r=el.getBoundingClientRect();out.push({t:t.slice(0,50),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)})}return JSON.stringify(out)})()`))
for (const b of btns) console.log('BTN:', b.t)
const hit = wantText && btns.find((b) => b.t.toLowerCase().includes(wantText.toLowerCase()))
if (hit) {
  console.log('CLICK:', hit.t)
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: hit.x, y: hit.y, button: 'left', clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hit.x, y: hit.y, button: 'left', clickCount: 1 })
}
ws.close()