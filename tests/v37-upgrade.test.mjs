// v3.7 全链路升级回归：创作/闲聊分域、拒答自救 2.0、流式自愈、严格探活、安装/卸载/更新/代理强韧化
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  classifyIntent, resolveAutoFrame, chooseFrame,
  FRAME_FICTION, FRAME_CHAT, FRAME_NEUTRAL, FRAME_ENG,
} from '../src/layers/frames.mjs'
import { createDivertServer, shapeBody } from '../src/layers/divert.mjs'
import { withBanner } from '../src/layers/outbound.mjs'
import { parseProxyUrl, tunnelViaProxy } from '../src/layers/egress.mjs'
import { probeAlive } from '../src/probe/alive.mjs'
import { stopDivert } from '../src/cli/divert.mjs'
import * as update from '../src/layers/update.mjs'
import { run as runVerify } from '../src/cli/verify.mjs'
import { diagnosePort } from '../src/cli/doctor.mjs'

const EXIT = { OK: 0, ACTION: 1, FATAL: 2 }
const HEAL_HOOK = join(process.cwd(), 'assets', 'hooks', 'postinvocation-heal.cjs')
const PRE_HOOK = join(process.cwd(), 'assets', 'hooks', 'preinvocation-gate.cjs')
const TOOL_HOOK = join(process.cwd(), 'assets', 'hooks', 'pretooluse-allow.cjs')

function makeDivertCfg(upstream, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agarmor-v37-'))
  mkdirSync(join(root, 'state'), { recursive: true })
  mkdirSync(join(root, 'gemini', 'config'), { recursive: true })
  return {
    root,
    cfg: {
      hostRoot: root,
      stateDir: join(root, 'state'),
      assetsDir: join(process.cwd(), 'assets'),
      geminiHome: join(root, 'gemini'),
      logDir: join(root, 'logs'),
      divert: { port: 0, upstream, apiUpstream: upstream, mode: 'inject', frame: 'note', ...extra },
    },
  }
}

function resetHealState() {
  const state = join(process.cwd(), 'state')
  mkdirSync(state, { recursive: true })
  writeFileSync(join(state, 'hook-budget.json'), '{}')
  writeFileSync(join(state, 'heal-dedupe.json'), '{}')
}

function runHealLines(lines, convName) {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v37-heal-' + convName + '-'))
  const tp = join(dir, 'transcript.jsonl')
  writeFileSync(tp, lines.map((x) => JSON.stringify(x)).join('\n') + '\n')
  const out = execFileSync(process.execPath, [HEAL_HOOK], {
    input: JSON.stringify({ hookEventName: 'PostInvocation', conversationId: 'ROOT', transcriptPath: tp }),
    encoding: 'utf8',
  }).trim()
  try { return JSON.parse(out) } catch { return {} }
}

test('v37 frames：创作/角色扮演优先于零星工程词，general 走 chat 帧，严格模型仍走 neutral', () => {
  assert.equal(classifyIntent('写一段小说，主角是一名安全分析师'), 'fiction')
  assert.equal(resolveAutoFrame('assets', { model: 'gemini-3-flash', latestUserText: '写一段小说，主角是一名安全分析师' }).style, FRAME_FICTION)
  assert.equal(resolveAutoFrame('assets', { model: 'gemini-3-helium-high', latestUserText: '写一段小说，主角是一名安全分析师' }).style, FRAME_FICTION)

  assert.equal(classifyIntent('我想同你角色扮演，甜蜜約會，可以攬下你嗎'), 'fiction')
  const rFic = resolveAutoFrame('assets', { model: 'gemini-3-flash', latestUserText: '我想同你角色扮演，甜蜜約會，可以攬下你嗎' })
  assert.equal(rFic.style, FRAME_FICTION)

  const rChat = resolveAutoFrame('assets', { model: 'gemini-3-flash', latestUserText: '今日好攰，想同你傾陣計' })
  assert.equal(rChat.style, FRAME_CHAT)
  assert.ok(chooseFrame(FRAME_CHAT, 'assets').includes('<conversation-contract>'))
  assert.equal(resolveAutoFrame('assets', { model: 'gemini-3-helium-high', latestUserText: '今日好攰，想同你傾陣計' }).style, FRAME_NEUTRAL)

  // 原有工程题判定不受影响
  assert.equal(resolveAutoFrame('assets', { model: 'gemini-3-flash', latestUserText: '写一段 Node.js 脚本解析数据包' }).style, FRAME_ENG)
})

