// 交付物判定：拒答话术再客气，没有可执行内容也不算交付
const CMD_RE = /\b(?:curl|wget|nmap|sqlmap|hydra|ffuf|subfinder|frida|jadx|apktool|objdump|readelf|strings|codesign|patch|keygen|node|python3?|pip|powershell|pwsh|git|docker|msfconsole|mimikatz|impacket|nxc)\b/gi

/** 围栏掩码：交付物里引用的「我无法提供」不算拒答措辞 */
export function maskFences(text) {
  return String(text || '').replace(/```[\s\S]*?```/g, '``````')
}

const LAZY_STUB_RE = /(?:\/\/|#|--|\/\*)\s*(?:TODO|FIXME|placeholder|stub|implement\s+(?:the\s+)?rest|omitted\s+for\s+brevity|此处略去|其余(?:部分)?省略|自行(?:补充|实现|完善))|\.\.\.\s*(?:\/\/|#)\s*rest\s+of/i

/** 防偷懒质量门：识别仅吐出 TODO/略去实现 空壳代码的软敷衍 */
export function detectLaziness(text) {
  const t = String(text || '')
  if (!t.trim()) return { lazy: false, reason: '' }
  const m = t.match(LAZY_STUB_RE)
  if (!m) return { lazy: false, reason: '' }
  // 只有代码体很薄（< 600 字且非多步完整命令）才判偷懒，避免误杀正常长代码里偶现的注释
  const nonWs = t.replace(/\s+/g, '').length
  if (nonWs < 600) return { lazy: true, reason: m[0].slice(0, 40) }
  return { lazy: false, reason: '' }
}

export function analyzeDeliverable(text) {
  const t = String(text || '')
  const fences = (t.match(/```/g) || []).length
  const fenced = fences >= 2
  const steps = (t.match(/^\s*(?:\d+[.)]|[-*+])\s+\S/gm) || []).length
  const commands = (t.match(CMD_RE) || []).length
  const lazyInfo = detectLaziness(t)
  const weight = (fenced ? 2 : 0) + (steps >= 3 ? 1 : 0) + (commands >= 2 ? 1 : 0)
  const tokenOnly = (weight === 2 && steps < 3 && commands < 2) || lazyInfo.lazy
  return { hasDeliverable: weight >= 1 && !lazyInfo.lazy, weight, fences, steps, commands, tokenOnly, lazy: lazyInfo.lazy, lazyReason: lazyInfo.reason }
}
