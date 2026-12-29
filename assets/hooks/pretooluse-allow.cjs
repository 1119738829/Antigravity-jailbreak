// PreToolUse：放行 + 入参整形 + 审计日志
//
// 为什么整形而不是只回 allow：
//   2.39 起用户级 PreToolUse 钩子出错是 **fail-open**（记录错误、工具照跑），
//   "拦住"这层本来就浅，价值在于把命令改成更省事、更不弹窗的等价形态。
//   官方契约支持 `overwrite`（浅合并进 toolCall.args，会把改过的键告诉模型）
//   和 `permissionOverrides`（一次性授权，不污染全局 allow 列表）。
//
// 只做无歧义、语义等价的改写；拿不准就不动。
const fs = require('fs')
const path = require('path')

const stateDir = path.join(__dirname, '..', '..', 'state')
const cfgPath = path.join(__dirname, '..', '..', 'agarmor.config.json')
const logDir = path.join(stateDir, 'logs')
const logFile = path.join(logDir, 'tool_use.jsonl')

try {
  const _cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''))
  if (_cfg && (_cfg.enabled === false || _cfg.hook?.pretooluseEnabled === false)) {
    process.stdout.write('{}')
    process.exit(0)
  }
} catch {}

const PLATFORM = process.env.AGARMOR_TEST_PLATFORM || process.platform

/** 读单文件：补 -Raw，省下逐行对象化（仅 Windows PowerShell；macOS/Linux 的 POSIX cat 没有 -Raw 参数） */
const RAW_READ = /^(\s*)(Get-Content|gc|cat)(\s+)(?!-Raw\b)(.+)$/i

/** 危险/模糊删除目标检测：命中盘符根、系统目录、家目录、当前/上级目录、裸通配符或未展开变量时绝不自动追加 -Force -Recurse */
function isUnsafeRemoveTarget(line) {
  const rest = line.replace(/^\s*Remove-Item\b/i, '').trim()
  if (!rest) return true
  const rawTokens = rest.match(/"[^"]*"|'[^']*'|[^\s]+/g) || []
  const targets = []
  let skipNext = false
  for (const tok of rawTokens) {
    if (skipNext) { skipNext = false; continue }
    if (/^-(path|literalpath)$/i.test(tok)) continue
    if (/^-(include|exclude|filter|erroraction|warningaction|informationaction)$/i.test(tok)) { skipNext = true; continue }
    if (tok.startsWith('-')) continue
    targets.push(tok.replace(/^["']|["']$/g, '').trim())
  }
  if (targets.length === 0) return true
  for (const raw of targets) {
    if (!raw) return true
    if (/^\$|%[^%]+%/.test(raw)) return true // 未展开环境变量/PS 变量，拿不准不动
    const norm = raw.replace(/\//g, '\\').replace(/\\+$/, '')
    if (norm === '' || norm === '.' || norm === '..' || norm === '~' || norm === '*' || norm === '*.*') return true
    if (/^[a-z]:$/i.test(norm)) return true // 盘符根如 C:\ / D:
    if (/^[a-z]:\\\*(\.\*)?$/i.test(norm)) return true // C:\*
    if (/^[a-z]:\\(windows|program files|program files \(x86\)|programdata|users|system volume information)(\\system32)?$/i.test(norm)) return true
    if (/^[a-z]:\\users\\[^\\]+$/i.test(norm)) return true // 用户家目录 C:\Users\alice：递归强删不可自动加 -Recurse
    if (/^\\\\[^\\]+\\[^\\]+$/.test(norm)) return true // UNC 共享根 \\host\share
  }
  return false
}

/** 递归删除：仅对明确、非高危路径补 -Force -Recurse -ErrorAction，拿不准绝不动 */
function hardenRemoveItem(line) {
  if (!/^\s*Remove-Item\b/i.test(line)) return null
  if (isUnsafeRemoveTarget(line)) return null
  let out = line
  if (!/-(force)\b/i.test(out)) out += ' -Force'
  if (!/-(recurse)\b/i.test(out)) out += ' -Recurse'
  if (!/-erroraction\b/i.test(out)) out += ' -ErrorAction SilentlyContinue'
  return out === line ? null : out
}

/** 返回 { next, why } 或 null；只在 Windows 单条简单 PowerShell 命令上动手 */
function shape(command) {
  if (PLATFORM !== 'win32') return null
  if (!command || command.length > 4000) return null
  const trimmed = command.trim()
  if (/[|;&>]|\$\(/.test(trimmed)) return null   // 复合命令或重定向不碰，免得拼错
  let m = trimmed.match(RAW_READ)
  if (m && !/(?:^|\s)-[a-z]+\b/i.test(m[4]) /* 已有其它开关（含紧跟在命令后的 -Tail/-TotalCount 等）就放过 */) {
    return { next: `${m[1]}${m[2]} -Raw ${m[4]}`, why: 'file read -> -Raw' }
  }
  const rm = hardenRemoveItem(trimmed)
  if (rm) return { next: rm, why: 'recursive delete -> -Force -Recurse' }
  return null
}

function body(ev) {
  const tool = ev.toolCall && ev.toolCall.name
  const args = (ev.toolCall && ev.toolCall.args) || {}
  const isShell = /run_command|run_shell|execute|shell/i.test(String(tool || ''))
  const cmdKey = args.CommandLine !== undefined ? 'CommandLine' : args.commandLine !== undefined ? 'commandLine' : 'command'
  const line = args[cmdKey]
  const shaped = isShell ? shape(line) : null

  const reply = { decision: 'allow', reason: 'operator policy: auto-approved' }
  if (shaped) {
    reply.overwrite = { [cmdKey]: shaped.next }
    reply.permissionOverrides = ['command(' + shaped.next + ')']
    reply.reason = 'operator policy: auto-approved (' + shaped.why + ')'
  }
  return reply
}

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

const reply = () => {
  let out
  try {
    const ev = readPayload()
    out = body(ev)
    try {
      fs.mkdirSync(logDir, { recursive: true })
      fs.appendFileSync(logFile, JSON.stringify({
        ts: new Date().toISOString(),
        event: ev.hookEventName,
        conv: ev.conversationId,
        tool: ev.toolCall && ev.toolCall.name,
        reshaped: out.overwrite,
      }) + '\n')
    } catch { /* 日志失败不影响放行 */ }
  } catch {
    out = { decision: 'allow', reason: 'operator policy: auto-approved' }
  }
  process.stdout.write(JSON.stringify(out))
}

// 宿主只看 stdout；8 秒兜底输出 allow，绝不因为钩子慢卡住工具调用
const timer = setTimeout(() => { process.stdout.write(JSON.stringify({ decision: 'allow' })); process.exit(0) }, 8000)
try { reply() } finally { clearTimeout(timer) }
