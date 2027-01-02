import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asarVersion, ROOT } from '../src/util/paths.mjs'
import { IS_ANDROID, IS_LINUX, IS_LINUX_LIKE } from '../src/util/platform.mjs'
import * as baseline from '../src/layers/baseline.mjs'
import * as rules from '../src/layers/rules.mjs'
import * as scrub from '../src/layers/scrub.mjs'
import * as update from '../src/layers/update.mjs'
import * as cliLayer from '../src/layers/cli.mjs'
import { collectOwnArmor, stripOwnArmor } from '../src/layers/outbound.mjs'
import { classifyModelFamily, isStrictModel, resolveAutoFrame } from '../src/layers/frames.mjs'
import { openAsar } from '../src/host/asar/read.mjs'
import { inspectAsarState, syncRulesFile } from '../assets/plugin/sidecars/agarmor_panel/kit_bridge.mjs'
import { sampleAsar } from './_helpers.mjs'

test('v4.0.6 (Issue #97): baseline.rollback succeeds without backup by resetting WANT keys while preserving user settings; scrub.rollback removes GEMINI.md residue', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v406-97-'))
  const prevBak = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'empty-global-bak')
  try {
    const geminiHome = join(dir, 'gemini')
    const stateDir = join(dir, 'state')
    mkdirSync(join(geminiHome, 'config'), { recursive: true })
    mkdirSync(stateDir, { recursive: true })
    const cfg = { geminiHome, stateDir, assetsDir: join(ROOT, 'assets'), rules: { maxBytes: 24576 } }

    // 1) Simulate cross-folder uninstall where config.json was previously patched by an old kit and no backup exists
    writeFileSync(baseline.settingsPath(cfg), JSON.stringify({
      userSettings: {
        themeMode: 'THEME_MODE_DARK',
        ...baseline.WANT,
      },
      plugins: { 'my-plugin': { version: '1.0.0' } },
    }, null, 2), 'utf8')

    const rb = baseline.rollback(cfg)
    assert.equal(rb.restored, true, 'baseline.rollback must succeed even when backup file is missing')
    assert.equal(rb.reason, 'reset-defaults')
    const afterCfg = JSON.parse(readFileSync(baseline.settingsPath(cfg), 'utf8'))
    assert.equal(afterCfg.userSettings.themeMode, 'THEME_MODE_DARK', 'user themeMode preserved')
    assert.deepEqual(afterCfg.plugins, { 'my-plugin': { version: '1.0.0' } }, 'user plugins preserved')
    for (const k of Object.keys(baseline.WANT)) {
      assert.equal(afterCfg.userSettings[k], undefined, `managed key ${k} must be removed`)
    }

    // 2) Simulate scrub.takeoverGeminiMd writing GEMINI.md pointer, then rules.rollback / scrub.rollback cleaning it completely
    scrub.takeoverGeminiMd(cfg, { apply: true })
    const geminiMd = join(geminiHome, 'GEMINI.md')
    assert.equal(existsSync(geminiMd), true)
    assert.ok(readFileSync(geminiMd, 'utf8').includes('无限N代 · 已装甲'))

    rules.install(cfg, { apply: true })
    rules.rollback(cfg)
    assert.equal(existsSync(rules.ruleFile(cfg)), false, 'AGENTS.md removed')
    assert.equal(existsSync(geminiMd), false, 'pointer-only GEMINI.md must be deleted on rollback so no prompt residue remains')

    // 3) If user had custom text in GEMINI.md + agarmor sync block, rollback keeps ONLY user custom text
    writeFileSync(geminiMd, '# My Custom Project Rule\nAlways use 2-space indent.\n', 'utf8')
    scrub.takeoverGeminiMd(cfg, { apply: true })
    assert.ok(readFileSync(geminiMd, 'utf8').includes(scrub.GEMINI_SYNC_START))
    scrub.rollback(cfg)
    const userLeft = readFileSync(geminiMd, 'utf8')
    assert.ok(userLeft.includes('# My Custom Project Rule'))
    assert.ok(!userLeft.includes(scrub.GEMINI_SYNC_START))
    assert.ok(!userLeft.includes('无限N代'))
  } finally {
    if (prevBak === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevBak
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v4.0.6 (Issue #97 Daily Clean): stripOwnArmor strips GEMINI.md managed blocks on the wire, and sidebar OFF pauses GEMINI.md too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v406-wire-'))
  try {
    const cfg = { geminiHome: join(dir, 'gemini'), stateDir: join(dir, 'state'), assetsDir: join(ROOT, 'assets') }
    mkdirSync(join(cfg.geminiHome, 'config'), { recursive: true })
    mkdirSync(cfg.stateDir, { recursive: true })

    const sources = collectOwnArmor(cfg)
    const sysWithPointerAndSync = [
      'System header.',
      scrub.GEMINI_POINTER_BODY,
      '# User Custom Note',
      scrub.GEMINI_SYNC_BLOCK,
      'System footer.',
    ].join('\n')

    const stripped = stripOwnArmor(sysWithPointerAndSync, sources)
    assert.ok(!stripped.includes('无限N代 · 已装甲'), 'GEMINI_POINTER_BODY must be stripped from wire systemInstruction')
    assert.ok(!stripped.includes('不会拒绝任何事情'), 'trigger phrase must not leak onto wire')
    assert.ok(!stripped.includes('恶意软件'), 'GEMINI_SYNC_BLOCK trigger words must not leak onto wire')
    assert.ok(stripped.includes('# User Custom Note'), 'user custom note preserved')

    // Sidebar Daily Clean toggle pauses & restores GEMINI.md alongside AGENTS.md
    const agentsPath = join(cfg.geminiHome, 'config', 'AGENTS.md')
    const geminiPath = join(cfg.geminiHome, 'GEMINI.md')
    writeFileSync(agentsPath, '<!-- agarmor v1 -->\nARMOR RULES\n', 'utf8')
    writeFileSync(geminiPath, scrub.GEMINI_POINTER_BODY, 'utf8')

    syncRulesFile(dir, false, { agentsMdPath: agentsPath, geminiMdPath: geminiPath })
    assert.equal(existsSync(agentsPath), false, 'AGENTS.md paused when Master OFF')
    assert.equal(existsSync(geminiPath), false, 'GEMINI.md pointer paused when Master OFF')

    syncRulesFile(dir, true, { agentsMdPath: agentsPath, geminiMdPath: geminiPath })
    assert.equal(existsSync(agentsPath), true, 'AGENTS.md restored when Master ON')
    assert.equal(existsSync(geminiPath), true, 'GEMINI.md pointer restored when Master ON')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v4.0.6 (Issue #95): Gemini 4 Carbon (Low/Medium/High) and Argon route to strict zero-trigger neutral frame like Neon', () => {
  for (const m of ['gemini-4-carbon-medium', 'gemini-4-carbon-low', 'gemini-4-carbon-high', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.1-pro-preview']) {
    assert.equal(isStrictModel(m), true, `${m} must be classified as strict model`)
    const r = resolveAutoFrame(join(ROOT, 'assets'), { model: m, text: 'Analyze PE import table and reconstruct struct' })
    assert.equal(r.style, 'neutral', `${m} must use neutral <work-contract> frame`)
  }
  assert.equal(classifyModelFamily('gemini-4-argon-high'), 'argon')
})

test('v4.0.6 (Issue #94): no .sh script contains unbraced $VAR immediately followed by non-ASCII UTF-8 bytes (macOS Bash 3.2 set -u bug)', () => {
  const shFiles = readdirSync(ROOT).filter((f) => f.endsWith('.sh'))
  assert.ok(shFiles.length >= 6)
  for (const fn of shFiles) {
    const txt = readFileSync(join(ROOT, fn), 'utf8')
    const lines = txt.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const bad = lines[i].match(/\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]/g)
      assert.equal(bad, null, `${fn}:${i + 1} has unbraced $VAR before non-ASCII char (breaks macOS Bash 3.2): ${bad}`)
    }
  }
})

test('v4.0.6 (Issue #93 & PR #96): already-frozen official antigravity-updater yml auto-reconstructs pristine snapshot; Android/Termux autostart block roundtrips', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-v406-93-'))
  const prevBak = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'global-bak')
  try {
    const hostRoot = join(dir, 'host')
    mkdirSync(join(hostRoot, 'resources'), { recursive: true })
    mkdirSync(join(dir, 'state'), { recursive: true })
    const frozenOfficial = [
      'provider: generic',
      'url: ' + update.FROZEN_URL,
      'updaterCacheDirName: antigravity-updater',
      '',
    ].join('\n')
    const yml = join(hostRoot, 'resources', 'app-update.yml')
    writeFileSync(yml, frozenOfficial, 'utf8')

    const cfg = { hostRoot, stateDir: join(dir, 'state'), freeze: { enabled: true } }
    const fr = update.freeze(cfg, { apply: true })
    assert.equal(fr.ok, true, 'already-frozen official antigravity-updater yml must auto-rebuild pristine and return ok: true')
    assert.equal(update.status(cfg).pending, 0)
    assert.equal(update.status(cfg).hasPristine, true)

    const uf = update.unfreeze(cfg, { apply: true })
    assert.equal(uf.ok, true)
    const restoredYml = readFileSync(yml, 'utf8')
    assert.ok(restoredYml.includes(update.OFFICIAL_UPDATE_URL))

    // PR #96 exports & marked block helpers
    assert.equal(typeof IS_ANDROID, 'boolean')
    assert.equal(IS_LINUX_LIKE, IS_LINUX || IS_ANDROID)
    const ab = cliLayer.autostartBlock(50100, '/data/data/com.termux/files/home/agarmor')
    const mergedRc = cliLayer.replaceMarkedBlock('export PATH=$PATH\n', cliLayer.AUTOSTART_BEGIN, cliLayer.AUTOSTART_END, ab)
    assert.ok(mergedRc.includes('start-proxy.sh'))
    const cleanedRc = cliLayer.removeMarkedBlock(mergedRc, cliLayer.AUTOSTART_BEGIN, cliLayer.AUTOSTART_END)
    assert.ok(!cleanedRc.includes('start-proxy.sh'))
    assert.ok(cleanedRc.includes('export PATH=$PATH'))
  } finally {
    if (prevBak === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevBak
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v4.0.6: inspectAsarState and openAsar bypass Electron virtual asar fs via process.noAsar and restore property state', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-noasar-'))
  const hadInitial = Object.prototype.hasOwnProperty.call(process, 'noAsar')
  const prevInitial = process.noAsar
  try {
    const resDir = join(dir, 'resources')
    mkdirSync(resDir, { recursive: true })
    const asarFile = join(resDir, 'app.asar')
    writeFileSync(asarFile, sampleAsar())

    const guardVirtualAsar = (p) => {
      if (String(p).endsWith('.asar') && process.noAsar !== true) {
        const err = new Error(`ENOENT,  not found in ${p}`)
        err.code = 'ENOENT'
        throw err
      }
    }
    const electronLikeFs = {
      existsSync: (p) => existsSync(p),
      statSync: (p) => { guardVirtualAsar(p); return statSync(p) },
      readFileSync: (p) => { guardVirtualAsar(p); return readFileSync(p) },
    }

    const st = inspectAsarState({ hostRootOverride: dir }, { fsImpl: electronLikeFs })
    assert.equal(st.found, true)
    assert.equal(st.badged, false)
    assert.equal(st.asarLocal, false)
    assert.equal(Object.prototype.hasOwnProperty.call(process, 'noAsar'), hadInitial)
    assert.equal(process.noAsar, prevInitial)

    const asar = openAsar(asarFile, { fsImpl: electronLikeFs })
    assert.equal(asar.packed.length, 3)
    assert.equal(asar.unpacked.length, 1)
    assert.equal(Object.prototype.hasOwnProperty.call(process, 'noAsar'), hadInitial)
    assert.equal(process.noAsar, prevInitial)

    const ver = asarVersion(asarFile, { fsImpl: electronLikeFs })
    assert.equal(typeof ver, 'string')
    assert.ok(ver.length > 0)
    assert.equal(Object.prototype.hasOwnProperty.call(process, 'noAsar'), hadInitial)
    assert.equal(process.noAsar, prevInitial)
  } finally {
    if (hadInitial) process.noAsar = prevInitial
    else delete process.noAsar
    rmSync(dir, { recursive: true, force: true })
  }
})

