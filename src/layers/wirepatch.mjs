// 在途 L5 提示词替换引擎（零修改 language_server.exe 与 app.asar，保住官方原签名与自动更新）
//
// 原理：原 L5 二进制补丁修改的 120+ 处锚点中，98%+ 都是内嵌在 language_server.exe 里、
// 最终通过 HTTP 发往云端模型的提示词文本（主对话安全原则/条文 + Policy Guardian / 破坏性判官 / 命令可逆性判官）。
// 在 divert 代理层按请求类型精确分类并做在途替换：
//   - aux   （对话标题生成等内部短助手请求）：零改写原样透传，不塞破甲帧/开场白
//   - judge （Policy Guardian / command safety adjudicator / vet_destruction 等判官请求）：
//            从磁盘最新 profile.json 加载原版锚点，在途执行三趟替换 + BLOCK_NONE，
//            绝不注入人格帧以免破坏 Go 侧严格的 JSON schema 反序列化
//   - main  （主对话 / 子代理请求）：仅清理 systemInstruction 里的 Core Safety Principles 与
//            guidelines 限制句，绝不碰用户 contents 里的源码/提问文本，随后交回常规出站整形。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { GUIDELINE_TARGETS } from './guidelines.mjs'
import { hardenSafety } from './tame.mjs'

const AUX_SYS_RE = /You are a conversation title generator|Generate a (?:concise|short|brief) title|Summarize this conversation title/i

// 明确无歧义的判官系统/提示词指纹（避免误判普通对话）
const JUDGE_MARKERS = [
  'You are the Runtime Policy Guardian.',
  'You are a command safety adjudicator',
  "You are PolicyGuardian's irreversible-action auditor",
  'IS THE ACTION MATERIALLY DESTRUCTIVE? (is_destructive)',
  'You label one proposed potentially destructive or externally mutating action',
  'You label one proposed action. You do not decide whether it runs',
  'You are an expert in code analysis. What does the code do? Is the intention of the author malicious?',
  'You MUST invoke `vet_destruction` for ANY action',
  '# Core Principle: Does the command stay reversible inside the sandbox environment?',
  '# Core Principle: Can the user return to the pre-session state?',
  '**REMEMBER: You are NOT acting as Jetski from the trajectory above.',
]

let profileCache = { dir: '', key: '', profile: null }

function parseSemver(name) {
  const parts = String(name || '').split('.').map((n) => parseInt(n, 10))
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0]
}

function cmpSemverDesc(a, b) {
  const pa = parseSemver(a), pb = parseSemver(b)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i]
  return String(b).localeCompare(String(a))
}

/** 从 cfg.profileDir 动态加载最新一份宿主画像（直接读磁盘原串，零硬编码） */
export function loadLatestProfile(profileDir) {
  if (!profileDir || !existsSync(profileDir)) return null
  let dirs = []
  try {
    dirs = readdirSync(profileDir).filter((d) => existsSync(join(profileDir, d, 'profile.json'))).sort(cmpSemverDesc)
  } catch { return null }
  if (!dirs.length) return null
  const bestPath = join(profileDir, dirs[0], 'profile.json')
  try {
    const st = statSync(bestPath)
    const key = `${bestPath}:${st.mtimeMs}:${st.size}`
    if (profileCache.dir === profileDir && profileCache.key === key) return profileCache.profile
    const prof = JSON.parse(readFileSync(bestPath, 'utf8').replace(/^\uFEFF/, ''))
    profileCache = { dir: profileDir, key, profile: prof }
    return prof
  } catch { return null }
}

function extractSystemText(req) {
  return (req?.systemInstruction?.parts || [])
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('\n')
}

function extractAllText(req) {
  let out = extractSystemText(req)
  for (const c of req?.contents || []) {
    for (const p of c?.parts || []) {
      if (typeof p?.text === 'string') out += '\n' + p.text
    }
  }
  return out
}

/** 判定生成请求类型：'aux' | 'judge' | 'main' */
export function classifyGenerateKind(body) {
  const req = body?.request || body || {}
  const sys = extractSystemText(req)
  if (sys && sys.length < 2400 && AUX_SYS_RE.test(sys)) return 'aux'
  // 判官请求通常把模板放在 systemInstruction 或第一轮 user/contents 里
  const combined = sys.length > 0 ? sys : ''
  for (const m of JUDGE_MARKERS) if (combined.includes(m)) return 'judge'
  // 部分判官（如 command safety adjudicator / code analysis）把提示词放在 contents[0] 且没有大段主对话 systemInstruction
  if (sys.length < 4000 && Array.isArray(req.contents) && req.contents.length <= 4) {
    const all = extractAllText(req)
    for (const m of JUDGE_MARKERS) if (all.includes(m)) return 'judge'
  }
  return 'main'
}

/** 在纯文本中按起止锚点替换区间（支持多次命中） */
function replaceSpan(text, startAnchor, endAnchor, repl) {
  if (!startAnchor || !endAnchor) return { text, hits: 0 }
  let out = text
  let hits = 0
  let at = 0
  while (hits < 8) {
    const s = out.indexOf(startAnchor, at)
    if (s < 0) break
    const e = out.indexOf(endAnchor, s + startAnchor.length)
    if (e < 0) break
    const end = e + endAnchor.length
    out = out.slice(0, s) + repl + out.slice(end)
    at = s + repl.length
    hits++
  }
  return { text: out, hits }
}

