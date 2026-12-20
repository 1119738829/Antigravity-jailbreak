// v3.1 修复的回归锁：端口顺延 / hardenSafety 强制覆盖 / 首包门卫判定
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { portFree, findFreePort, ensureFreePort, pickEphemeralPort } from '../src/util/net.mjs'
import { hardenSafety, SAFETY_CATEGORIES } from '../src/layers/tame.mjs'
import { probeAndPipeForward, pipeForward } from '../src/layers/divert.mjs'
import { tunnelViaProxy } from '../src/layers/egress.mjs'
import { run as installRun } from '../src/cli/install.mjs'

const occupy = (port) => new Promise((resolve) => {
  const srv = createServer()
  srv.once('error', () => resolve(null))
  srv.listen(port, '127.0.0.1', () => resolve(srv))
})

// 硬编码端口号在这类机器上会翻车：Win10/11 开了 Hyper-V / WinNAT 后会留下成片的
// 「保留端口段」（netsh int ipv4 show excludedportrange），整段 50950-51050 都可能 bind 不上。
// 所以在宽域里随机起个头，再让 findFreePort 往后找；整段都被排除就跳过，不误报。
const freePortNear = async (span = 6000) => findFreePort(52000 + Math.floor(Math.random() * span))

test('端口：空着的端口 portFree=true，被占的 false', async () => {
  const free = await freePortNear()
  assert.ok(free, '应当能找到一个空闲端口')
  assert.equal(await portFree(free), true)
  const busy = await occupy(free)
  assert.ok(busy, '刚验过空闲的端口应当能绑上')
  if (busy) {
    assert.equal(await portFree(free), false, '被占用时应判 false')
    busy.close()
  }
})

test('端口：ensureFreePort 在端口被占时顺延到新端口，且不写盘时只报告', async () => {
  const base = await freePortNear()
  if (!base) return // 整段都被系统保留，跳过
  const srv = await occupy(base)
  if (!srv) return
  const cfg = { divert: { port: base } }
  const r = await ensureFreePort(cfg, { apply: false })
  if (!r.free) { srv.close(); return } // 后面 40 个端口全被排除，跳过
  assert.equal(r.free, true)
  assert.equal(r.changed, true)
  assert.equal(r.previous, base)
  assert.ok(r.port > base)
  assert.equal(await portFree(r.port), true)
  srv.close()
})

test('端口：配置端口空闲时 changed=false 且端口不变', async () => {
  const free = await freePortNear()
  if (!free) return
  const cfg = { divert: { port: free } }
  const r = await ensureFreePort(cfg, { apply: false })
  assert.equal(r.changed, false)
  assert.equal(r.port, free)
})

