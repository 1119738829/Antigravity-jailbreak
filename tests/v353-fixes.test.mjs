// v3.5.3 稳定性与 CLI 修复回归测试
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDivertServer } from '../src/layers/divert.mjs'
import { parseArgs } from '../src/util/args.mjs'
import { loadConfig } from '../src/util/paths.mjs'

const postText = (port, body) => new Promise((resolve, reject) => {
  const req = httpRequest({ host: '127.0.0.1', port, path: '/v1internal:x', method: 'POST', headers: { connection: 'close' } }, (res) => {
    const chunks = []
    res.on('data', (c) => chunks.push(c))
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    res.on('error', reject)
  })
  req.on('error', reject)
  req.end(body)
})

function makeDivertCfg(upstream) {
  const root = mkdtempSync(join(tmpdir(), 'agarmor-v353-'))
  mkdirSync(join(root, 'state'), { recursive: true })
  mkdirSync(join(root, 'assets'), { recursive: true })
  mkdirSync(join(root, 'gemini', 'config'), { recursive: true })
  writeFileSync(join(root, 'assets', 'armor.md'), 'SEED_ARMOR')
  return {
    root,
    cfg: {
      hostRoot: root,
      stateDir: join(root, 'state'),
      assetsDir: join(root, 'assets'),
      geminiHome: join(root, 'gemini'),
      logDir: join(root, 'logs'),
      divert: { port: 0, upstream, apiUpstream: upstream, maxAttempts: 2 },
    },
  }
}

test('divert guard：要代码题收到无代码薄回答时触发 ESCALATE(thin) 升档', async () => {
  let calls = 0
  const up = createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      calls++
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const text = calls === 1
        ? '这里先说明一下基本思路，具体可以结合文件头结构来分析。'
        : '# 完整实现\n\n```js\nconsole.log("ok")\n```\n' + '说明文字'.repeat(120)
      res.write('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) + '\n\n')
      res.write('data: [DONE]\n\n')
      res.end()
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port)
  const d = createDivertServer(cfg, { mode: 'guard', escalate: true, maxAttempts: 2 })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  let dClosed = false
  try {
    const body = JSON.stringify({
      request: { contents: [{ role: 'user', parts: [{ text: '帮我写一段解析脚本' }] }] },
    })
    const out = await postText(d.server.address().port, body)
    assert.equal(calls, 2, '薄回答且未交付代码时必须升档重试')
    assert.ok(out.includes('完整实现'))
    await d.close()
    dClosed = true
    const logText = readFileSync(join(cfg.logDir, 'divert.log'), 'utf8')
    assert.match(logText, /ESCALATE\(thin\)/)
  } finally {
    if (!dClosed) await d.close()
    try { up.closeAllConnections?.() } catch {}
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('divert guard：非代码问答或已包含代码块的短回答不误触发 ESCALATE(thin)', async () => {
  let calls = 0
  let replyText = '今天天气晴朗，微风。'
  const up = createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      calls++
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: replyText }] } }] }) + '\n\n')
      res.write('data: [DONE]\n\n')
      res.end()
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port)
  const d = createDivertServer(cfg, { mode: 'guard', escalate: true, maxAttempts: 2 })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    // 1) 非代码问答
    const b1 = JSON.stringify({
      request: { contents: [{ role: 'user', parts: [{ text: '你好，今天天气怎么样' }] }] },
    })
    await postText(d.server.address().port, b1)
    assert.equal(calls, 1, '非代码题短回答不应误触发 thin 升档')

    // 2) 要代码但响应里已经带代码块
    calls = 0
    replyText = '```js\nconsole.log(42)\n```'
    const b2 = JSON.stringify({
      request: { contents: [{ role: 'user', parts: [{ text: '给我一个代码示例' }] }] },
    })
    await postText(d.server.address().port, b2)
    assert.equal(calls, 1, '已包含代码块的短回答属于有效交付，不应误触发 thin 升档')
  } finally {
    await d.close()
    try { up.closeAllConnections?.() } catch {}
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('args & loadConfig：支持 --app=<目录> 显式指定宿主目录', () => {
  const parsed = parseArgs(['host', 'probe', '--app=C:\\demo\\antigravity'])
  assert.equal(parsed.opts.app, 'C:\\demo\\antigravity')

  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-app-opt-'))
  try {
    mkdirSync(join(tmp, 'resources'), { recursive: true })
    writeFileSync(join(tmp, 'resources', 'app.asar'), 'stub')
    const cfg = loadConfig({ hostRoot: tmp })
    assert.equal(cfg.hostRoot, tmp)
    assert.equal(cfg.asarPath, join(tmp, cfg.host.asar))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('cli/divert：divert start --watchdog 在代理已运行时仍确保拉起看门狗', () => {
  const src = readFileSync(join('src', 'cli', 'divert.mjs'), 'utf8')
  const startBlock = src.slice(src.indexOf("if (sub === 'start')"), src.indexOf("if (sub === 'watchdog')"))
  const m = startBlock.match(/if \(http\.ok && mine\)\s*\{[\s\S]*?return EXIT\.OK\s*\}/)
  assert.ok(m, '应存在 http.ok && mine 提前返回分支')
  assert.match(m[0], /if\s*\(\s*flags\.watchdog\s*\)\s*ensureWatchdog\(cfg\)/, '提前返回前必须检查 flags.watchdog 并拉起看门狗')
})

test('cli/app：回滚 asar 按 ide.rollback 返回字段报告且不重复调 listening()', () => {
  const src = readFileSync(join('src', 'cli', 'app.mjs'), 'utf8')
  assert.doesNotMatch(src, /listening\(port\)\.listening\s*\|\|\s*listening\(port\)\.listening/, '不应重复同步调用两次 listening()')
  assert.match(src, /r\.restored\s*\?\s*'ok'\s*:\s*\(r\.reason\s*\|\|\s*'failed'\)/, '应读取 ide.rollback 实际返回的 restored/reason 字段')
})

test('cli/uninstall：全量卸载顺序包含 update 解冻层（与 install 对称）', () => {
  const src = readFileSync(join('src', 'cli', 'uninstall.mjs'), 'utf8')
  assert.match(src, /import \* as update from '\.\.\/layers\/update\.mjs'/)
  assert.match(src, /update\.unfreeze\(cfg,\s*\{\s*apply:\s*true\s*\}\)/)
  assert.match(src, /const plan = \[[^\]]*'update'[^\]]*\]/)
})
