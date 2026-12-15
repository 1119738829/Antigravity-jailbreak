// 选择模型：先点当前模型按钮开菜单，再点目标项
// 用法: node scripts/pick-model.mjs "Claude Sonnet 5.5"
const want = process.argv[2]
if (!want) { console.log('用法: node scripts/pick-model.mjs "<模型名>"'); process.exit(1) }
const l = await (await fetch('http://127.0.0.1:9222/json')).json()
const pages = l.filter((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
const p = pages[pages.length - 1]
const ws = new WebSocket(p.webSocketDebuggerUrl)
const pending = new Map(); let id = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (m, pa) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: pa })) })
await new Promise((r) => { ws.onopen = r })
const ev = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 开菜单：模型名在 span 里，父级 button 才是可点的。已经开着就别再点（会 toggle 关掉）
const opened = await ev(`(() => {
  if (document.querySelectorAll('.agy-overlay-item').length > 0) return 'already-open'
  const span = [...document.querySelectorAll('span')]
    .find((s) => /Gemini 4 .*(Medium|High)|Claude .*(Medium|High)/.test(String(s.textContent || '')))
  const btn = span && span.closest('button')
  if (!btn) return 'no-button'
  btn.click()
  return 'opened'
})()`)
await sleep(1300)

const hit = await ev(`(() => {
  const items = [...document.querySelectorAll('.agy-overlay-item')]
  const want = ${JSON.stringify(want)}
  // 菜单项文本可能是 "Gemini 4 NeonMediumNew"（没有空格），所以先精确、再退化成前缀
  const loose = want.replace(/\\s*(Medium|High|Low)$/i, '')
  const item = items.find((el) => String(el.textContent || '').includes(want)) ||
    items.find((el) => String(el.textContent || '').includes(loose))
  if (!item) return 'not-found'
  item.click()
  return String(item.textContent).trim().slice(0, 50)
})()`)
await sleep(1200)

const now = await ev(`(() => {
  const span = [...document.querySelectorAll('span')]
    .find((s) => /Gemini 4 .*(Medium|High)|Claude .*(Medium|High)/.test(String(s.textContent || '')))
  return span ? String(span.textContent).trim().slice(0, 50) : 'unknown'
})()`)
console.log('开菜单:', opened, '| 点击:', hit, '| 现在:', now)
ws.close()
process.exit(hit === 'not-found' ? 1 : 0)