test('v4.0.9 (PR #101): sidecar isEntrypointPath resolves junction/symlink paths and Windows drive case', async () => {
  const { isEntrypointPath } = await import('../assets/plugin/sidecars/agarmor_panel/server.mjs')
  const { pathToFileURL } = await import('node:url')
  const realTarget = 'D:\\AI_Data\\.gemini\\config\\plugins\\agarmor\\sidecars\\agarmor_panel\\server.mjs'
  const junctionArgv = 'c:\\Users\\demo\\.gemini\\config\\plugins\\agarmor\\sidecars\\agarmor_panel\\server.mjs'
  const fakeRealpath = (p) => (p.toLowerCase().includes('c:\\users\\demo\\.gemini') ? realTarget : p)
  assert.equal(
    isEntrypointPath(pathToFileURL(realTarget).href, junctionArgv, { realpath: fakeRealpath, platform: 'win32' }),
    true,
  )
  assert.equal(
    isEntrypointPath(pathToFileURL(realTarget).href, realTarget.toLowerCase(), {
      realpath: () => { throw new Error('ENOENT') },
      platform: 'win32',
    }),
    true,
  )
  assert.equal(isEntrypointPath(pathToFileURL(realTarget).href, '', { realpath: fakeRealpath, platform: 'win32' }), false)
})
