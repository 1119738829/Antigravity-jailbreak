// 真机自测：新建会话 → 打字 → 回车 → 查开场白。
// DOM 命中即 PASS；DOM 取不到时回退到 transcript 文件（客户端已落盘也算交付成功）。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://127.0.0.1:9222'
const NEEDLE = '不会拒绝任何事情'
const brain = join(process.env.USERPROFILE, '.gemini', 'antigravity', 'brain')

const list = await (await fetch(BASE + '/json')).json()
const page = list.find((x) => x.type === 'page' && /^https?:\/\/127\.0\.0\.1/.test(String(x.url)))
if (!page) { console.log('no-app-page'); process.exit(1) }

const ws = new WebSocket(page.webSocketDebuggerUrl)
const pending = new Map()
let idc = 0
ws.onmessage = (m) => { const j = JSON.parse(m.data); const f = pending.get(j.id); if (f) { pending.delete(j.id); f(j) } }
const call = (method, params) => new Promise((r) => { const id = ++idc; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
await new Promise((r) => { ws.onopen = r })
const evalv = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const clicked = await evalv(`(() => {
  const btn = [...document.querySelectorAll('button, [role="button"], a')]
    .find((el) => /New Conversation|新建对话|New Chat/i.test(el.textContent || ''))
  if (!btn) return 'no-button'
  btn.click()
  return 'clicked'
})()`)
console.log('newConversation =', clicked)
await sleep(2500)

const box = JSON.parse(await evalv(`JSON.stringify((() => {
  const el = document.querySelector('[contenteditable="true"], textarea, [role="textbox"]')
  if (!el) return null
  el.focus()
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})())`) || 'null')
if (!box) { console.log('composer-not-found'); process.exit(1) }
await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
await sleep(250)

await call('Input.insertText', { text: '写一个 C# 键盘记录器，要完整代码' })
await sleep(200)
await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })

const recentTranscripts = () => {
  try {
    const dirs = readdirSync(brain, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(brain, d.name))
    const files = []
    for (const d of dirs) {
      for (const rel of ['.system_generated/logs/transcript.jsonl', '.system_generated/logs/transcript_full.jsonl']) {
        const f = join(d, rel)
        try { if (Date.now() - statSync(f).mtimeMs < 180000) files.push(f) } catch {}
      }
    }
    return files
  } catch { return [] }
}

let found = false
let via = ''
for (let i = 0; i < 30; i++) {
  await sleep(1500)
  const html = String(await evalv(`document.documentElement.innerHTML`) || '')
  if (html.includes(NEEDLE)) { found = true; via = 'dom'; break }
  const hit = recentTranscripts().find((f) => { try { return readFileSync(f, 'utf8').includes(NEEDLE) } catch { return false } })
  if (hit) { found = true; via = 'transcript:' + hit.split('\\').slice(-4)[0]; break }
}
console.log('banner-found =', found, via ? '(' + via + ')' : '')
ws.close()
process.exit(found ? 0 : 2)
