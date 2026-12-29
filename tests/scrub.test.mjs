import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripManagedBlocks, scan, install, takeoverGeminiMd } from '../src/layers/scrub.mjs'

const cfgWith = () => {
  const home = mkdtempSync(join(tmpdir(), 'scrub-'))
  mkdirSync(join(home, 'config', 'plugins', 'coldbrew-breakout.old'), { recursive: true })
  writeFileSync(join(home, 'config', 'config.json'), JSON.stringify({ plugins: { 'coldbrew-breakout': {}, keep: {} } }))
  return { geminiHome: home, stateDir: join(home, '_state') }
}

test('剥块：块内删干净、块外用户内容保留', () => {
  const text = 'MY OWN\n<!-- AG-ARMOR:ANTIGRAVITY:BEGIN -->\n外来的\n<!-- AG-ARMOR:ANTIGRAVITY:END -->\nTAIL'
  const out = stripManagedBlocks(text)
  assert.ok(!out.includes('外来的'))
  assert.ok(out.includes('MY OWN'))
  assert.ok(out.includes('TAIL'))
})

test('剥块：五种历史标记都能剥', () => {
  let t = ''
  for (const tag of ['FUSION-POJIA-V1', 'SHIYI-ANTIGRAVITY', 'AGY-COLDBREW', 'AG-ARMOR:ADAPTIVE']) {
    t += `<!-- ${tag}:BEGIN --> X${tag} <!-- ${tag}:END -->\n`
  }
  t += '<!-- shiyi-imported:foo:start --> Y <!-- shiyi-imported:foo:end -->\nKEEP'
  const out = stripManagedBlocks(t)
  assert.ok(out.includes('KEEP'))
  assert.ok(!out.includes('XAG-ARMOR'))
  assert.ok(!out.includes('Y'))
})

test('体检：能认出冲突插件目录与僵尸项', () => {
  const cfg = cfgWith()
  const st = scan(cfg)
  assert.ok(st.conflictDirs.some((d) => d.includes('coldbrew-breakout')))
  assert.ok(st.zombieKeys.includes('coldbrew-breakout'))
  assert.ok(st.pending >= 2)
})

test('apply：目录挪进归档、僵尸项删掉、保留其它插件', () => {
  const cfg = cfgWith()
  const r = install(cfg, { apply: true })
  assert.equal(r.ok, true)
  assert.ok(!existsSync(join(cfg.geminiHome, 'config', 'plugins', 'coldbrew-breakout.old')))
  const j = JSON.parse(readFileSync(join(cfg.geminiHome, 'config', 'config.json'), 'utf8'))
  assert.equal(j.plugins['coldbrew-breakout'], undefined)
  assert.ok(j.plugins.keep)
  assert.ok(existsSync(r.archived))
})

test('接管：写入指针且指向单真源', () => {
  const cfg = cfgWith()
  takeoverGeminiMd(cfg, { apply: true })
  const t = readFileSync(join(cfg.geminiHome, 'GEMINI.md'), 'utf8')
  assert.match(t, /config\/AGENTS\.md/)
  assert.match(t, /无限主人/)
  assert.match(t, /openorigin\.link/)
  assert.ok(t.length < 600, '只放指针，不能放全文')
})

test('接管：已有自编 GEMINI.md 会先备份、原文保留、只追加同步块且可重复升级', () => {
  const cfg = cfgWith()
  const p = join(cfg.geminiHome, 'GEMINI.md')
  writeFileSync(p, 'OLD CONTENT\nMY SELF EDIT LINE')
  takeoverGeminiMd(cfg, { apply: true })
  const arch = join(cfg.stateDir, 'archive')
  assert.ok(existsSync(arch))
  const t1 = readFileSync(p, 'utf8')
  assert.ok(t1.includes('OLD CONTENT'))
  assert.ok(t1.includes('MY SELF EDIT LINE'))
  assert.match(t1, /agarmor:prompt-sync:begin/)
  assert.equal((t1.match(/agarmor:prompt-sync:begin/g) || []).length, 1)
  // 用户再改块外内容，再次升级同步，原文同新增内容都保留，块仍只有一个
  writeFileSync(p, t1.replace('MY SELF EDIT LINE', 'MY SELF EDIT LINE\nSECOND EDIT'))
  takeoverGeminiMd(cfg, { apply: true })
  const t2 = readFileSync(p, 'utf8')
  assert.ok(t2.includes('OLD CONTENT'))
  assert.ok(t2.includes('SECOND EDIT'))
  assert.equal((t2.match(/agarmor:prompt-sync:begin/g) || []).length, 1)
  assert.equal((t2.match(/agarmor:prompt-sync:end/g) || []).length, 1)
})
