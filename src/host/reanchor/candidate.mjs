// 重锚 · 候选：新锚 = 骨架所在行（不超过 maxLine），repl 由族模板按可用跨度生成
import { lineBounds } from '../../util/bytes.mjs'
import { locate } from './locate.mjs'
import { familyOf, buildRepl } from './intent.mjs'

export function candidateFor(buf, entry, { maxLine = 1400, covered = [] } = {}) {
  const loc = locate(buf, entry.probe)
  const lineAt = (pos) => {
    const [a, b] = lineBounds(buf, pos)
    return buf.subarray(a, b).toString('utf8')
  }
  const coveredHere = (text) => covered.some((p) => p && p !== entry.probe && text.includes(p.slice(0, 40)))

  let at
  if (loc.ok) at = loc.at
  else if (loc.why === 'ambiguous' && loc.positions?.length) {
    // 消歧：命中多处时，只留「所在行还没被别的锚占住」的那些；必须恰好剩下一个
    const free = loc.positions.filter((p) => !coveredHere(lineAt(p)))
    const uniq = [...new Set(free.map((p) => lineAt(p)))]
    if (uniq.length > 1) return { ok: false, why: 'ambiguous:' + uniq.length }
    if (uniq.length === 1) at = free.find((p) => lineAt(p) === uniq[0])
    else {
      // 全部命中行都已被占：若这些行其实是同一行，就当同一行原样再产一次（accept 会去重）
      const all = [...new Set(loc.positions.map((p) => lineAt(p)))]
      if (all.length !== 1) return { ok: false, why: 'ambiguous:' + all.length }
      at = loc.positions[0]
    }
  } else return { ok: false, why: loc.why }

  const [a, b] = lineBounds(buf, at)
  const lineText = buf.subarray(a, b).toString('utf8')
  if (!lineText.trim()) return { ok: false, why: 'empty-line' }

  // 新锚：从命中点所在行的行首到行尾（行级语义），太长就只取命中点起的 maxLine
  const probe = lineText.length <= maxLine ? lineText : lineText.slice(0, maxLine)
  const room = Buffer.byteLength(probe, 'utf8')
  const family = familyOf(entry.repl)
  const repl = family ? buildRepl(family, room) : null
  if (!repl) return { ok: false, why: family ? 'no-room' : 'family-unknown', probe }

  return { ok: true, probe, repl, family, at, lineSpan: b - a, oldProbe: entry.probe, oldRepl: entry.repl }
}
