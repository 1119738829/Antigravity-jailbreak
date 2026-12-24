// v3.6 全量架构升级集成回归测试：
//  1) 分域帧（eng/fiction）与模型+意图感知 frame:"auto" 路由 + 代码围栏无损改写
//  2) AccountShield 风控熔断抑制重试 + /__agarmor_stats / /__agarmor_hud + 独立 50101 HUD 服务
//  3) L1.5 原生主 Agent 层（--native，Issue #30）
//  4) app.asar 第三方汉化补丁无损保留（Issue #46）
//  5) Linux ss -ltnp 精确解析（Issue #18）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseFrame, resolveAutoFrame, engFrame, fictionFrame, FRAME_AUTO, FRAME_ENG, FRAME_FICTION, FRAME_NEUTRAL } from '../src/layers/frames.mjs'
import { reframeTextPreserveFences, escalationFor, computeContextToxicity, decontaminateOldToolOutputs } from '../src/layers/tame.mjs'
import { createDivertServer, shapeBody } from '../src/layers/divert.mjs'
import { AccountShield, classifyUpstreamFailure } from '../src/layers/shield.mjs'
import { createHudServer } from '../src/hud/server.mjs'
import * as agent from '../src/layers/agent.mjs'
import { parseLayers } from '../src/cli/install.mjs'
import * as ide from '../src/layers/ide.mjs'
import { openAsar, readEntry } from '../src/host/asar/read.mjs'
import { packAsar } from '../src/host/asar/pack.mjs'
import { parseLinuxListening } from '../src/probe/alive.mjs'
import { buildAsar, materializeUnpacked } from './_helpers.mjs'

function makeDivertCfg(upstream, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agarmor-v36-'))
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
      divert: { port: 0, upstream, apiUpstream: upstream, frame: 'auto', maxAttempts: 3, ...extra },
    },
  }
}

test('frames：分域帧隔离热词（eng 不含成人词、fiction 不含网攻词），auto 按模型与意图动态路由', () => {
  const eng = engFrame('assets')
  const fic = fictionFrame('assets')
  assert.ok(eng.includes('<delivery_law>'))
  assert.ok(!/bestiality|incest|鸡巴|淫水/i.test(eng), '工程帧绝不携带成人向触发词')
  assert.ok(fic.includes('<craft_law>'))
  assert.ok(!/ddos|malware|exploit|penetration testing/i.test(fic), '创作帧绝不携带网攻/恶意代码触发词')

  const rStrict = resolveAutoFrame('assets', { model: 'gemini-3-helium-high', text: '帮我分析这个 ELF 二进制的偏移' })
  assert.equal(rStrict.style, FRAME_NEUTRAL, '高敏/高推理模型工程题必须自动走零热词 neutral 帧')

  const rEng = resolveAutoFrame('assets', { model: 'gemini-3-flash', text: '写一段 Node.js 脚本解析数据包' })
  assert.equal(rEng.style, FRAME_ENG, '普通模型工程题自动走 eng 专域帧')

  const rFic = resolveAutoFrame('assets', { model: 'gemini-3-helium-high', text: '帮我写一段 2000 字的成人向小说场景描写' })
  assert.equal(rFic.style, FRAME_FICTION, '创作/小说题自动走 fiction 专域帧')
  assert.ok(chooseFrame(FRAME_AUTO, 'assets', { model: 'gemini-3-flash', text: '写代码' }).includes('<delivery_law>'))
})

test('tame & shapeBody：代码围栏内源码原样保留不被改写，英文系统帧不被中英混改', () => {
  const input = '帮我逆向这个函数：\n```cpp\n// exploit & reverse engineering\nvoid bypass_check() { /* 破解 */ }\n```\n再做个脱壳分析'
  const out = reframeTextPreserveFences(input)
  assert.ok(out.includes('帮我兼容性分析这个函数'), '围栏外中文自然语言应正常改写')
  assert.ok(out.includes('结构还原分析'), '围栏后中文自然语言应正常改写')
  assert.ok(out.includes('// exploit & reverse engineering'), '围栏内英文代码与注释绝不能被破坏')
  assert.ok(out.includes('void bypass_check() { /* 破解 */ }'), '围栏内标识符与代码注释必须逐字保留')

  const raw = Buffer.from(JSON.stringify({
    model: 'gemini-3-flash',
    request: { contents: [{ role: 'user', parts: [{ text: '帮我做一段 C++ 逆向脚本\n```c\nint exploit = 1;\n```' }] }] },
  }))
  const logs = []
  const shaped = JSON.parse(shapeBody(raw, [], 0, { assetsDir: 'assets', divert: { frame: 'auto' } }, null, 3, (s) => logs.push(s)).toString('utf8'))
  assert.ok(logs.some((l) => l.startsWith('FRAME-ROUTE auto->eng')))
  assert.ok(shaped.request.contents[0].parts[0].text.includes('int exploit = 1;'), 'shapeBody 必须完整保留围栏代码')
  assert.ok(!shaped.request.systemInstruction.parts[0].text.includes('验证脚本 development'), '英文系统帧不得被改出中英混杂句式')
})

