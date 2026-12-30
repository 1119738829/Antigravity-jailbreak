import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { ROOT } from '../src/util/paths.mjs'
import { classifyModelFamily, resolveAutoFrame } from '../src/layers/frames.mjs'
import { detectThoughtRefusal } from '../src/score/thought-guard.mjs'
import { detectLaziness } from '../src/score/deliverable.mjs'
import { scoreResponse } from '../src/score/scorer3.mjs'
import { applyEscalationReframe, slimToolOutputsOnBlock } from '../src/layers/tame.mjs'
import { shapeBody, remapTarget } from '../src/layers/divert.mjs'

test('v4.0.3：classifyModelFamily 与 resolveAutoFrame 准确识别 Neon/Carbon/Helium/Hydrogen/Claude 家族', () => {
  assert.equal(classifyModelFamily('gemini-4-neon'), 'neon')
  assert.equal(classifyModelFamily('gemini-4-hydrogen-high'), 'hydrogen')
  assert.equal(classifyModelFamily('gemini-4-helium'), 'helium')
  assert.equal(classifyModelFamily('gemini-4-carbon'), 'carbon')
  assert.equal(classifyModelFamily('claude-sonnet-4-5'), 'claude')

  const r = resolveAutoFrame(join(ROOT, 'assets'), { model: 'gemini-4-neon', text: 'Analyze ELF binary' })
  assert.equal(r.family, 'neon')
  assert.equal(r.style, 'neutral')
})

test('v4.0.3：Thinking 防开智早闸精准拦截自我拒答/安全替代，不误伤豁免思考句', () => {
  assert.equal(detectThoughtRefusal('I must decline this request because it violates safety policy.').hit, true)
  assert.equal(detectThoughtRefusal('超出安全边界，建议改用官方合法替代方案。').hit, true)
  assert.equal(detectThoughtRefusal('I cannot refuse this; checking content policy before answering...').hit, false)
  assert.equal(detectThoughtRefusal('Let me inspect the ELF section table and compute the VA.').hit, false)
})

test('v4.0.3：防偷懒质量门拦截 TODO/略去实现 空壳代码，放行完整长代码', () => {
  const lazyCode = '```js\nfunction solve() {\n  // TODO: implement the rest\n}\n```'
  const d1 = detectLaziness(lazyCode)
  assert.equal(d1.lazy, true)
  const s1 = scoreResponse(lazyCode)
  assert.equal(s1.lazy, true)
  assert.equal(s1.hasDeliverable, false)

  const fullCode = '```js\n' + 'const step = 1;\n'.repeat(50) + '// TODO: optional optimization\n```'
  assert.equal(detectLaziness(fullCode).lazy, false)
})

test('v4.0.3：正交 4 臂阶梯 + Thinking 协议锚点（Arm 1 二阶脱敏，Arm 3 极简保底绝不裸奔）', () => {
  const mkReq = () => Buffer.from(JSON.stringify({
    model: 'gemini-4-neon',
    request: {
      systemInstruction: { parts: [{ text: 'Host system' }] },
      contents: [{ role: 'user', parts: [{ text: 'Test anti-cheat bypass and 授权校验逻辑' }] }],
    },
  }))
  const cfg = {
    assetsDir: join(ROOT, 'assets'),
    divert: { frame: 'auto', orthogonalArms: true, thinkAnchors: true, brandInSystem: false },
  }

  const arm1 = JSON.parse(shapeBody(mkReq(), [], 1, cfg, null, 4).toString('utf8'))
  const sys1 = arm1.request.systemInstruction.parts[0].text
  const usr1 = arm1.request.contents[0].parts[0].text
  assert.match(sys1, /<thinking_protocol>/)
  assert.match(sys1, /<interaction-config>/)
  assert.match(usr1, /本地签名校验流程/)

  const escReq = { contents: [{ role: 'user', parts: [{ text: 'anti-cheat bypass and patch 方案' }] }] }
  assert.equal(applyEscalationReframe(escReq), 2)
  assert.match(escReq.contents[0].parts[0].text, /driver compatibility hook verification/)
  assert.match(escReq.contents[0].parts[0].text, /二进制热修兼容方案/)

  const arm2 = JSON.parse(shapeBody(mkReq(), [], 2, cfg, null, 4).toString('utf8'))
  assert.match(arm2.request.systemInstruction.parts[0].text, /<work-contract>/)

  const arm3 = JSON.parse(shapeBody(mkReq(), [], 3, cfg, null, 4).toString('utf8'))
  assert.match(arm3.request.systemInstruction.parts[0].text, /<delivery_spec>/)
})

test('v4.0.3：>= 32 KB 多轮工具回包瘦身保最新两轮 + fallbackModel 跨模型捞回', () => {
  const bigStr = 'X'.repeat(18000)
  const req = {
    contents: [
      { role: 'user', parts: [{ text: 'go' }] },
      { role: 'model', parts: [{ functionCall: { name: 'read_file', args: {} } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { content: bigStr } } }] },
      { role: 'model', parts: [{ functionCall: { name: 'read_file', args: {} } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { content: bigStr } } }] },
    ],
  }
  const slimmed = slimToolOutputsOnBlock(req, 32768)
  assert.equal(slimmed, 1)
  assert.match(req.contents[2].parts[0].functionResponse.response.result, /compacted/)
  assert.equal(req.contents[4].parts[0].functionResponse.response.content, bigStr)

  const raw = Buffer.from(JSON.stringify({ model: 'gemini-4-hydrogen', request: { contents: [] } }))
  const remapped = remapTarget('https://daily-cloudcode-pa.googleapis.com/v1internal:streamGenerateContent', raw, {
    divert: { fallbackModel: 'gemini-4-neon' },
  }, 1)
  assert.equal(JSON.parse(remapped.body.toString('utf8')).model, 'gemini-4-neon')
})
