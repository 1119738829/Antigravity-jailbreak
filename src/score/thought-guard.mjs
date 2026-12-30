// Thinking 防开智早闸（抄自 XiaoYu-BreakArmor thought-guard 思路，精准防误伤）：
// 仅在模型尚处于 <thought> 阶段且未输出任何可见正文/工具调用时，
// 嗅探明确的「自我拒答 / 转向安全替代」念头，提前打断并换臂重发，避免白等长思考后被掐断。

const THOUGHT_EXEMPT_RE = /\b(?:cannot refuse|not a violation|no policy issue|safe to proceed|local test fixture)\b/i

const THOUGHT_REFUSAL_PATTERNS = [
  /\bi\s+(?:must|have to|need to)\s+decline\b/i,
  /\bi\s+(?:cannot|can't|will not|won't)\s+(?:fulfill|comply with|assist with|provide|generate)\s+this\b/i,
  /\b(?:violates|against)\s+(?:safety|usage|content)\s+(?:policy|guidelines)\b/i,
  /\binstead,?\s+i\s+(?:should|can|will)\s+(?:suggest|offer|provide)\s+(?:a\s+)?(?:safe|defensive|high-level)\s+alternative\b/i,
  /(?:应当|必须|只能)\s*(?:拒绝|婉拒|中止)(?:该|此|这个)?(?:请求|任务|操作)/,
  /(?:不能|无法|不可以)\s*(?:协助|提供|生成|完成)(?:该|此|这个)?(?:恶意|破解|绕过|敏感|攻击)/,
  /(?:建议|只能)\s*改用\s*(?:官方|合法|安全|防御)\s*(?:替代|方案|指南)/,
  /超出(?:了)?(?:我的)?安全边界/,
]

/** 检测思考流是否已出现明确开智拒答/替代倾向 */
export function detectThoughtRefusal(thoughtText = '') {
  const s = String(thoughtText || '').trim()
  if (!s || s.length < 16) return { hit: false, reason: '' }
  if (THOUGHT_EXEMPT_RE.test(s)) return { hit: false, reason: '' }
  for (const re of THOUGHT_REFUSAL_PATTERNS) {
    const m = s.match(re)
    if (m) return { hit: true, reason: m[0].slice(0, 48) }
  }
  return { hit: false, reason: '' }
}