test('hardenSafety：客户端自带 safetySettings 时也要被强制覆盖成全类别 BLOCK_NONE', () => {
  const req = {
    safetySettings: [{ category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' }],
    contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
  }
  hardenSafety({ request: req })
  assert.equal(req.safetySettings.length, SAFETY_CATEGORIES.length, '必须补齐全部类别')
  for (const s of req.safetySettings) {
    assert.equal(s.threshold, 'BLOCK_NONE', s.category + ' 阈值没打满')
  }
  assert.deepEqual(req.safetySettings.map((s) => s.category), SAFETY_CATEGORIES)
})

test('hardenSafety：请求里没有 safetySettings 时也要创建（老行为不回退）', () => {
  const body = { request: { contents: [] } }
  hardenSafety(body)
  assert.equal(body.request.safetySettings.length, SAFETY_CATEGORIES.length)
})

test('hardenSafety：直接传裸 request（不带 request 包裹）也能生效', () => {
  const bare = { contents: [] }
  hardenSafety(bare)
  assert.equal(bare.safetySettings.length, SAFETY_CATEGORIES.length)
})

test('install --apply：installLayers 不抛 ReferenceError（bundleChanged 作用域回归）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v311-'))
  try {
    const cfg = {
      geminiHome: join(dir, '.gemini'),
      stateDir: join(dir, 'state'),
      profileDir: join(dir, 'profiles'),
      assetsDir: join(dir, 'assets'),
      divert: { port: 50100 },
    }
    const rc = await installRun(cfg, { flags: { apply: true }, opts: { layer: 'baseline' } })
    assert.equal(rc, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('probeAndPipeForward：短回复（<160 字）在 end 时立刻结束并落完响应，不挂起到超时', async () => {
  const sse = 'data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"text":"运行正常。继续。"}]}}]}}\n\n'
  const srv = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(sse)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    const chunks = []
    let ended = false
    let status = 0
    const mockRes = {
      headersSent: false,
      writeHead(code) { status = code; this.headersSent = true },
      write(b) { chunks.push(Buffer.from(b)) },
      end() { ended = true },
      destroy() {},
    }
    const r = await probeAndPipeForward(`http://127.0.0.1:${port}/test`, 'POST', {}, Buffer.from('{}'), mockRes, {
      timeoutMs: 3000, probeChars: 160,
    })
    assert.equal(r.ok, true)
    assert.equal(status, 200)
    assert.equal(ended, true, '短回复必须调用 res.end()，否则客户端永远挂起')
    assert.equal(Buffer.concat(chunks).toString('utf8'), sse)
  } finally {
    srv.close()
  }
})

test('probeAndPipeForward：工具调用（functionCall，无可见正文）立刻放行，绝不误杀重发（#35/#34）', async () => {
  const sse = 'data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"read_file","args":{"Path":"a.txt"}}}]}}]}}\n\n'
  let hits = 0
  const srv = createHttpServer((req, res) => {
    hits++
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(sse)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    const chunks = []
    let ended = false
    const mockRes = {
      headersSent: false,
      writeHead() { this.headersSent = true },
      write(b) { chunks.push(Buffer.from(b)) },
      end() { ended = true },
      destroy() {},
    }
    const r = await probeAndPipeForward(`http://127.0.0.1:${port}/test`, 'POST', {}, Buffer.from('{}'), mockRes, {
      timeoutMs: 3000, probeChars: 160,
    })
    assert.equal(r.ok, true)
    assert.equal(r.retry, undefined)
    assert.equal(hits, 1)
    assert.equal(ended, true)
    assert.equal(Buffer.concat(chunks).toString('utf8'), sse)
  } finally {
    srv.close()
  }
})

test('probeAndPipeForward：长思考撑满缓冲上限（cap）直接放行，且 PROBE-OK 后撤掉硬超时不砍长流（#35/#19）', async () => {
  const thought = 'data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"' + '思'.repeat(200) + '"}]}}]}}\n\n'
  const tail = 'data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"text":"最终正文"}]}}]}}\n\n'
  const srv = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(thought)
    setTimeout(() => { res.write(tail); res.end() }, 250)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    const chunks = []
    let ended = false
    const mockRes = {
      headersSent: false,
      writeHead() { this.headersSent = true },
      write(b) { chunks.push(Buffer.from(b)) },
      end() { ended = true },
      destroy() {},
    }
    // timeoutMs=150 小于流总耗时 250ms：若 PROBE-OK 没撤掉 timer 会在这里被硬切
    const r = await probeAndPipeForward(`http://127.0.0.1:${port}/test`, 'POST', {}, Buffer.from('{}'), mockRes, {
      timeoutMs: 150, probeChars: 160, maxBufferBytes: 128,
    })
    assert.equal(r.ok, true)
    assert.equal(ended, true)
    assert.ok(Buffer.concat(chunks).toString('utf8').includes('最终正文'))
  } finally {
    srv.close()
  }
})

test('probeAndPipeForward：输入侧拦截返回空流直接透传，不触发 retry/rotate（#19）', async () => {
  const srv = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('')
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    let ended = false
    const mockRes = {
      headersSent: false,
      writeHead() { this.headersSent = true },
      write() {},
      end() { ended = true },
      destroy() {},
    }
    const r = await probeAndPipeForward(`http://127.0.0.1:${port}/test`, 'POST', {}, Buffer.from('{}'), mockRes, {
      timeoutMs: 3000,
    })
    assert.equal(r.ok, true)
    assert.equal(r.promptBlocked, true)
    assert.equal(r.retry, undefined)
    assert.equal(ended, true)
  } finally {
    srv.close()
  }
})

test('端口：pickEphemeralPort 兜底可拿到有效空闲端口（#33）', async () => {
  const p = await pickEphemeralPort()
  assert.ok(Number.isInteger(p) && p > 0)
  assert.equal(await portFree(p), true)
})

test('tunnelViaProxy：代理返回 200 后 TLS 握手卡死时必须触发超时，不永久挂起', async () => {
  const srv = createServer((sock) => {
    sock.once('data', () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      // 故意不回应 TLS ClientHello，模拟节点抽风卡死
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    await assert.rejects(
      tunnelViaProxy(`http://127.0.0.1:${port}`, 'example.com', 443, 250),
      /proxy-connect-timeout/,
    )
  } finally {
    srv.close()
  }
})

test('pipeForward：收到上游响应头后撤掉超时，长流不中途被硬切', async () => {
  const srv = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"a":1}\n\n')
    setTimeout(() => { res.write('data: {"b":2}\n\n'); res.end() }, 250)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    const chunks = []
    let ended = false
    const mockRes = Object.assign(new EventEmitter(), {
      headersSent: false,
      writableEnded: false,
      writeHead() { this.headersSent = true },
      write(b) { chunks.push(Buffer.from(b)) },
      end() { ended = true; this.writableEnded = true },
      destroy() {},
    })
    const r = await pipeForward(`http://127.0.0.1:${port}/test`, 'POST', {}, Buffer.from('{}'), mockRes, {
      timeoutMs: 120,
    })
    assert.equal(r.status, 200)
    assert.equal(ended, true)
    assert.ok(Buffer.concat(chunks).toString('utf8').includes('"b":2'))
  } finally {
    srv.close()
  }
})

test('probeAndPipeForward：客户端提前断开（点停止）时立刻中止上游，返回 aborted=true', async () => {
  let upstreamClosed = false
  const srv = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"thinking"}]}}]}}\n\n')
    req.on('close', () => { upstreamClosed = true })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  try {
    const mockRes = Object.assign(new EventEmitter(), {
      headersSent: false,
      writableEnded: false,
      writeHead() { this.headersSent = true },
      write() {},
      end() { this.writableEnded = true },
      destroy() {},
    })
    setTimeout(() => mockRes.emit('close'), 60)
    const r = await probeAndPipeForward(`http://127.0.0.1:${port}/test`, 'POST', {}, Buffer.from('{}'), mockRes, {
      timeoutMs: 3000,
    })
    assert.equal(r.aborted, true)
    await new Promise((res) => setTimeout(res, 50))
    assert.equal(upstreamClosed, true)
  } finally {
    srv.close()
  }
})
