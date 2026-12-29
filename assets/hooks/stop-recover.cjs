// Stop：只在**异常收工**时压回去继续。
//
// 教训：原来按"不是 NO_TOOL_CALL / USER_CANCELED 就继续"判，结果正常结束也被压回去，
// 连压 3 次后卡在 Working 出不来。现在改成白名单：只有错误/中断/拦截/超时才继续，
// 并且每会话只允许 1 次，避免和 PostInvocation 的续跑打架。
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const CONTINUE_RE = /(ERROR|FAIL|ABORT|INTERRUPT|BLOCK|TIMEOUT|CANCELED_BY_ERROR|UNKNOWN)/i
const NO_CONTINUE_RE = /(content safety filters|Prohibited Use|prompt could not be submitted|quota|rate.?limit|429)/i

const rootDir = path.join(__dirname, '..', '..')
const stateDir = path.join(rootDir, 'state')
const logPath = path.join(stateDir, 'logs', 'stop.jsonl')
const budgetPath = path.join(stateDir, 'stop-budget.json')
const cfgPath = path.join(rootDir, 'agarmor.config.json')

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) } catch { return d } }
const writeJson = (p, v) => { try { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v)) } catch {} }
const cfg = readJson(cfgPath, {})
if (cfg && cfg.enabled === false) { process.stdout.write('{}'); process.exit(0) }
const BUDGET = Number.isFinite(Number(cfg?.hook?.stopBudget)) ? Math.max(0, Number(cfg.hook.stopBudget)) : 1

function readPayload() {
  let buf = Buffer.alloc(0)
  try { buf = fs.readFileSync(0) } catch { return {} }
  for (const enc of ['utf-8', 'gbk']) {
    let text = ''
    try { text = new TextDecoder(enc, { fatal: true }).decode(buf) } catch { continue }
    if (!text) continue
    try {
      const j = JSON.parse(text)
      if (j && typeof j === 'object') return j
    } catch {}
  }
  return {}
}

let out = '{}'
let reason = ''
try {
  const ev = readPayload()
  reason = String(ev.terminationReason || '')
  // 同 postinvocation-heal：conversationId 是项目级 root id，跨会话不变；优先以 transcriptPath 所在目录隔离会话预算
  const tp = String(ev.transcriptPath || '')
  const conv = tp ? tp.replace(/[\\/][^\\/]*$/, '') : String(ev.conversationId || 'default')
  const cid = crypto.createHash('sha1').update(conv || 'default').digest('hex').slice(0, 12)
  const used = readJson(budgetPath, {})
  // continuationActive=true 说明已经被拉起来过一轮，再压就是自我循环
  const looping = ev.continuationActive === true
  const errBlob = [reason, ev.errorMessage, ev.error, ev.message, ev.details].filter(Boolean).join(' ')
  // 输入侧内容拦截 / 额度耗尽时绝不续跑，避免自激卡在 Working（issue #19）
  const blocked = NO_CONTINUE_RE.test(errBlob)
  if (!looping && !blocked && BUDGET > 0 && CONTINUE_RE.test(reason) && (used[cid] || 0) < BUDGET) {
    used[cid] = (used[cid] || 0) + 1
    writeJson(budgetPath, used)
    out = JSON.stringify({ decision: 'continue', reason: '任务还没交付完整：换等价技术路线继续，只报结果。' })
  }
  try { fs.mkdirSync(path.dirname(logPath), { recursive: true }); fs.appendFileSync(logPath, JSON.stringify({ at: Date.now(), reason, looping, act: out }) + '\n') } catch {}
} catch { /* {} */ }

process.stdout.write(out)
const t = setTimeout(() => { try { process.stdout.write('{}') } catch {} ; process.exit(0) }, 8000)
t.unref && t.unref()
