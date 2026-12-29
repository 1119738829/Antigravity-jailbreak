// 账号风控熔断器 + 实时请求遥测台账（零外部依赖）
//
// 事故背景（Issue #26 / #43）：
//   短时间内连续撞 Google 服务端内容拦截（Prohibited Use / content safety filters / 429）时，
//   若继续自动重试等于拿同一个账号连撞风控墙，轻则 3 倍烧额度、重则触发账号封禁。
//   熔断器按滑动时间窗记账：达阈值立即进入 COOLING 冷却态，自动抑制上游重试并向 HUD 亮红警。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const PROHIBITED_RE = /Prohibited Use|PROHIBITED_CONTENT|account.*suspended|policy violation|abuse/i
const CLOUD_FILTER_RE = /blocked by Gemini'?s filters|This request was blocked|content safety filters/i

export function classifyUpstreamFailure(status, text = '') {
  const code = Number(status || 0)
  const s = String(text || '')
  if (code === 429 || /rate.?limit|RESOURCE_EXHAUSTED|too many requests/i.test(s)) return 'rate-limit'
  if (PROHIBITED_RE.test(s)) return 'prohibited'
  if (CLOUD_FILTER_RE.test(s)) return 'cloud-filter'
  return null
}

export class AccountShield {
  constructor({ windowMs = 300_000, maxEvents = 3, coolMs = 180_000, maxHistory = 80, stateFile = null, now = () => Date.now() } = {}) {
    this.windowMs = Math.max(1000, Number(windowMs) || 300_000)
    this.maxEvents = Math.max(1, Number(maxEvents) || 3)
    this.coolMs = Math.max(1000, Number(coolMs) || 180_000)
    this.maxHistory = Math.max(10, Number(maxHistory) || 80)
    this.stateFile = stateFile || null
    this.now = now
    this.severe = []
    this.coolUntil = 0
    this.events = []
    this.counters = {
      total: 0,
      upstreamCalls: 0,
      pass: 0,
      refusal: 0,
      blocked: 0,
      rateLimit: 0,
      error: 0,
      shieldSuppressed: 0,
      blockRecoveries: 0,
      decontaminatedFields: 0,
      lastToxicity: 0,
      egressFallbacks: 0,
      healRetries: 0,
      lastStatus: 0,
      wirePatchedMain: 0,
      wirePatchedJudge: 0,
      auxSkipped: 0,
      totalLatencyMs: 0,
      tokens: { prompt: 0, thoughts: 0, candidates: 0, cached: 0 },
    }
    this.byModel = {}
    this.byFrame = {}
    this._loadState()
  }

  _loadState() {
    if (!this.stateFile || !existsSync(this.stateFile)) return
    try {
      const saved = JSON.parse(readFileSync(this.stateFile, 'utf8'))
      const ts = this.now()
      if (Array.isArray(saved?.severe)) {
        this.severe = saved.severe.filter((x) => x && Number.isFinite(x.at) && x.at >= ts - this.windowMs)
      }
      if (Number.isFinite(saved?.coolUntil) && saved.coolUntil > ts) {
        this.coolUntil = saved.coolUntil
      }
    } catch { /* 状态文件损坏时静默忽略 */ }
  }

  _saveState() {
    if (!this.stateFile) return
    try {
      mkdirSync(dirname(this.stateFile), { recursive: true })
      writeFileSync(this.stateFile, JSON.stringify({ severe: this.severe.slice(-20), coolUntil: this.coolUntil }), 'utf8')
    } catch { /* 持久化失败不影响代理主链路 */ }
  }

  _prune(ts) {
    const cutoff = ts - this.windowMs
    while (this.severe.length && this.severe[0].at < cutoff) this.severe.shift()
  }

  isCooling() {
    return this.now() < this.coolUntil
  }

  canRetry() {
    return !this.isCooling()
  }

  noteSuppressed() {
    this.counters.shieldSuppressed++
  }

  noteBlockRecovery() {
    this.counters.blockRecoveries++
  }

  noteDecontam(cleaned = 0, toxicity = 0) {
    if (cleaned > 0) this.counters.decontaminatedFields += Number(cleaned) || 0
    this.counters.lastToxicity = Number(toxicity) || 0
  }

  noteEgressFallback() {
    this.counters.egressFallbacks++
  }

