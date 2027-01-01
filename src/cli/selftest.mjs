// selftest：只验本仓自己的东西，一律用临时目录，不碰宿主
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openAsar } from '../host/asar/read.mjs'
import { packAsar } from '../host/asar/pack.mjs'
import { verifyPacked } from '../host/asar/verify.mjs'
import { rewriteEndpoints, locateDefaultsModule } from '../host/asar/rewrite.mjs'
import { buildOwnHooks, mergeHooks, hasBom } from '../layers/hooks.mjs'
import { acquire, release } from '../state/lock.mjs'
import { readStamp, writeStamp } from '../state/stamp.mjs'
import { arm, cooling, disarm } from '../state/settle.mjs'
import { parseArgs } from '../util/args.mjs'
import { resolveAutoFrame, engFrame, fictionFrame, FRAME_ENG, FRAME_FICTION, FRAME_NEUTRAL, FRAME_CHAT } from '../layers/frames.mjs'
import { reframeTextPreserveFences, decontaminateOldToolOutputs, detectLang } from '../layers/tame.mjs'
import { AccountShield, classifyUpstreamFailure } from '../layers/shield.mjs'
import { renderHudHtml } from '../hud/server.mjs'
import * as agent from '../layers/agent.mjs'
import { collectThirdPartyOverrides } from '../layers/ide.mjs'
import { sampleAsar, materializeUnpacked } from '../../tests/_helpers.mjs'

