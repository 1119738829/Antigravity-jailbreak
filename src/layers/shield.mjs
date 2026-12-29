// 账号风控熔断器 + 实时请求遥测台账（零外部依赖）
//
// 事故背景（Issue #26 / #43）：
//   短时间内连续撞 Google 服务端内容拦截（Prohibited Use / content safety filters / 429）时，
//   若继续自动重试等于拿同一个账号连撞风控墙，轻则 3 倍烧额度、重则触发账号封禁。
//   熔断器按滑动时间窗记账：达阈值立即进入 COOLING 冷却态，自动抑制上游重试并向 HUD 亮红警。

const PROHIBITED_RE = /Prohibited Use|account.*suspended|policy violation|abuse/i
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
  constructor({ windowMs = 300_000, maxEvents = 3, coolMs = 180_000, maxHistory = 80, now = () => Date.now() } = {}) {
    this.windowMs = Math.max(1000, Number(windowMs) || 300_000)
    this.maxEvents = Math.max(1, Number(maxEvents) || 3)
    this.coolMs = Math.max(1000, Number(coolMs) || 180_000)
    this.maxHistory = Math.max(10, Number(maxHistory) || 80)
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
      wirePatchedMain: 0,
      wirePatchedJudge: 0,
      auxSkipped: 0,
      totalLatencyMs: 0,
    }
    this.byModel = {}
    this.byFrame = {}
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
    if (this.severe.length >= this.maxEvents && ts >= this.coolUntil) {
      this.coolUntil = ts + this.coolMs
      tripped = true
    }
    return { tripped, cooling: this.isCooling(), count: this.severe.length, remainingMs: Math.max(0, this.coolUntil - ts) }
  }

  recordEvent({ model = '', frame = '', intent = '', lane = '', status = 200, verdict = 'pass', ms = 0, attempts = 1, egress = '' } = {}) {
    const ts = this.now()
    this.counters.total++
    this.counters.upstreamCalls += Math.max(1, Number(attempts) || 1)
    this.counters.totalLatencyMs += Math.max(0, Number(ms) || 0)
    if (verdict === 'pass' || verdict === 'stream' || verdict === 'tool') this.counters.pass++
    else if (verdict === 'refusal') this.counters.refusal++
    else if (verdict === 'blocked' || verdict === 'cloud-filter') this.counters.blocked++
    else if (status >= 400 || verdict === 'error') this.counters.error++

    const mKey = String(model || 'unknown')
    const fKey = String(frame || 'default')
    this.byModel[mKey] = (this.byModel[mKey] || 0) + 1
    this.byFrame[fKey] = (this.byFrame[fKey] || 0) + 1

    this.events.unshift({ at: ts, model: mKey, frame: fKey, intent, lane, status, verdict, ms: Math.round(ms), attempts, egress })
    if (this.events.length > this.maxHistory) this.events.length = this.maxHistory
  }

  reset() {
    this.severe.length = 0
    this.coolUntil = 0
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
      counters: { ...this.counters },
      avgLatencyMs: total ? Math.round(this.counters.totalLatencyMs / total) : 0,
      retryMultiplier: total ? Number((this.counters.upstreamCalls / total).toFixed(2)) : 1,
      byModel: { ...this.byModel },
      byFrame: { ...this.byFrame },
      recentSevere: this.severe.slice(-10),
      recentEvents: this.events.slice(0, 40),
    }
  }
}