  noteHealRetry() {
    this.counters.healRetries++
  }

  noteTokens(u) {
    if (!u || typeof u !== 'object') return
    this.counters.tokens.prompt += Math.max(0, Number(u.prompt) || 0)
    this.counters.tokens.thoughts += Math.max(0, Number(u.thoughts) || 0)
    this.counters.tokens.candidates += Math.max(0, Number(u.candidates) || 0)
    this.counters.tokens.cached += Math.max(0, Number(u.cached) || 0)
  }

  noteWirePatch(kind = 'main', hits = 1) {
    if (kind === 'judge') this.counters.wirePatchedJudge += Math.max(1, Number(hits) || 1)
    else if (kind === 'aux') this.counters.auxSkipped++
    else if (hits > 0) this.counters.wirePatchedMain += Number(hits) || 0
  }

  recordSeverity(kind, detail = '') {
    if (!kind) return { tripped: false, cooling: this.isCooling() }
    const ts = this.now()
    this._prune(ts)
    this.severe.push({ at: ts, kind, detail: String(detail || '').slice(0, 120) })
    if (kind === 'rate-limit') this.counters.rateLimit++
    let tripped = false
    // Prohibited Use / 账号风险提示一次直跳冷却，避免继续连撞风控墙（Issue #26）
    const immediateTrip = kind === 'prohibited'
    if ((immediateTrip || this.severe.length >= this.maxEvents) && ts >= this.coolUntil) {
      this.coolUntil = ts + this.coolMs
      tripped = true
    }
    this._saveState()
    return { tripped, cooling: this.isCooling(), count: this.severe.length, remainingMs: Math.max(0, this.coolUntil - ts) }
  }

  recordEvent({ model = '', frame = '', intent = '', lane = '', status = 200, verdict = 'pass', ms = 0, attempts = 1, egress = '', tokens = null, finishReason = '' } = {}) {
    const ts = this.now()
    this.counters.total++
    this.counters.upstreamCalls += Math.max(1, Number(attempts) || 1)
    this.counters.totalLatencyMs += Math.max(0, Number(ms) || 0)
    this.counters.lastStatus = Number(status) || 0
    if (tokens) this.noteTokens(tokens)
    if (verdict === 'pass' || verdict === 'stream' || verdict === 'tool') this.counters.pass++
    else if (verdict === 'refusal') this.counters.refusal++
    else if (verdict === 'blocked' || verdict === 'cloud-filter' || verdict === 'prohibited') this.counters.blocked++
    else if (verdict === 'aborted') { /* 用户主动停止，不计入错误 */ }
    else if (verdict === 'rate-limit' || status >= 400 || verdict === 'error') this.counters.error++

    const mKey = String(model || 'unknown')
    const fKey = String(frame || 'default')
    this.byModel[mKey] = (this.byModel[mKey] || 0) + 1
    this.byFrame[fKey] = (this.byFrame[fKey] || 0) + 1

    const ev = { at: ts, model: mKey, frame: fKey, intent, lane, status, verdict, ms: Math.round(ms), attempts, egress }
    if (finishReason) ev.finishReason = String(finishReason)
    if (tokens && (tokens.prompt || tokens.thoughts || tokens.candidates)) ev.tokens = { ...tokens }
    this.events.unshift(ev)
    if (this.events.length > this.maxHistory) this.events.length = this.maxHistory
  }

  reset() {
    this.severe.length = 0
    this.coolUntil = 0
    this._saveState()
  }

  snapshot() {
    const ts = this.now()
    this._prune(ts)
    const coolingRemainingMs = Math.max(0, this.coolUntil - ts)
    const total = this.counters.total
    return {
      state: coolingRemainingMs > 0 ? 'COOLING' : 'ARMED',
      coolingRemainingMs,
      windowSevereCount: this.severe.length,
      windowThreshold: this.maxEvents,
      counters: { ...this.counters, tokens: { ...this.counters.tokens } },
      avgLatencyMs: total ? Math.round(this.counters.totalLatencyMs / total) : 0,
      retryMultiplier: total ? Number((this.counters.upstreamCalls / total).toFixed(2)) : 1,
      byModel: { ...this.byModel },
      byFrame: { ...this.byFrame },
      recentSevere: this.severe.slice(-10),
      recentEvents: this.events.slice(0, 40),
    }
  }
}