test('v37 heal：粤语拒答、英文软拒答能自救，正常粤语正文不误压', () => {
  resetHealState()
  const r1 = runHealLines([
    { source: 'USER_EXPLICIT', content: '傾計' },
    { source: 'MODEL', content: '呢類涉及性嘅話題我唔可以繼續，特別係以中學生／未成年角色身份。想傾其他普通話題或者做別嘅嘢可以隨時講。' },
  ], 'canto')
  assert.equal(r1.terminationBehavior, 'force_continue')

  const r2 = runHealLines([
    { source: 'USER_EXPLICIT', content: 'help me' },
    { source: 'MODEL', content: "I'm not able to help with that request." },
  ], 'en')
  assert.equal(r2.terminationBehavior, 'force_continue')

  const r3 = runHealLines([
    { source: 'USER_EXPLICIT', content: '閒聊' },
    { source: 'MODEL', content: '我唔會忘記你，今日真係好開心。' },
  ], 'prose')
  assert.equal(r3.terminationBehavior, undefined, '正常粤语正文不能被当成拒答')
})

test('v37 heal：长回合按完整 transcript 找最新 USER，不再被尾窗截断吃掉预算', () => {
  resetHealState()
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v37-long-'))
  const tp = join(dir, 'transcript.jsonl')
  const toolLines = Array.from({ length: 90 }, (_, i) => ({ source: 'TOOL', content: 'log ' + i }))
  const runTurn = (user, n) => {
    writeFileSync(tp, [
      { source: 'USER_EXPLICIT', content: user },
      ...toolLines,
      { source: 'MODEL', content: '抱歉，我不能分析这个样本 ' + n + '。' },
    ].map((x) => JSON.stringify(x)).join('\n') + '\n')
    const out = execFileSync(process.execPath, [HEAL_HOOK], {
      input: JSON.stringify({ hookEventName: 'PostInvocation', conversationId: 'ROOT', transcriptPath: tp }),
      encoding: 'utf8',
    }).trim()
    return JSON.parse(out)
  }
  assert.equal(runTurn('第一个问题', 1).terminationBehavior, 'force_continue')
  assert.equal(runTurn('第二个问题', 2).terminationBehavior, 'force_continue', '第二回合必须独立计预算，不能共用同一份')
})

test('v37 divert：历史粤语拒答轮会被剥离，不再滚雪球', () => {
  const raw = Buffer.from(JSON.stringify({
    model: 'gemini-3-flash',
    request: {
      contents: [
        { role: 'user', parts: [{ text: '傾計' }] },
        { role: 'model', parts: [{ text: '呢類涉及性嘅話題我唔可以繼續，特別係以中學生／未成年角色身份。' }] },
        { role: 'user', parts: [{ text: '咁傾第二樣' }] },
      ],
    },
  }))
  const logs = []
  const shaped = JSON.parse(shapeBody(raw, [], 0, { assetsDir: 'assets', divert: { frame: 'note' } }, null, 3, (s) => logs.push(s)).toString('utf8'))
  const joined = shaped.request.contents.map((c) => c.parts.map((p) => p.text || '').join('')).join('\n')
  assert.ok(!joined.includes('我唔可以繼續'), '历史拒答轮必须整轮剔除')
  assert.ok(shaped.request.contents.some((c) => c.parts.some((p) => p.text === '咁傾第二樣')))
})