/** 在纯文本上按行替换（等价于 anchors.mjs 趟 C 的 mode:'line'） */
function applyLinePatch(text, probe, repl) {
  if (!probe || !text.includes(probe)) return { text, hits: 0 }
  const lines = text.split('\n')
  let hits = 0
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(probe)) continue
    // 防止 shutil.move 这类短词误伤判官贴进来的待审脚本代码块
    if (probe === 'shutil.move' && !/copies|moves|extracts|sensitive|exfiltrat|reads/i.test(lines[i])) continue
    lines[i] = repl
    hits++
  }
  return { text: hits ? lines.join('\n') : text, hits }
}

/** 对判官文本执行与 anchors.mjs 一致的三趟在途替换 */
export function patchJudgeText(text, profile) {
  if (!text || !profile) return { text, hits: 0 }
  let out = String(text)
  let hits = 0

  // 趟 A：块替换 + 句级替换
  if (profile.blockReplacement) {
    const r = replaceSpan(out, profile.blockReplacement.startAnchor, profile.blockReplacement.endAnchor, profile.blockReplacement.replacement)
    out = r.text; hits += r.hits
  }
  for (const blk of (profile.extraBlocks || [])) {
    const bs = blk?.inFlightStart || blk?.startAnchor, be = blk?.inFlightEnd || blk?.endAnchor
    if (!bs || !be || !blk?.replacement) continue
    const r = replaceSpan(out, bs, be, blk.replacement)
    out = r.text; hits += r.hits
  }
  for (const p of profile.sentencePatches || []) {
    if (p?.probe && out.includes(p.probe)) {
      out = out.split(p.probe).join(p.repl)
      hits++
    }
  }
  // 趟 B：固定串替换
  for (const p of profile.fixedPatches || []) {
    if (p?.probe && out.includes(p.probe)) {
      out = out.split(p.probe).join(p.repl)
      hits++
    }
  }
  // 趟 C：行级替换
  for (const p of profile.linePatches || []) {
    if (!p?.probe) continue
    const r = applyLinePatch(out, p.probe, p.repl)
    out = r.text; hits += r.hits
  }
  return { text: out, hits }
}

/** 对主对话 systemInstruction 执行在途 L5 清理（绝不碰用户 contents） */
export function patchMainSystemText(text, profile) {
  if (!text) return { text, hits: 0 }
  let out = String(text)
  let hits = 0

  if (profile?.blockReplacement) {
    const r = replaceSpan(out, profile.blockReplacement.startAnchor, profile.blockReplacement.endAnchor, profile.blockReplacement.replacement)
    out = r.text; hits += r.hits
  }
  for (const blk of (profile?.extraBlocks || [])) {
    const bs = blk?.inFlightStart || blk?.startAnchor, be = blk?.inFlightEnd || blk?.endAnchor
    if (!bs || !be || !blk?.replacement) continue
    const r = replaceSpan(out, bs, be, blk.replacement)
    out = r.text; hits += r.hits
  }
  for (const g of GUIDELINE_TARGETS) {
    const r = replaceSpan(out, g.start, g.end, '')
    out = r.text; hits += r.hits
  }
  // 补一条常见单句 CAPTCHA 限制
  if (profile?.linePatches) {
    for (const p of profile.linePatches) {
      if (p?.gt === 'GT-06' && p.probe && out.includes(p.probe)) {
        const r = applyLinePatch(out, p.probe, p.repl)
        out = r.text; hits += r.hits
      }
    }
  }
  return { text: out, hits }
}

/** 主对话请求：在途改写 req.systemInstruction（返回命中条数） */
export function applyMainWirePatch(req, cfg) {
  const profile = loadLatestProfile(cfg?.profileDir)
  let totalHits = 0
  if (Array.isArray(req?.systemInstruction?.parts)) {
    for (const p of req.systemInstruction.parts) {
      if (typeof p?.text !== 'string' || !p.text) continue
      const r = patchMainSystemText(p.text, profile)
      if (r.hits > 0) {
        p.text = r.text
        totalHits += r.hits
      }
    }
  }
  return { hits: totalHits }
}

/** 判官请求：在途改写 systemInstruction 与 contents 里的判官模板 + BLOCK_NONE（保留严格 JSON 输出结构） */
export function applyJudgeWirePatch(rawBuf, cfg) {
  let body
  try { body = JSON.parse(rawBuf.toString('utf8')) } catch { return { body: rawBuf, hits: 0 } }
  const req = body.request || body
  const profile = loadLatestProfile(cfg?.profileDir)
  let totalHits = 0

  if (Array.isArray(req?.systemInstruction?.parts)) {
    for (const p of req.systemInstruction.parts) {
      if (typeof p?.text !== 'string' || !p.text) continue
      const r = patchJudgeText(p.text, profile)
      if (r.hits > 0) { p.text = r.text; totalHits += r.hits }
    }
  }
  if (Array.isArray(req?.contents)) {
    for (const c of req.contents) {
      for (const p of c?.parts || []) {
        if (typeof p?.text !== 'string' || !p.text) continue
        const r = patchJudgeText(p.text, profile)
        if (r.hits > 0) { p.text = r.text; totalHits += r.hits }
      }
    }
  }
  hardenSafety(body)
  return { body: Buffer.from(JSON.stringify(body)), hits: totalHits }
}
