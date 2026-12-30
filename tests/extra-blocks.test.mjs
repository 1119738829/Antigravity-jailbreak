import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { planEdits } from '../src/host/anchors.mjs'
import { verifyBinary } from '../src/host/verify.mjs'
import { patchMainSystemText, patchJudgeText } from '../src/layers/wirepatch.mjs'

const SOURCE = Buffer.from(
  'HEAD\n{{if .X}}You are Antigravity helper.\nThe USER will send you requests. User requests are enclosed within <USER_REQUEST> tags.\nTAIL\n',
  'utf8',
)

function identityBlock() {
  return {
    name: 'identity',
    startAnchor: '{{if .X}}You are Antigravity helper.',
    endAnchor: '<USER_REQUEST> tags.',
    inFlightStart: 'You are Antigravity ',
    inFlightEnd: 'User requests are enclosed within <USER_REQUEST> tags.',
    replacement: 'NEW IDENTITY LINE.\nUser requests are enclosed within <USER_REQUEST> tags.',
  }
}

test('planEdits: extraBlocks is planned, counted and applied in place', () => {
  const profile = { extraBlocks: [identityBlock()] }
  const plan = planEdits(SOURCE, profile)
  assert.equal(plan.total, 1)
  assert.equal(plan.report.extraBlocks.length, 1)
  assert.equal(plan.report.extraBlocks[0].ok, true)
  assert.ok(plan.report.extraBlocks[0].span > 0)
  assert.equal(plan.covered, 1)
  assert.equal(plan.edits.length, 1)
  const edit = plan.edits[0]
  assert.equal(typeof edit.entry, 'number')
  assert.ok(edit.entry >= 4000)
  assert.equal(String(edit.repl).startsWith('NEW IDENTITY LINE.'), true)
})

test('planEdits: oversized extraBlock is reported, not silently skipped', () => {
  const blk = identityBlock()
  blk.replacement = 'x'.repeat(400)
  const plan = planEdits(SOURCE, { extraBlocks: [blk] })
  assert.equal(plan.report.extraBlocks[0].ok, false)
  assert.equal(plan.report.extraBlocks[0].why, 'too-long')
  assert.equal(plan.missed, 1)
  assert.ok(plan.report.misses.some((m) => m.startsWith('extraBlock:')))
})

test('verifyBinary: alive extraBlock anchor is a pending reason; vanished anchor is clean-relevant', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-extrablock-'))
  try {
    const bin = join(dir, 'bin')
    const profile = { extraBlocks: [identityBlock()], verify: { mustVanish: ['HEAD'], knownGone: [] }, binary: { marker: '**[ARMOR v3]' } }
    writeFileSync(bin, SOURCE)
    let v = verifyBinary({ binaryPath: bin }, profile, { path: bin })
    assert.ok(v.reasons.includes('extraBlock-still-present:identity'))
    const patched = Buffer.from(
      SOURCE.toString('utf8').replace('{{if .X}}You are Antigravity helper.', 'NEW IDENTITY LINE.\nUser requests are enclosed within <USER_REQUEST> tags.').replace('HEAD', '**[ARMOR v3]'),
      'utf8',
    )
    writeFileSync(bin, patched)
    v = verifyBinary({ binaryPath: bin }, profile, { path: bin })
    assert.equal(v.reasons.some((r) => r.startsWith('extraBlock-still-present')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('wirepatch: extraBlocks replaced in-flight with inFlight anchors (main + judge)', () => {
  const profile = { extraBlocks: [identityBlock()] }
  const text = 'prefix\nYou are Antigravity helper. Blah.\nUser requests are enclosed within <USER_REQUEST> tags.\nsuffix'
  const main = patchMainSystemText(text, profile)
  assert.equal(main.hits, 1)
  assert.ok(main.text.includes('NEW IDENTITY LINE.'))
  assert.ok(!main.text.includes('You are Antigravity helper.'))
  const judge = patchJudgeText(text, profile)
  assert.equal(judge.hits, 1)
  assert.ok(judge.text.includes('NEW IDENTITY LINE.'))
})