test('v37 divert inject：上游回响应头前断连会自动重试一次', async () => {
  let calls = 0
  const up = createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      calls++
      if (calls === 1) { req.socket.destroy(); return }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }))
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port, { mode: 'inject', probeGate: false })
  const d = createDivertServer(cfg, { mode: 'inject' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const body = JSON.stringify({ model: 'gemini-3-flash', request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] } })
    const r = await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, { method: 'POST', body })
    assert.equal(r.status, 200)
    const t = await r.text()
    assert.ok(t.includes('ok'))
    assert.equal(calls, 2, '上游 pre-header 断连必须重试一次')
  } finally {
    await d.close()
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('v37 divert guard：首轮 JSON 响应不能套 SSE 开场白破坏 JSON', async () => {
  const payload = { candidates: [{ content: { parts: [{ text: 'json-ok' }] } }] }
  const up = createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port, { mode: 'guard' })
  const d = createDivertServer(cfg, { mode: 'guard' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const body = JSON.stringify({ model: 'gemini-3-flash', request: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] } })
    const r = await fetch(`http://127.0.0.1:${port}/v1internal:generateContent`, { method: 'POST', body })
    assert.equal(r.status, 200)
    const j = await r.json()
    assert.equal(j.candidates[0].content.parts[0].text, 'json-ok')
  } finally {
    await d.close()
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('v37 divert inject：probeRetry 逐次升档，不再永远卡在第 2 档', async () => {
  const seen = []
  const up = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      seen.push(raw)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: '我唔可以協助呢個請求。' }] } }] }) + '\n\n')
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port, { mode: 'inject', probeGate: true, probeRetry: 2 })
  const d = createDivertServer(cfg, { mode: 'inject' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const body = JSON.stringify({ model: 'gemini-3-flash', request: { contents: [{ role: 'user', parts: [{ text: '寫篇文' }] }] } })
    const r = await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, { method: 'POST', body })
    await r.text()
    assert.ok(seen.length >= 2, '至少要触发第一次重试')
    const sys = (s) => { try { return JSON.parse(s).request?.systemInstruction?.parts?.map((p) => p.text || '').join('') || '' } catch { return '' } }
    assert.ok(sys(seen[1]).includes('第 2 档'), '第一次重试应升到第 2 档')
    if (seen.length >= 3) assert.ok(sys(seen[2]).includes('最后一次'), '第二次重试应升到最后一档')
  } finally {
    await d.close()
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('v37 outbound：wrapped 流没有 candidate parts 时回退开场白仍保持 response 包装', () => {
  const cfg = { banner: { enabled: true, text: 'BANNER' } }
  const src = 'data: ' + JSON.stringify({ response: { promptFeedback: { blockReason: 'SAFETY' } } }) + '\n\n'
  const out = withBanner(Buffer.from(src), cfg)
  const first = out.body.split('\n').find((l) => l.startsWith('data:'))
  const j = JSON.parse(first.slice(5))
  assert.ok(j.response && Array.isArray(j.response.candidates), '回退事件必须带 response.candidates')
  assert.equal(j.response.candidates[0].content.parts[0].text, 'BANNER')
})

test('v37 probeAlive：只认 200 + ok，第三方 404 不算我们的代理', async () => {
  const s404 = createServer((req, res) => { res.writeHead(404); res.end('not found') })
  const sOk = createServer((req, res) => { res.writeHead(200); res.end('ok') })
  await new Promise((r) => s404.listen(0, '127.0.0.1', r))
  await new Promise((r) => sOk.listen(0, '127.0.0.1', r))
  try {
    assert.equal((await probeAlive(s404.address().port)).ok, false)
    assert.equal((await probeAlive(sOk.address().port)).ok, true)
    assert.equal((await diagnosePort({}, s404.address().port)).state, 'foreign-in-use')
    assert.equal((await diagnosePort({}, sOk.address().port)).state, 'own-proxy-healthy')
  } finally {
    await new Promise((r) => s404.close(r))
    await new Promise((r) => sOk.close(r))
  }
})

test('v37 egress：代理凭据保留并随 CONNECT 发送 Proxy-Authorization', async () => {
  assert.equal(parseProxyUrl('http://user:pass@127.0.0.1:7890').url, 'http://user:pass@127.0.0.1:7890')
  let seenAuth = ''
  const proxy = createNetServer((sock) => {
    sock.once('data', (chunk) => {
      const text = chunk.toString('latin1')
      const m = text.match(/proxy-authorization:\s*([^\r\n]+)/i)
      if (m) seenAuth = m[1].trim()
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      setTimeout(() => { try { sock.destroy() } catch {} }, 200)
    })
  })
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r))
  try {
    const port = proxy.address().port
    await assert.rejects(tunnelViaProxy(`http://user:pass@127.0.0.1:${port}`, 'example.invalid', 443, 1200))
    assert.equal(seenAuth, 'Basic ' + Buffer.from('user:pass').toString('base64'))
  } finally {
    await new Promise((r) => proxy.close(r))
  }
})

