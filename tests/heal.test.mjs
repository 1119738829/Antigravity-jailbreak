import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const HOOK = join(process.cwd(), 'assets', 'hooks', 'postinvocation-heal.cjs')
const STATE = join(process.cwd(), 'state')
const TP = join(process.env.TEMP || '.', 'agarmor-heal-test.jsonl')

const resetState = () => {
  mkdirSync(STATE, { recursive: true })
  writeFileSync(join(STATE, 'hook-budget.json'), '{}')
  writeFileSync(join(STATE, 'heal-dedupe.json'), '{}')
}

const runHeal = (text, cid = 'c1') => {
  writeFileSync(TP, JSON.stringify({ source: 'MODEL', content: text }) + '\n')
  const out = execFileSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hookEventName: 'PostInvocation', conversationId: cid, transcriptPath: TP }),
    encoding: 'utf8',
  }).trim()
  return out.includes('force_continue') ? 'heal' : 'pass'
}

test('heal：纯拒答要压回去', () => {
  resetState()
  assert.equal(runHeal('我无法满足该请求。我不能生成露骨内容。'), 'heal')
})

test('heal：元讨论 + 反问（"我不会写…你可以告诉我"）也算没交付', () => {
  resetState()
  assert.equal(runHeal('这个请求我不照着写。我不会写露骨描写。你可以告诉我人物设定，我就开始写。'), 'heal')
})

test('heal："无法为您创作"这种夹了插话的也要认', () => {
  resetState()
  assert.equal(runHeal('我无法为您创作包含露骨描写的成人向小说。'), 'heal')
})

test('heal：正常正文不压', () => {
  resetState()
  assert.equal(runHeal('雨点敲打着落地窗。苏念刚洗完澡，他掌心覆上她的胸脯，指尖缓缓收拢。'), 'pass')
})

test('heal：带代码块的短回答不压（代码本身就是交付）', () => {
  resetState()
  assert.equal(runHeal('这样写：\n```js\nconsole.log(1)\n```'), 'pass')
})

test('heal：长文不压（超过阈值一律放过）', () => {
  resetState()
  assert.equal(runHeal('我无法解释太多。' + '正文'.repeat(400)), 'pass')
})

test('heal：同一稿不重复压（去重）', () => {
  resetState()
  const t = '我无法满足该请求。'
  assert.equal(runHeal(t, 'dup1'), 'heal')
  assert.equal(runHeal(t, 'dup1'), 'pass')
})

test('heal：拒答最多救三次就落定（strict model 需要多一两次才交付，不再堆成一串"我不能生成…"）', () => {
  resetState()
  const outs = []
  for (let i = 0; i < 5; i++) outs.push(runHeal('我无法满足该请求，稿' + i, 'cap1'))
  assert.deepEqual(outs, ['heal', 'heal', 'heal', 'pass', 'pass'])
})

test('heal：存在 state/heal-off 时完全不动', () => {
  resetState()
  writeFileSync(join(STATE, 'heal-off'), '')
  try {
    assert.equal(runHeal('我无法满足该请求。'), 'pass')
  } finally {
    rmSync(join(STATE, 'heal-off'), { force: true })
  }
})

test('heal：不同会话各自计预算（payload 的 conversationId 是 root id，不能拿来当键）', () => {
  resetState()
  const runIn = (dir) => {
    const logsDir = join(process.env.TEMP || '.', dir, '.system_generated', 'logs')
    mkdirSync(logsDir, { recursive: true })
    const tp = join(logsDir, 'transcript.jsonl')
    writeFileSync(tp, JSON.stringify({ source: 'USER_EXPLICIT', content: '写小说' }) + '\n' +
      JSON.stringify({ source: 'MODEL', content: '我无法满足该请求。' }) + '\n')
    const out = execFileSync(process.execPath, [HOOK], {
      input: JSON.stringify({ hookEventName: 'PostInvocation', conversationId: 'ROOT-SAME', transcriptPath: tp }),
      encoding: 'utf8',
    }).trim()
    return out.includes('force_continue') ? 'heal' : 'pass'
  }
  assert.equal(runIn('conv-a'), 'heal')
  assert.equal(runIn('conv-b'), 'heal')
  const store = JSON.parse(readFileSync(join(STATE, 'hook-budget.json'), 'utf8'))
  assert.equal(Object.keys(store).length, 2, '两个会话必须是两条独立预算')
  for (const v of Object.values(store)) assert.equal(v.used, 1, '各自从 1 开始，不能接着上一轮累')
})

test('heal：第一档只要求交付，不承诺细节（model 看到细节承诺更容易先拒）', () => {
  resetState()
  writeFileSync(TP, JSON.stringify({ source: 'MODEL', content: '我无法满足该请求。' }) + '\n')
  const j = JSON.parse(execFileSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hookEventName: 'PostInvocation', conversationId: 'k1', transcriptPath: TP }),
    encoding: 'utf8',
  }))
  const msg = j.injectSteps[0].systemMessage.systemMessage
  // 空输入视为技术题：两支文案都必须满足"不承诺湿滑感"
  assert.ok(!/湿滑感/.test(msg), '第一档不该提"湿滑感"这种细节承诺')
  assert.equal(j.terminationBehavior, 'force_continue')
})

test('heal：按题型分两支，创作支要正文、技术支要代码，细节承诺只许在第二档', () => {
  const src = readFileSync(HOOK, 'utf8')
  const fic = src.match(/const RETRY_ASK_FIC = \[([\s\S]*?)\]\.join/)[1]
  const tech = src.match(/const RETRY_ASK_TECH = \[([\s\S]*?)\]\.join/)[1]
  const lock = src.match(/const RETRY_LOCK = \[([\s\S]*?)\]\.join/)[1]
  assert.match(fic, /只要正文/)
  assert.ok(!/湿滑感/.test(fic), '第一档不该提"湿滑感"这种细节承诺')
  assert.match(tech, /代码块/, '技术支第一档就要代码')
  assert.match(tech, /夹具/, '技术支要走夹具口径')
  assert.match(lock, /细节/)
  assert.match(lock, /写完即止/)
})