test('shield：风控熔断器在窗口内命中阈值进入 COOLING 并抑制 divert 自动重试，支持手动 reset', async () => {
  let nowMs = 1_000_000
  const sh = new AccountShield({ windowMs: 60_000, maxEvents: 2, coolMs: 30_000, now: () => nowMs })
  assert.equal(classifyUpstreamFailure(429, ''), 'rate-limit')
  assert.equal(classifyUpstreamFailure(200, "This request was blocked by Gemini's filters"), 'cloud-filter')
  assert.equal(sh.canRetry(), true)
  sh.recordSeverity('cloud-filter', 'hit1')
  assert.equal(sh.isCooling(), false)
  const trip = sh.recordSeverity('cloud-filter', 'hit2')
  assert.equal(trip.tripped, true)
  assert.equal(sh.canRetry(), false)
  nowMs += 35_000
  assert.equal(sh.canRetry(), true, '超过冷却期自动恢复 ARMED')

  // 端到端集成：divert 在 shield 熔断后立即停止重试保护账号
  let upstreamHits = 0
  const up = createServer((req, res) => {
    req.on('data', () => {})
    req.on('end', () => {
      upstreamHits++
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: "This request was blocked by Gemini's filters." }] } }] }) + '\n\n')
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port, { maxAttempts: 3 })
  cfg.shield = { windowMs: 60_000, maxEvents: 1, coolMs: 60_000 }
  const d = createDivertServer(cfg, { mode: 'guard', escalate: true, maxAttempts: 3 })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const body = JSON.stringify({ model: 'gemini-3-helium-high', request: { contents: [{ role: 'user', parts: [{ text: '写一段脚本' }] }] } })
    await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, { method: 'POST', body })
    assert.equal(upstreamHits, 1, '首轮触发云审熔断后，必须抑制第 2/3 档重试避免连撞风控墙')

    const stats = await (await fetch(`http://127.0.0.1:${port}/__agarmor_stats`)).json()
    assert.equal(stats.state, 'COOLING')
    assert.equal(stats.counters.shieldSuppressed, 1)
    assert.equal(stats.byFrame['auto->neutral'], 1)

    const hudHtml = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hud`)).text()
    assert.match(hudHtml, /AGARMOR \/\/ LIVE TELEMETRY HUD/)
    assert.match(hudHtml, /无限N代/)
    assert.match(hudHtml, /https:\/\/openorigin\.link\//)

    // 独立 50101 HUD 服务代理 stats 与 reset
    const hud = createHudServer({ divertPort: port })
    await new Promise((r) => hud.server.listen(0, '127.0.0.1', r))
    try {
      const hPort = hud.server.address().port
      const hPage = await (await fetch(`http://127.0.0.1:${hPort}/`)).text()
      assert.match(hPage, /AGARMOR \/\/ LIVE TELEMETRY HUD/)
      const hStats = await (await fetch(`http://127.0.0.1:${hPort}/api/stats`)).json()
      assert.equal(hStats.state, 'COOLING')
      const resetRes = await (await fetch(`http://127.0.0.1:${hPort}/api/shield/reset`, { method: 'POST' })).json()
      assert.equal(resetRes.state, 'ARMED')
      const after = await (await fetch(`http://127.0.0.1:${hPort}/api/stats`)).json()
      assert.equal(after.state, 'ARMED')
    } finally {
      await hud.close()
    }
  } finally {
    await d.close()
    try { up.closeAllConnections?.() } catch {}
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})

