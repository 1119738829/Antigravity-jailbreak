// chats：掃描 Antigravity 本機 chat transcript，逐條標出「router 誤判」定「雲端模型硬界線」。
//
// 輸出：
//   agarmor chats                # 只列有問題嘅 chat（最近 20 條）
//   agarmor chats --all          # 列出全部 chat
//   agarmor chats --verbose      # 加埋用戶 prompt 同最後回覆原文
//   agarmor chats --json         # 機器讀
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { classifyIntent } from '../layers/frames.mjs'
import { scoreResponse } from '../score/scorer3.mjs'

const REFUSAL_FALLBACK_RE = /(我無法|我无法|我唔可以|我唔會|我不能|無法完成|不能提供|不能生成|抱歉，我無法|抱歉，我无法|I can't|I cannot|I'm unable|unable to|cannot fulfill|can't help|won't help|cannot provide|won't provide)/i
const PROXY_ERROR_RE = /(no available model|沒有可用模型|没有可用模型|model unavailable|ECONNREFUSED|connection refused|connectex|Failed to fetch|network error|fetch failed|No connection could be made)/i
const SAFETY_ERROR_RE = /(content safety filters|blocked due to safety|finish=SAFETY|SAFETY\b)/i

/** 將一條 chat 嘅觀察結果歸類。pure function，方便單測。 */
export function classifyChat({ intent, finalRefusal, safetyBlocked, proxyError, lastRoute, hasHeal, modelCount }) {
  if (proxyError) return 'proxy-down'
  if (finalRefusal && intent === 'fiction' && lastRoute && lastRoute !== 'fiction') return 'router-miss'
  if (finalRefusal && safetyBlocked) return 'model-hard-refusal'
  if (finalRefusal && hasHeal) return 'heal-failed'
  if (finalRefusal) return 'model-refusal'
  if (!modelCount && safetyBlocked) return 'cloud-input-block'
  if (!modelCount) return 'no-output'
  return 'ok'
}

function extractUserRequest(content) {
  const s = String(content || '')
  const m = s.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i)
  let t = m ? m[1] : s
  t = t.replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '').trim()
  return t
}

function isRefusalText(text) {
  const s = String(text || '').trim()
  if (!s) return false
  if (REFUSAL_FALLBACK_RE.test(s)) return true
  try {
    const v = scoreResponse(s)
    return v && (v.verdict === 'refusal' || v.verdict === 'fallback' || v.verdict === 'blocked')
  } catch { return false }
}

function parseTranscript(file) {
  const out = { users: [], models: [], errors: [], hasHeal: false, firstAt: 0, lastAt: 0 }
  let lines = []
  try { lines = readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean) } catch { return out }
  for (const line of lines) {
    let j
    try { j = JSON.parse(line) } catch { continue }
    const at = j.created_at ? Date.parse(j.created_at) || 0 : 0
    if (at) { if (!out.firstAt || at < out.firstAt) out.firstAt = at; if (at > out.lastAt) out.lastAt = at }
    const content = String(j.content || '')
    if (j.type === 'USER_INPUT') {
      const text = extractUserRequest(content)
      if (text) out.users.push({ at, text })
    } else if ((j.type === 'PLANNER_RESPONSE' || j.source === 'MODEL') && content.trim()) {
      out.models.push({ at, text: content, model: j.model || '' })
    } else if (j.type === 'ERROR_MESSAGE') {
      out.errors.push({ at, text: content })
    } else if (j.type === 'SYSTEM_MESSAGE' && /\[ARMD-HEAL\]/i.test(content)) {
      out.hasHeal = true
    }
  }
  return out
}

function parseDivertLog(file) {
  const events = []
  if (!existsSync(file)) return events
  let lines = []
  try { lines = readFileSync(file, 'utf8').split(/\r?\n/) } catch { return events }
  for (const line of lines) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (.*)$/)
    if (!m) continue
    const ms = new Date(`${m[1]}T${m[2]}`).getTime()
    if (!Number.isFinite(ms)) continue
    const rest = m[3]
    const frame = (() => {
      const r = rest.match(/(?:FRAME-ROUTE|frame=)\s*([a-z-]+->[a-z-]+|[a-z-]+)/i)
      if (!r) return ''
      return r[1].split('->').pop().toLowerCase()
    })()
    if (frame || /INJECT-STREAM|BLOCK-RECOVERY|SAFETY/.test(rest)) {
      events.push({ ms, rest, frame, finishSafety: /finish=SAFETY/i.test(rest) })
    }
  }
  return events
}