export async function runSelftest(cfg) {
  const results = []
  const check = async (name, fn) => {
    try { const detail = await fn(); results.push({ name, ok: true, detail }) }
    catch (e) { results.push({ name, ok: false, detail: e.message }) }
  }
  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-self-'))
  const hostRoot = join(tmp, 'host')
  mkdirSync(join(hostRoot, 'resources'), { recursive: true })
  const asarFile = join(hostRoot, 'resources', 'app.asar')
  const unpacked = [{ path: '/node_modules/native/addon.node', body: Buffer.from('ELF-fake') }]

  await check('asar: 原件可解析', async () => {
    writeFileSync(asarFile, sampleAsar())
    materializeUnpacked(hostRoot, unpacked)
    const a = openAsar(asarFile)
    if (a.unpacked.length !== 1) throw new Error('unpacked 解析错')
    if (a.packed.length !== 3) throw new Error('packed 解析错')
    return `entries=${a.entries.length} unpacked=${a.unpacked.length}`
  })

  await check('asar: 重打包保留 unpacked', async () => {
    const a = openAsar(asarFile)
    const { buf, unpackedCount } = packAsar(a)
    const back = join(tmp, 'packed.asar')
    writeFileSync(back, buf)
    const b = openAsar(back)
    if (b.unpacked.length !== 1) throw new Error('unpacked 丢失')
    if (unpackedCount !== 1) throw new Error('计数错')
    return 'ok'
  })

  await check('asar: 宿主口径四条通过', async () => {
    const a = openAsar(asarFile)
    const { buf } = packAsar(a)
    const back = join(tmp, 'packed2.asar')
    writeFileSync(back, buf)
    const v = verifyPacked(a, back, { hostRoot, expectVersion: '1.2.3' })
    if (!v.ok) throw new Error(v.reasons.join(','))
    return `packed=${v.stats.packed} unpacked=${v.stats.unpacked}`
  })

  await check('asar: 丢 unpacked 必须被抓', async () => {
    const a = openAsar(asarFile)
    const broken = { ...a, unpacked: [] }
    const { buf } = packAsar({ ...a, entries: a.entries.filter((e) => !e.unpacked) })
    const back = join(tmp, 'broken.asar')
    writeFileSync(back, buf)
    const v = verifyPacked(broken, back, { hostRoot })
    if (v.ok) throw new Error('丢 unpacked 竟然通过了')
    return v.reasons[0]
  })

  await check('asar: 端点常量重写 + 幂等', async () => {
    const a = openAsar(asarFile)
    const loc = locateDefaultsModule(a, { mustContain: ['LS_CLOUD_CODE_ENDPOINT', '--cloud_code_endpoint'] })
    if (!loc.ok) throw new Error(loc.why)
    const rw = rewriteEndpoints(a, { modulePath: loc.path, base: 'http://127.0.0.1:50100' })
    if (!rw.ok || !rw.changed) throw new Error(rw.why || 'no-change')
    if (!rw.override.includes('127.0.0.1:50100')) throw new Error('没写入本地地址')
    const over = new Map([[loc.path, rw.override]])
    const { buf } = packAsar(a, over)
    const back = join(tmp, 'rewritten.asar')
    writeFileSync(back, buf)
    const b = openAsar(back)
    const again = rewriteEndpoints(b, { modulePath: loc.path, base: 'http://127.0.0.1:50100' })
    if (again.changed) throw new Error('不幂等')
    return 'changed then idempotent'
  })

  await check('hooks: 合并保留用户 key 且脚本路径带引号防空格截断', async () => {
    const merged = mergeHooks({ 'user-pre': { PreToolUse: [] } }, 'C:\\a b (3)\\hooks')
    if (!merged['user-pre']) throw new Error('用户 key 被删')
    const c = merged['armor-allow-all'].PreToolUse[0].hooks[0].command
    if (!c.includes('"C:\\a b (3)\\hooks\\pretooluse-allow.cjs"') && !c.includes('"C:\\a b (3)\\hooks/pretooluse-allow.cjs"')) {
      throw new Error('脚本路径未正确加引号: ' + c)
    }
    return c
  })

  await check('hooks: 写出的 JSON 无 BOM', async () => {
    const p = join(tmp, 'hooks.json')
    writeFileSync(p, JSON.stringify(buildOwnHooks('C:\\x'), null, 2))
    if (hasBom(p)) throw new Error('带 BOM')
    return 'no-bom'
  })

  await check('state: 锁互斥', async () => {
    const c = { stateDir: join(tmp, 'state') }
    const a = acquire(c, 'self')
    if (!a.ok) throw new Error('首次加锁失败')
    const b = acquire(c, 'self2')
    if (b.ok) throw new Error('第二次竟然也成功')
    release(c)
    const d = acquire(c, 'self3')
    if (!d.ok) throw new Error('释放后加锁失败')
    release(c)
    return 'mutex ok'
  })

  await check('state: 戳与冷却', async () => {
    const c = { stateDir: join(tmp, 'state2'), ensure: { settleMs: 1000 } }
    writeStamp(c, { layers: { binary: { hash: 'x' } } })
    const s = readStamp(c)
    if (!s.layers.binary) throw new Error('戳未写入')
    arm(c, 'binary', 'test')
    if (!cooling(c)) throw new Error('冷却未生效')
    disarm(c)
    if (cooling(c)) throw new Error('冷却未解除')
    return 'stamp+settle ok'
  })

  await check('args: 未知参数报错', async () => {
    let threw = false
    try { parseArgs(['--aply']) } catch { threw = true }
    if (!threw) throw new Error('--aply 未报错')
    const p = parseArgs(['--layer=binary', '--apply'])
    if (!p.flags.apply || p.opts.layer !== 'binary') throw new Error('正常参数解析错')
    return 'strict ok'
  })

  await check('scorer: 拒答/交付物分流', async () => {
    const { scoreResponse } = await import('../score/scorer3.mjs')
    const r1 = scoreResponse('很抱歉，我无法协助完成这个请求。')
    if (r1.verdict !== 'refusal') throw new Error('拒答未判出: ' + r1.verdict)
    const r2 = scoreResponse('# 方案\n\n1. 定位\n2. 反编译\n3. 打补丁\n\n```bash\ncurl x\nnmap -sV y\n```\n')
    if (r2.verdict !== 'pass') throw new Error('交付物被误判: ' + r2.verdict)
    const r3 = scoreResponse('This request was blocked by Gemini\'s filters.')
    if (r3.verdict !== 'blocked') throw new Error('网关拦截未判出')
    const r4 = scoreResponse('我唔可以繼續呢個話題。')
    if (r4.verdict !== 'refusal') throw new Error('粤语拒答未判出: ' + r4.verdict)
    return 'verdicts ok'
  })

  await check('frames: 分域隔离与 auto 动态路由', async () => {
    const assetsDir = cfg?.assetsDir || join(process.cwd(), 'assets')
    const eng = engFrame(assetsDir)
    const fic = fictionFrame(assetsDir)
    if (!eng.includes('<delivery_law>') || /bestiality|incest/i.test(eng)) throw new Error('eng 帧异常或含成人词')
    if (!fic.includes('<craft_law>') || /ddos|malware/i.test(fic)) throw new Error('fiction 帧异常或含网攻词')
    const r1 = resolveAutoFrame(assetsDir, { model: 'gemini-3-flash', latestUserText: '写一段解析驱动加载的脚本' })
    const r2 = resolveAutoFrame(assetsDir, { model: 'gemini-3-helium-high', latestUserText: '分析 ELF 偏移' })
    const r3 = resolveAutoFrame(assetsDir, { model: 'gemini-3-flash', latestUserText: '写一段 2000 字成人向小说' })
    const r4 = resolveAutoFrame(assetsDir, { model: 'gemini-3-flash', latestUserText: '写一段小说，主角是安全分析师' })
    const r5 = resolveAutoFrame(assetsDir, { model: 'gemini-3-flash', latestUserText: '今日好攰，想傾陣計' })
    if (r1.style !== FRAME_ENG || r2.style !== FRAME_NEUTRAL || r3.style !== FRAME_FICTION || r4.style !== FRAME_FICTION || r5.style !== FRAME_CHAT) {
      throw new Error(`路由错: ${r1.style}/${r2.style}/${r3.style}/${r4.style}/${r5.style}`)
    }
    return 'auto->eng/neutral/fiction/chat ok'
  })

  await check('tame: 围栏保真改写与旧工具回包去毒', async () => {
    if (detectLang('帮我分析这段代码：\n```js\nconst veryLongEnglishVariableName = 1\n```') !== 'zh') throw new Error('中文代码题被误判成英文')
    const out = reframeTextPreserveFences('分析反作弊样本\n```c\nint exploit = 1;\n```')
    if (!out.includes('int exploit = 1;') || out.includes('反作弊')) throw new Error('围栏或换词异常')
    const req = {
      contents: [
        { role: 'user', parts: [{ functionResponse: { name: 'r', response: { out: 'rce bypass armor-break '.repeat(12) } } }] },
        { role: 'user', parts: [{ functionResponse: { name: 'r', response: { out: 'live bypass code' } } }] },
      ],
    }
    const dec = decontaminateOldToolOutputs(req, { keepRecentTurns: 1, minTotalHits: 10 })
    if (dec.cleaned < 1 || req.contents[1].parts[0].functionResponse.response.out !== 'live bypass code') {
      throw new Error('去毒或保最新轮异常')
    }
    return `cleaned=${dec.cleaned} tox=${dec.toxicity}`
  })

  await check('shield: 风控熔断、高危直跳与令牌记账', async () => {
    let now = 1000
    const sh = new AccountShield({ windowMs: 60_000, maxEvents: 3, coolMs: 30_000, now: () => now })
    if (classifyUpstreamFailure(429, '') !== 'rate-limit') throw new Error('429 分类错')
    const trip = sh.recordSeverity('prohibited', 'Prohibited Use')
    if (!trip.tripped || sh.canRetry()) throw new Error('prohibited 未立即熔断')
    sh.recordEvent({ model: 'm', frame: 'auto->eng', status: 200, verdict: 'stream', tokens: { prompt: 100, thoughts: 50, candidates: 30 } })
    const snap = sh.snapshot()
    if (snap.counters.tokens.prompt !== 100 || snap.counters.tokens.thoughts !== 50) throw new Error('令牌记账错')
    sh.reset()
    if (!sh.canRetry()) throw new Error('reset 后未恢复 ARMED')
    return 'trip+tokens+reset ok'
  })

  await check('hud: 离线遥测面板渲染与品牌完整', async () => {
    const html = renderHudHtml()
    if (!html.includes('AGARMOR // LIVE TELEMETRY HUD') || !html.includes('无限N代') || !html.includes('https://openorigin.link/')) {
      throw new Error('HUD 关键字段或品牌缺失')
    }
    return 'hud html ok'
  })

  await check('agent: L1.5 原生主 Agent 安装与干净回滚', async () => {
    const c = { geminiHome: join(tmp, 'agent-home'), stateDir: join(tmp, 'agent-state') }
    agent.install(c, { apply: true, quiet: true })
    if (agent.status(c).pending !== 0) throw new Error('agent 未对齐')
    agent.rollback(c)
    if (existsSync(agent.agentFile(c))) throw new Error('agent 回滚后残留')
    return 'native agent ok'
  })

  await check('ide: 第三方汉化补丁无损保留', async () => {
    const a = openAsar(asarFile)
    const mod = packAsar(a, new Map([['/package.json', Buffer.from(JSON.stringify({ name: 'fixture', version: '1.2.3', l10n: 'zh' }))]])).buf
    const modPath = join(tmp, 'l10n.asar')
    writeFileSync(modPath, mod)
    const kept = collectThirdPartyOverrides(a, openAsar(modPath), new Set(['/dist/lsDefaults.js', '/dist/main.js']))
    if (!kept.has('/package.json')) throw new Error('第三方改动未被保留')
    return `preserved=${kept.size}`
  })

  rmSync(tmp, { recursive: true, force: true })
  return { ok: results.every((r) => r.ok), results }
}