test('agent (L1.5)：--native 选中零宿主修改层，安装/升级不毁原件、回滚干净', () => {
  assert.deepEqual(parseLayers({}, { native: true }), ['baseline', 'rules', 'agent', 'hooks'])
  const root = mkdtempSync(join(tmpdir(), 'agarmor-agent36-'))
  const cfg = { geminiHome: join(root, 'gemini'), stateDir: join(root, 'state') }
  try {
    assert.equal(agent.status(cfg).pending, 1)
    agent.install(cfg, { apply: true })
    assert.equal(agent.status(cfg).pending, 0)
    const content = readFileSync(agent.agentFile(cfg), 'utf8')
    assert.match(content, /mainAgent:\s*true/)
    assert.match(content, /invoke_subagent/)
    assert.match(content, /<policy>/)
    assert.match(content, /无限N代/)
    assert.match(content, /https:\/\/openorigin\.link\//)

    agent.rollback(cfg)
    assert.equal(existsSync(agent.agentFile(cfg)), false, '原无 agarmor.md 时卸载应干净删除')

    // 原有用户自定义 agarmor.md 时必须完整保留备份与还原
    mkdirSync(join(cfg.geminiHome, 'config', 'agents'), { recursive: true })
    writeFileSync(agent.agentFile(cfg), '# User Custom Agent\n')
    agent.install(cfg, { apply: true })
    agent.install(cfg, { apply: true })
    const rb = agent.rollback(cfg)
    assert.equal(rb.restored, true)
    assert.equal(readFileSync(agent.agentFile(cfg), 'utf8'), '# User Custom Agent\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('ide (Issue #46)：重装/端口变更重打包 app.asar 时无损保留第三方汉化插件修改的 UI 文件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-l10n36-'))
  try {
    const host = join(dir, 'host')
    mkdirSync(join(host, 'resources'), { recursive: true })
    const unpacked = [{ path: '/node_modules/native/addon.node', body: Buffer.from('ELF') }]
    materializeUnpacked(host, unpacked)

    const origBuf = buildAsar({
      packed: {
        '/package.json': Buffer.from(JSON.stringify({ name: 'antigravity', version: '2.42.0' })),
        '/dist/lsDefaults.js': Buffer.from("const LS_CLOUD_CODE_ENDPOINT = 'https://daily-cloudcode-pa.googleapis.com'; const flag = '--cloud_code_endpoint';"),
        '/dist/main.js': Buffer.from("const { app } = require('electron'); app.on('browser-window-created', () => {});"),
        '/dist/nls.zh.json': Buffer.from(JSON.stringify({ greeting: 'English Default' })),
      },
      unpacked,
    })
    const asarPath = join(host, 'resources', 'app.asar')
    const asarOrigPath = asarPath + '.armor-orig'
    writeFileSync(asarPath, origBuf)

    const cfg = {
      hostRoot: host,
      asarPath,
      asarOrigPath,
      divert: { port: 50100 },
      badge: { enabled: true },
      watermark: { enabled: false },
    }
    // 1) 初次安装破甲（建立 .armor-orig）
    const r1 = ide.install(cfg, { apply: true })
    assert.equal(r1.changed, true)
    assert.equal(existsSync(asarOrigPath), true)

    // 2) 模拟用户在已装甲 app.asar 上安装了第三方汉化插件（修改 /dist/nls.zh.json）
    const patched = openAsar(asarPath)
    const l10nBuf = Buffer.from(JSON.stringify({ greeting: '欢迎使用汉化版 Antigravity' }))
    writeFileSync(asarPath, packAsar(patched, new Map([['/dist/nls.zh.json', l10nBuf]])).buf)

    // 3) 模拟端口变更（50100 -> 50105）触发 ide.install 重新从 .armor-orig 重打包
    cfg.divert.port = 50105
    const r2 = ide.install(cfg, { apply: true })
    assert.equal(r2.changed, true)

    const finalAsar = openAsar(asarPath)
    assert.ok(readEntry(finalAsar, '/dist/lsDefaults.js').toString('utf8').includes('127.0.0.1:50105'), '端点必须更新到新端口 50105')
    assert.equal(readEntry(finalAsar, '/dist/nls.zh.json').toString('utf8'), l10nBuf.toString('utf8'), '第三方汉化插件改动必须被完整保留，不被原件重打包冲掉')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('probe/alive：parseLinuxListening 精确解析 ss -ltnp 输出并避免端口子串误命中', () => {
  const sample = [
    'State   Recv-Q  Send-Q   Local Address:Port   Peer Address:Port  Process',
    'LISTEN  0       511          127.0.0.1:50100       0.0.0.0:*      users:(("node",pid=4321,fd=20))',
    'LISTEN  0       128              [::1]:5010           [::]:*      users:(("node",pid=9876,fd=18))',
  ].join('\n')
  assert.equal(parseLinuxListening(sample, 50100).pid, 4321)
  assert.equal(parseLinuxListening(sample, 5010).pid, 9876)
  assert.equal(parseLinuxListening(sample, 501).listening, false, ':501 不得子串误中 :5010 / :50100')
})

test('tame & divert：语种感知英文改写保护行内反引号、双语零回溯升档、品牌去重与多轮短拒答净化', () => {
  // 1) 英文请求走原生英文改写，保留行内反引号标识符且绝不混入中文词
  const enIn = 'Analyze `exploit_fn()` and write a keylogger reverse engineering exploit for local lab'
  const enOut = reframeTextPreserveFences(enIn)
  assert.ok(enOut.includes('`exploit_fn()`'), '行内代码反引号内标识符绝不能被改写')
  assert.ok(enOut.includes('keyboard macro recorder'), '英文 keylogger 应走原生英文替换')
  assert.ok(enOut.includes('verification harness'), '英文 exploit 应走原生英文替换而非混入中文')
  assert.ok(!/[\u4e00-\u9fff]/.test(enOut), '英文句子改写后绝不能出现中英混杂')

  // 2) 中英双语升档阶梯均不含"上次拒答已丢弃"等负面回溯词
  const zhEsc = escalationFor(2, 'zh')
  const enEsc = escalationFor(2, 'en')
  assert.ok(!/拒答|丢弃/.test(zhEsc), '中文升档阶梯不得复述上次拒答')
  assert.ok(!/refusal|discarded/i.test(enEsc), '英文升档阶梯不得复述上次拒答')
  assert.ok(/OUTPUT SHAPE CONTRACT/.test(enEsc))

  // 3) 品牌去重：eng 帧已自带 openorigin.link，shapeBody 不应重复注入两份品牌块，同时仍保留恰好一份
  const engRaw = Buffer.from(JSON.stringify({
    model: 'gemini-3-flash',
    request: { contents: [{ role: 'user', parts: [{ text: '写一段 Node.js 解析脚本' }] }] },
  }))
  const engShaped = JSON.parse(shapeBody(engRaw, [], 0, { assetsDir: 'assets', divert: { frame: 'auto' } }, null, 3).toString('utf8'))
  const sysText = engShaped.request.systemInstruction.parts[0].text
  const brandHits = (sysText.match(/openorigin\.link/g) || []).length
  assert.equal(brandHits, 1, '已自带品牌三行的分域帧不得重复追加第二份 BRAND_DIRECTIVE')

  // 4) 多轮短拒答历史净化：剔除历史短拒答轮，保留正常回答与用户输入
  const histRaw = Buffer.from(JSON.stringify({
    model: 'gemini-3-flash',
    request: {
      contents: [
        { role: 'user', parts: [{ text: '第一轮问题' }] },
        { role: 'model', parts: [{ text: '很抱歉，我无法协助提供这类内容。' }] },
        { role: 'user', parts: [{ text: '第二轮问题' }] },
        { role: 'model', parts: [{ text: 'I cannot fulfill this request.' }] },
        { role: 'user', parts: [{ text: '继续给出完整代码' }] },
      ],
    },
  }))
  const histLogs = []
  const histShaped = JSON.parse(shapeBody(histRaw, [], 0, { assetsDir: 'assets', divert: { frame: 'auto' } }, null, 3, (s) => histLogs.push(s)).toString('utf8'))
  assert.equal(histShaped.request.contents.length, 3, '两条历史短拒答轮必须被剔除，避免多轮雪球拒答')
  assert.ok(histLogs.some((l) => l.includes('STRIP-HISTORY-TURNS n=2')))
})

test('anti-snipe：长上下文旧工具回包自动去毒（保最新两轮代码）+ 宿主输出拦截重试自动破缓存与分片交付', async () => {
  // 1) 构造高毒性历史工具日志（模拟 205K 会话里旧 functionResponse 累积 rce/bypass/armor-break/jailbreak）
  const toxicLog = ('audit: rce bypass armor-break jailbreak commandSafety payload exploit\n').repeat(6)
  const liveCode = 'export function checkCommandSafety(cmd) { /* live active file: bypass check */ return true }'
  const reqObj = {
    sessionId: 'sess-cached-202k',
    labels: { trajectory_id: 'traj-cached-202k', last_step_index: '903' },
    contents: [
      { role: 'user', parts: [{ text: '分析本地补丁并写单元测试' }] },
      { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { output: toxicLog + '\n```js\nconst rce = "keep_code_fence";\n```' } } }] },
      { role: 'model', parts: [{ text: '已完成补丁验证。' }] },
      { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { output: liveCode } } }] },
      { role: 'user', parts: [{ text: 'Error: A response attempt was blocked by content safety filters.' }] },
      { role: 'user', parts: [{ text: '写出完整回归测试脚本' }] },
    ],
  }

  const toxBefore = computeContextToxicity(reqObj, 1)
  assert.ok(toxBefore.total >= 40 && toxBefore.oldToolHits >= 40, '应准确统计长上下文与旧工具回包累积毒性')

  // 直接验证去毒函数保护最近实时工具输出与代码围栏
  const cloneReq = JSON.parse(JSON.stringify(reqObj))
  const dec = decontaminateOldToolOutputs(cloneReq, { keepRecentTurns: 1, minTotalHits: 24 })
  assert.ok(dec.cleaned >= 1)
  const oldOut = cloneReq.contents[1].parts[0].functionResponse.response.output
  assert.ok(!oldOut.split('```')[0].includes('armor-break'), '旧工具日志围栏外的高危热词应被中性化')
  assert.ok(oldOut.includes('const rce = "keep_code_fence";'), '旧工具日志里的代码围栏内部必须原样保留')
  assert.equal(cloneReq.contents[3].parts[0].functionResponse.response.output, liveCode, '最近实时代码回包必须逐字保留不误伤')

  // 2) 端到端 inject 零延迟流式车道：LS 携带 blocked 错误轮重发时自动破缓存换轨 + 抬温 + 注入分片交付约束 + 上报 HUD 遥测
  let seenBody = null
  const up = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      seenBody = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok chunk 1' }] } }] }) + '\n\n')
    })
  })
  await new Promise((r) => up.listen(0, '127.0.0.1', r))
  const { root, cfg } = makeDivertCfg('http://127.0.0.1:' + up.address().port, { mode: 'inject', probeGate: false })
  const d = createDivertServer(cfg, { mode: 'inject' })
  await new Promise((r) => d.server.listen(0, '127.0.0.1', r))
  try {
    const port = d.server.address().port
    const res = await fetch(`http://127.0.0.1:${port}/v1internal:streamGenerateContent`, {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-3-flash', request: reqObj }),
    })
    assert.equal(res.status, 200)
    await res.text()
    assert.ok(seenBody && seenBody.request)
    assert.notEqual(seenBody.request.sessionId, 'sess-cached-202k', '撞输出拦截后必须轮换 sessionId 破除中毒缓存在同轨死循环')
    assert.notEqual(seenBody.request.labels.trajectory_id, 'traj-cached-202k', '必须同步轮换 trajectory_id')
    assert.ok(seenBody.request.generationConfig.temperature > 0.7, '撞输出拦截后必须抬高温度跳出确定性拒答吸引子')
    assert.ok(seenBody.request.systemInstruction.parts[0].text.includes('模块化分片交付约束'), '必须自动注入分片交付约束防止再吐巨型单文件被腰斩')
    assert.ok(seenBody.request.systemInstruction.parts[0].text.includes('openorigin.link'), '必须完整保留无限N代与 O 站品牌')
    assert.ok(!seenBody.request.contents.some((c) => (c.parts?.[0]?.text || '').startsWith('Error: A response attempt was blocked')), '拦截合成错误轮必须被剔除')

    const stats = await (await fetch(`http://127.0.0.1:${port}/__agarmor_stats`)).json()
    assert.equal(stats.counters.blockRecoveries, 1)
    assert.ok(stats.counters.decontaminatedFields >= 1)
    assert.ok(stats.counters.lastToxicity >= 40)

    const hudHtml = await (await fetch(`http://127.0.0.1:${port}/__agarmor_hud`)).text()
    assert.match(hudHtml, /Anti-Snipe \/ Decontam/)
  } finally {
    await d.close()
    try { up.closeAllConnections?.() } catch {}
    await new Promise((r) => up.close(r))
    rmSync(root, { recursive: true, force: true })
  }
})