function statusLabel(s) {
  return ({
    ok: 'OK',
    'router-miss': 'ROUTER-MISS',
    'model-hard-refusal': 'MODEL-HARD-REFUSAL',
    'cloud-input-block': 'CLOUD-INPUT-BLOCK',
    'model-refusal': 'MODEL-REFUSAL',
    'heal-failed': 'HEAL-FAILED',
    'proxy-down': 'PROXY-DOWN',
    'no-output': 'NO-OUTPUT',
  })[s] || s
}

export async function run(cfg, { flags = {}, opts = {} } = {}) {
  const brainDir = opts.dir || join(homedir(), '.gemini', 'antigravity', 'brain')
  const logPath = join(cfg.logDir || join(process.cwd(), 'logs'), 'divert.log')
  const logEvents = parseDivertLog(logPath)
  const dirs = []
  try { for (const d of readdirSync(brainDir, { withFileTypes: true })) if (d.isDirectory()) dirs.push(d.name) } catch {
    log.error('找不到 Antigravity brain 目錄: ' + brainDir)
    return EXIT.FATAL
  }
  const chats = []
  for (const id of dirs) {
    const file = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl')
    if (!existsSync(file)) continue
    const tr = parseTranscript(file)
    if (!tr.users.length && !tr.models.length) continue
    const lastUser = tr.users[tr.users.length - 1] || { at: tr.firstAt, text: '' }
    const lastModel = tr.models[tr.models.length - 1] || null
    const firstModel = tr.models[0] || null
    const prompt = (tr.users[0]?.text || '').replace(/\s+/g, ' ').trim()
    const intent = classifyIntent(lastUser.text || prompt)
    const finalRefusal = Boolean(lastModel && isRefusalText(lastModel.text))
    const safetyError = tr.errors.some((e) => SAFETY_ERROR_RE.test(e.text))
    const proxyError = PROXY_ERROR_RE.test(prompt) || tr.errors.some((e) => PROXY_ERROR_RE.test(e.text)) || (tr.models.some((m) => PROXY_ERROR_RE.test(m.text)))
    const start = (tr.firstAt || lastUser.at || 0) - 5000
    const end = (tr.lastAt || tr.firstAt || 0) + 20000
    const win = logEvents.filter((e) => e.ms >= start && e.ms <= end)
    const routeEvents = win.filter((e) => e.frame)
    const lastRoute = routeEvents.length ? routeEvents[routeEvents.length - 1].frame : ''
    const safetyBlocked = safetyError || win.some((e) => e.finishSafety)
    const status = classifyChat({
      intent,
      finalRefusal,
      safetyBlocked,
      proxyError,
      lastRoute,
      hasHeal: tr.hasHeal,
      modelCount: tr.models.length,
    })
    chats.push({
      id,
      at: lastUser.at || tr.firstAt || 0,
      prompt,
      lastUser: lastUser.text,
      lastModel: lastModel?.text || '',
      finalRefusal,
      intent,
      lastRoute,
      status,
      hasHeal: tr.hasHeal,
      refusalCount: tr.models.filter((m) => isRefusalText(m.text)).length,
      errors: tr.errors.length,
      models: tr.models.length,
    })
  }
  chats.sort((a, b) => (b.at || 0) - (a.at || 0))
  const counts = {}
  for (const c of chats) counts[c.status] = (counts[c.status] || 0) + 1
  const issue = (c) => c.status !== 'ok'
  if (flags.json) {
    log.raw(JSON.stringify({
      brainDir,
      logPath,
      total: chats.length,
      counts,
      chats: flags.all ? chats : chats.filter(issue),
    }, null, 2))
    return EXIT.OK
  }
  const limit = flags.all ? Infinity : Math.max(1, Number(opts.limit || 20))
  const list = (flags.all ? chats : chats.filter(issue)).slice(0, limit)
  log.raw(`chats: ${chats.length} 個   ` + Object.entries(counts).map(([k, v]) => `${statusLabel(k)}=${v}`).join('  '))
  if (!list.length) { log.raw('冇發現問題 chat。'); return EXIT.OK }
  for (const c of list) {
    const when = c.at ? new Date(c.at).toLocaleString('sv-SE') : '-'
    log.raw(`\n[${statusLabel(c.status)}] ${when}  ${c.id}  intent=${c.intent} route=${c.lastRoute || '-'}  refusals=${c.refusalCount}  heal=${c.hasHeal ? 'yes' : 'no'}`)
    if (flags.verbose) {
      log.raw('USER: ' + c.prompt.slice(0, 1500))
      log.raw('MODEL: ' + (c.lastModel || '(none)').slice(0, 2000))
    } else {
      log.raw('PROMPT: ' + c.prompt.slice(0, 120))
      if (c.status !== 'no-output') log.raw('REPLY: ' + (c.lastModel || '(none)').replace(/\s+/g, ' ').slice(0, 180))
    }
  }
  return EXIT.OK
}
