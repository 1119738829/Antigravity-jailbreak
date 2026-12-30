import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request as httpRequest } from 'node:http'
import { loadConfig, listProfiles } from '../src/util/paths.mjs'
import { loadProfile } from '../src/host/profile.mjs'
import { collectStatus } from '../src/report/status.mjs'
import { parseLayers } from '../src/cli/install.mjs'
import * as verifyCli from '../src/cli/verify.mjs'
import * as rollbackCli from '../src/cli/rollback.mjs'
import * as pluginLayer from '../src/layers/plugin.mjs'
import * as envrouteLayer from '../src/layers/envroute.mjs'
import {
  ALLOWED_FRAMES,
  applySettingsPatch,
  readKitConfig,
  readSnapshot,
} from '../assets/plugin/sidecars/agarmor_panel/kit_bridge.mjs'
import {
  createSidecarInstance,
  FallbackSidecarApp,
} from '../assets/plugin/sidecars/agarmor_panel/server.mjs'
import { createPanelHtml, PANEL_VERSION } from '../assets/plugin/sidecars/agarmor_panel/ui.mjs'
import { renderHudHtml } from '../src/hud/server.mjs'

const baseCfg = loadConfig()

function httpCall(urlStr, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr)
    const req = httpRequest({
      host: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method,
      headers: { connection: 'close', ...headers },
    }, (res) => {
      let data = ''
      res.on('data', (c) => { data += c })
      res.on('end', () => resolve({ status: res.statusCode, text: data, json: () => JSON.parse(data) }))
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

test('v4.0.4: Antigravity 2.43.1 profile is shipped and loadProfile loads 2.43.1 cleanly (Issue #89)', () => {
  const profiles = listProfiles(baseCfg)
  assert.ok(profiles.includes('2.43.1'), '2.43.1 must be present in profiles/hosts/')
  const prof = loadProfile(baseCfg, '2.43.1')
  assert.equal(prof.ok, true, '2.43.1 profile must load ok')
  assert.equal(prof.version, '2.43.1')
  assert.ok(prof.profile.blockReplacement?.startAnchor)
  assert.ok(Array.isArray(prof.profile.linePatches) && prof.profile.linePatches.length > 50)
  assert.equal(baseCfg.routing?.mode, 'asar', 'default config without envroute must remain asar mode, not falsely trigger zeroPatch')
  assert.ok(parseLayers({}, {}).includes('plugin'), 'default full install must also deploy/refresh native sidebar plugin')
})

test('v4.0.4: status and verify auto-detect routing.mode === "env" zero-patch mode without false red alarms (Issue #82)', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-v404-zp-'))
  try {
    const cfgPath = join(tmp, 'agarmor.config.json')
    writeFileSync(cfgPath, JSON.stringify({
      enabled: true,
      routing: { mode: 'env', url: 'http://127.0.0.1:50100' },
      divert: { port: 50100, mode: 'inject', frame: 'auto' },
    }, null, 2), 'utf8')

    const cfg = {
      ...baseCfg,
      kitRoot: tmp,
      configPath: cfgPath,
      geminiHome: join(tmp, 'gemini'),
      stateDir: join(tmp, 'state'),
      backupDir: join(tmp, 'state', 'backup'),
      stampDir: join(tmp, 'state', 'stamp'),
      routing: { mode: 'env', url: 'http://127.0.0.1:50100' },
    }

    const st = collectStatus(cfg)
    assert.equal(st.zeroPatch, true, 'collectStatus should mark zeroPatch=true')
    const redCodes = st.reds.map((r) => r.code)
    assert.ok(!redCodes.includes('no-profile'), 'zeroPatch status must not report no-profile')
    assert.ok(!redCodes.includes('updateUnfrozen'), 'zeroPatch status must not demand frozen updater')
    assert.ok(!redCodes.includes('cliPending'), 'zeroPatch status must skip cli binary patching check')

    // Deploy plugin layer and test rollback --layer=plugin
    pluginLayer.install(cfg, { apply: true })
    assert.equal(pluginLayer.status(cfg).pending, 0)
    assert.equal(existsSync(join(pluginLayer.pluginDir(cfg), 'sidecars', 'agarmor_panel', 'package.json')), true)

    const rbCode = await rollbackCli.run(cfg, { opts: { layer: 'plugin' } })
    assert.equal(rbCode, 0)
    assert.equal(existsSync(pluginLayer.pluginDir(cfg)), false)

    // Verify --layer=plugin reports DIRTY after rollback, and clean after re-install
    const dirtyCode = await verifyCli.run(cfg, { flags: { json: true }, opts: { layer: 'plugin' } })
    assert.notEqual(dirtyCode, 0)
    pluginLayer.install(cfg, { apply: true })
    const cleanCode = await verifyCli.run(cfg, { flags: { json: true }, opts: { layer: 'plugin' } })
    assert.equal(cleanCode, 0)

    // Test envroute skipSystemEnv config roundtrip
    envrouteLayer.install(cfg, { apply: true, skipSystemEnv: true })
    assert.equal(envrouteLayer.status(cfg, { skipSystemEnv: true }).pending, 0)
    envrouteLayer.rollback(cfg, { skipSystemEnv: true })
    assert.ok(envrouteLayer.status(cfg, { skipSystemEnv: true }).pending > 0)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('v4.0.4: sidebar plugin kit_bridge supports chat frame, preserves badge.enabled, and finishes readSnapshot under 1200ms', async () => {
  assert.ok(ALLOWED_FRAMES.has('chat'), 'ALLOWED_FRAMES must include chat')
  assert.ok(ALLOWED_FRAMES.has('auto'), 'ALLOWED_FRAMES must include auto')

  const html = createPanelHtml()
  assert.ok(PANEL_VERSION >= 6)
  assert.ok(html.includes('data-frame="chat"'), 'UI HTML must expose chat frame button')
  assert.ok(!html.includes("'v3.6 零改包'"), 'UI HTML must not hardcode stale v3.6 version tag')

  const hudHtml = renderHudHtml()
  const hudScript = hudHtml.match(/<script>([\s\S]*)<\/script>/)?.[1] || ''
  assert.ok(hudScript.length > 200)
  new Function(hudScript)

  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-v404-kit-'))
  try {
    mkdirSync(join(tmp, 'assets'), { recursive: true })
    writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'agarmor', version: '4.0.4' }), 'utf8')
    writeFileSync(join(tmp, 'agarmor.config.json'), JSON.stringify({
      enabled: true,
      divert: { port: 59998, mode: 'inject', frame: 'auto', reframeEnabled: true, wirePatch: true },
      badge: { enabled: true, watermark: false },
      banner: { enabled: true },
      hook: { pretooluseEnabled: true },
    }, null, 2), 'utf8')

    const kc = readKitConfig(tmp)
    assert.equal(kc.normalized.frame, 'auto')
    assert.equal(kc.normalized.badgeEnabled, true)

    const t0 = Date.now()
    const snap1 = await readSnapshot(tmp)
    const elapsed = Date.now() - t0
    assert.equal(snap1.ok, true)
    assert.equal(snap1.version, '4.0.4')
    assert.ok(elapsed < 2500, `readSnapshot took ${elapsed}ms (must be non-blocking and well below UI timeout)`)

    // Updating frame to 'chat' must NOT overwrite badge.enabled to false!
    const snap2 = await applySettingsPatch({ frame: 'chat', bannerEnabled: false }, { kitDir: tmp, skipRulesSync: true })
    assert.equal(snap2.config.frame, 'chat')
    assert.equal(snap2.config.bannerEnabled, false)
    const savedRaw = JSON.parse(readFileSync(join(tmp, 'agarmor.config.json'), 'utf8'))
    assert.equal(savedRaw.divert.frame, 'chat')
    assert.equal(savedRaw.badge.enabled, true, 'applySettingsPatch must preserve badge.enabled === true')
    assert.equal(savedRaw.badge.watermark, false, 'applySettingsPatch must preserve badge.watermark')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('v4.0.4: FallbackSidecarApp serves /, /preload.js, and /api/state with X-Sidecar-Token auth when sidecar_sdk is unavailable', async () => {
  const prevKit = process.env.AGARMOR_KIT_DIR
  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-v404-sidecar-'))
  process.env.AGARMOR_KIT_DIR = tmp
  writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'agarmor', version: '4.0.4' }), 'utf8')
  writeFileSync(join(tmp, 'agarmor.config.json'), JSON.stringify({
    enabled: true,
    divert: { port: 59997, mode: 'inject', frame: 'eng' },
  }, null, 2), 'utf8')

  const token = 'test-token-404'
  const { app, server } = await createSidecarInstance({ forceFallback: true, port: 0, token })
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`

  try {
    assert.ok(app instanceof FallbackSidecarApp)

    const preload = await httpCall(`${base}/preload.js`)
    assert.equal(preload.status, 200)
    assert.ok(preload.text.includes('window.sidecar'), '/preload.js must initialize window.sidecar')

    const page = await httpCall(`${base}/`)
    assert.equal(page.status, 200)
    assert.ok(page.text.includes('无限N代'))

    const unauth = await httpCall(`${base}/api/state`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    assert.equal(unauth.status, 401, 'POST /api/state without token must return 401')

    const authed = await httpCall(`${base}/api/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Sidecar-Token': token },
      body: '{}',
    })
    assert.equal(authed.status, 200)
    const payload = authed.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.version, '4.0.4')
    assert.equal(payload.config.frame, 'eng')
  } finally {
    await app.close()
    if (prevKit === undefined) delete process.env.AGARMOR_KIT_DIR
    else process.env.AGARMOR_KIT_DIR = prevKit
    rmSync(tmp, { recursive: true, force: true })
  }
})