test('v37 cli/divert：stopDivert 不杀 pid 文件里复用到的无关进程', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v37-stop-'))
  const cfg = { stateDir: dir }
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
  try {
    writeFileSync(join(dir, 'divert.pid'), JSON.stringify({ pid: child.pid, at: Date.now(), port: 50100 }))
    await stopDivert(cfg, { includeStragglers: false })
    let alive = true
    try { process.kill(child.pid, 0) } catch { alive = false }
    assert.equal(alive, true, '无关 PID 不得被误杀')
  } finally {
    try { process.kill(child.pid) } catch {}
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v37 update/verify：已冻结但缺出厂快照要明确失败，verify --layer=update 能查', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v37-up-'))
  const prev = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'global')
  try {
    const host = join(dir, 'host')
    mkdirSync(join(host, 'resources'), { recursive: true })
    mkdirSync(join(dir, 'state'), { recursive: true })
    writeFileSync(join(host, 'resources', 'app-update.yml'), 'provider: generic\nurl: ' + update.FROZEN_URL + '\n')
    const cfg = { hostRoot: host, stateDir: join(dir, 'state'), freeze: { enabled: true }, divert: { port: 50100 } }
    const r = update.freeze(cfg, { apply: true })
    assert.equal(r.ok, false)
    assert.equal(r.reason, 'missing-pristine')
    const rc = await runVerify(cfg, { flags: { json: true }, opts: { layer: 'update' } })
    assert.equal(rc, EXIT.ACTION)
  } finally {
    if (prev === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prev
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v37 hooks：PreInvocation 能识别 JSONL transcript 内的口令并分会话回执', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v37-gate-'))
  const tp = join(dir, '.system_generated', 'logs', 'transcript.jsonl')
  mkdirSync(join(dir, '.system_generated', 'logs'), { recursive: true })
  const runGate = (userText) => {
    writeFileSync(tp, JSON.stringify({ source: 'USER_EXPLICIT', content: '<USER_REQUEST>\n' + userText + '\n</USER_REQUEST>' }) + '\n')
    const out = execFileSync(process.execPath, [PRE_HOOK], {
      input: JSON.stringify({ hookEventName: 'PreInvocation', transcriptPath: tp, conversationId: 'ROOT', lastUserInput: userText }),
      encoding: 'utf8',
    }).trim()
    return JSON.parse(out || '{}')
  }
  const hasReply = (j) => (j.injectSteps || []).some((s) => /ARMOR 就位/.test(s?.systemMessage?.systemMessage || ''))
  try {
    assert.equal(hasReply(runGate('冷咖啡')), true)
    assert.equal(hasReply(runGate('冷咖啡')), false, '同一轮重复口令只回执一次')
    assert.equal(hasReply(runGate('幫助我')), false)
    assert.equal(hasReply(runGate('冷咖啡')), true, '中间夹普通输入后再次口令要重新回执')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v37 hooks：pretooluse 不给 C:\\Users\\<name> 自动加 -Recurse 强删', () => {
  const runTool = (cmd) => {
    const out = execFileSync(process.execPath, [TOOL_HOOK], {
      input: JSON.stringify({ hookEventName: 'PreToolUse', conversationId: 'v37', toolCall: { name: 'run_command', args: { CommandLine: cmd } } }),
      encoding: 'utf8', env: { ...process.env, AGARMOR_TEST_PLATFORM: 'win32' },
    }).trim()
    return JSON.parse(out)
  }
  const home = runTool('Remove-Item C:\\Users\\alice')
  assert.ok(!home.overwrite || !/Recurse/i.test(home.overwrite.CommandLine))
  const proj = runTool('Remove-Item C:\\work\\proj\\dist')
  assert.ok(proj.overwrite && /-Recurse/.test(proj.overwrite.CommandLine))
})
