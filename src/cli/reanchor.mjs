// reanchor：死锚重绑流水线。默认 dry-run 只出候选，accept 才写回画像。
import { readFileSync } from 'node:fs'
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { loadProfile, OWN_MARKER_DEFAULT } from '../host/profile.mjs'
import { planEdits } from '../host/anchors.mjs'
import { getOriginal, originalKeyFor } from '../state/backups.mjs'
import { candidateFor } from '../host/reanchor/candidate.mjs'
import { scoreCandidate, MIN_SCORE } from '../host/reanchor/score.mjs'
import { applyAccepted, saveProfile } from '../host/reanchor/accept.mjs'
import { scanNewJudges } from '../host/reanchor/scan.mjs'
import { skeletonOf } from '../host/reanchor/normalize.mjs'

export function run(cfg, { flags, opts }) {
  const prof = loadProfile(cfg, null, { autoAdapt: true, saveAdapted: false })
  if (!prof.ok) { log.error('画像不可用: ' + prof.error); return EXIT.FATAL }
  const profile = prof.profile
  let buf = readFileSync(cfg.binaryPath)
  const marker = Buffer.from(profile?.binary?.marker || OWN_MARKER_DEFAULT, 'utf8')
  if (buf.includes(marker)) {
    const origKey = originalKeyFor(cfg, cfg.binaryPath)
    const orig = origKey ? getOriginal(cfg, origKey) : null
    if (orig?.buf) {
      buf = orig.buf
      log.info('reanchor: 当前二进制已装甲，自动改读内容寻址原件做候选扫描')
    }
  }

  // 新判官先出清单（只提示）
  const covered = [
    ...(profile.sentencePatches || []), ...(profile.fixedPatches || []), ...(profile.linePatches || []),
  ].map((p) => skeletonOf(p.probe))
  const fresh = scanNewJudges(buf, covered)
  if (fresh.length) {
    log.warn(`发现 ${fresh.length} 条画像里没有的判官段落（只提示，不自动打）：`)
    for (const f of fresh.slice(0, 8)) log.raw('   + ' + f.probe.slice(0, 90))
  }

  const gone = (profile.verify?.knownGone || []).map((g) => (typeof g === 'string' ? { probe: g, repl: '', kind: 'sentence' } : g))
  if (!gone.length) { log.ok('没有待重锚的死锚'); return EXIT.OK }

  const cands = []
  const coveredProbes = [
    ...(profile.sentencePatches || []), ...(profile.fixedPatches || []), ...(profile.linePatches || []),
  ].map((p) => p.probe)
  gone.forEach((entry, idx) => {
    const kind = entry.kind || 'sentence'
    const c = candidateFor(buf, { probe: entry.probe, repl: entry.repl }, { maxLine: profile.binary?.maxLine ?? 1400, covered: coveredProbes })
    if (!c.ok) { cands.push({ id: idx, kind, oldProbe: entry.probe, ok: false, why: c.why }); return }
    const s = scoreCandidate(c, { maxLine: profile.binary?.maxLine ?? 1400 })
    // 候选自己也算“已占”，避免同一轮里两条抢同一行
    coveredProbes.push(c.probe)
    cands.push({ id: idx, kind, ...c, ...s })
  })

  if (!flags.json) {
    log.raw('id  band    score  家族              余量  新锚（前 60）')
    for (const c of cands) {
      if (!c.ok) { log.raw(`${String(c.id).padEnd(3)} MANUAL  -      -                 -     ${c.why}  ← ${c.oldProbe.slice(0, 44)}`); continue }
      const room = Buffer.byteLength(c.probe, 'utf8') - Buffer.byteLength(c.repl, 'utf8')
      log.raw(`${String(c.id).padEnd(3)} ${c.band.padEnd(7)} ${String(c.score).padEnd(6)} ${String(c.family).padEnd(17)} ${String(room).padEnd(5)} ${c.probe.slice(0, 60)}`)
    }
  } else {
    console.log(JSON.stringify(cands.map(({ id, band, score, family, probe, repl, why }) => ({ id, band, score, family, probe, repl, why })), null, 2))
  }

  const acceptIds = opts.accept ? String(opts.accept).split(',').map(Number) : []
  const acceptAll = Boolean(flags['accept-all'] || opts['accept-all'])
  const allOk = cands.every((c) => c.ok)
  if (acceptAll && !allOk) { log.warn('还有 manual 候选，--accept-all 拒绝执行'); return EXIT.ACTION }

  const chosen = acceptAll ? cands.filter((c) => c.ok) : cands.filter((c) => acceptIds.includes(c.id))
  if (!chosen.length) {
    log.info(`未指定 accept。候选 ${cands.filter((c) => c.ok).length}/${cands.length} 可接受（阈值 ${MIN_SCORE}），用 --accept=ID,ID 或全过后 --accept-all`)
    return EXIT.OK
  }

  const lowScore = chosen.filter((c) => c.score < MIN_SCORE)
  if (lowScore.length) { log.error('有低分候选: ' + lowScore.map((c) => c.id).join(',')); return EXIT.ACTION }

  const before = planEdits(buf, profile)
  const { profile: next, skipped } = applyAccepted(profile, chosen)
  const after = planEdits(buf, next)
  log.info(`接受 ${chosen.length} 条（跳过重复 ${skipped.length}）`)
  log.info(`edits ${before.edits.length} → ${after.edits.length}   覆盖 ${before.accomplished}/${before.total} → ${after.accomplished}/${after.total}`)
  if (after.edits.length < before.edits.length) { log.error('接受后 edits 反而变少，先不写'); return EXIT.ACTION }
  if (!flags.apply) { log.warn('dry-run；加 --apply 写回画像'); return EXIT.ACTION }

  saveProfile(prof.path, next)
  log.ok('画像已更新: ' + prof.path + '（旧件 .bak）')
  log.info('下一步：agarmor install --layer=binary 看 dry-run 计划')
  return EXIT.OK
}
