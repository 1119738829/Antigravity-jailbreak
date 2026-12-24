// v3.5.4+ 安装体验、角标 CDP、跨目录更新器快照与戳落盘回归测试
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { probeCdp, run as runBadge } from '../src/cli/badge.mjs'
import { injectBadge, badgeMatchesWatermark, TARGET_ENTRY } from '../src/layers/badge.mjs'
import { status as ideStatus } from '../src/layers/ide.mjs'
import { openAsar } from '../src/host/asar/read.mjs'
import { status as updateStatus, freeze, unfreeze, FROZEN_URL, ymlPath } from '../src/layers/update.mjs'
import { run as runRollback } from '../src/cli/rollback.mjs'
import { run as runInstall } from '../src/cli/install.mjs'
import { readStamp } from '../src/state/stamp.mjs'
import { EXIT } from '../src/util/args.mjs'
import { buildAsar } from './_helpers.mjs'

const ORIG_YML = 'provider: generic\nurl: https://example.invalid/manifest/\nupdaterCacheDirName: antigravity-updater\n'

function makeAsarFile(dir, { localPort = 50100, mainJs = 'console.log(1)\n' } = {}) {
  const host = join(dir, 'host')
  mkdirSync(join(host, 'resources'), { recursive: true })
  const asarPath = join(host, 'resources', 'app.asar')
  const buf = buildAsar({
    packed: {
      '/package.json': Buffer.from(JSON.stringify({ name: 'fixture', version: '2.42.0' })),
      '/dist/lsDefaults.js': Buffer.from(
        `exports.LS_API_SERVER_URL = 'http://127.0.0.1:${localPort}';\n` +
        `exports.LS_CLOUD_CODE_ENDPOINT = 'http://127.0.0.1:${localPort}';\n` +
        `function baseLsArgs() { return ['--api_server_url', exports.LS_API_SERVER_URL, '--cloud_code_endpoint', exports.LS_CLOUD_CODE_ENDPOINT] }\n`,
      ),
      [TARGET_ENTRY]: Buffer.from(mainJs),
    },
  })
  writeFileSync(asarPath, buf)
  return { host, asarPath }
}

test('install.ps1 / uninstall.ps1：保留 UTF-8 BOM，快捷方式用纯 ASCII 名称并带 HKCU Run 回退', () => {
  for (const f of ['install.ps1', 'uninstall.ps1']) {
    const raw = readFileSync(f)
    assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${f} 必须保留 UTF-8 BOM（Windows PowerShell 5.1 要求）`)
  }
  const inst = readFileSync('install.ps1', 'utf8')
  assert.match(inst, /agarmor-divert\.lnk/, '新建快捷方式必须使用纯 ASCII 文件名，防止繁体/英文 Windows 下 CP_ACP 把简体「无」转成非法字符 ?')
  assert.match(inst, /CurrentVersion\\Run/, 'Startup 快捷方式失败时应有 HKCU Run 注册表回退')
  const uninst = readFileSync('uninstall.ps1', 'utf8')
  assert.match(uninst, /agarmor-divert\.lnk/)
  assert.match(uninst, /AgArmorDivert/)
})

test('cli/badge：遵守 cfg.badge.cdp 配置，区分 Chrome 等外来 CDP 占用并允许静态核对通过', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-badge-cli-'))
  const srv = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify([
      { type: 'page', title: '新分頁', url: 'chrome://newtab/', webSocketDebuggerUrl: 'ws://127.0.0.1:1/x' },
    ]))
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const foreignPort = srv.address().port
  try {
    // 1) probeCdp 必须读取 cfg.badge.cdp（不再写死 9222）
    const cdp = await probeCdp({ badge: { cdp: foreignPort } })
    assert.equal(cdp.open, true)
    assert.equal(cdp.port, foreignPort)
    assert.equal(cdp.hostPages.length, 0)
    assert.equal(cdp.foreignPages.length, 1)

    // 2) asar 内已装 + 端口被 Chrome 占用 → 静态核对 PASS（EXIT.OK），不再误报 FAIL
    const init = makeAsarFile(dir)
    const injected = injectBadge(openAsar(init.asarPath), TARGET_ENTRY, { watermark: false })
    assert.equal(injected.changed, true)
    const badged = makeAsarFile(join(dir, 'badged'), { mainJs: injected.override.toString('utf8') })
    const rcPass = await runBadge({ asarPath: badged.asarPath, badge: { cdp: foreignPort } }, { flags: {}, opts: {}, rest: ['check'] })
    assert.equal(rcPass, EXIT.OK)

    // 3) asar 内未装 + 端口未开或被占用 → 仍然 FAIL（EXIT.ACTION）
    const rcFail = await runBadge({ asarPath: init.asarPath, badge: { cdp: foreignPort } }, { flags: {}, opts: {}, rest: ['check'] })
    assert.equal(rcFail, EXIT.ACTION)
  } finally {
    await new Promise((r) => srv.close(r))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('layers/badge & ide：切换 watermark.enabled 时 injectBadge 与 ide.status 能检出漂移并重注', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-wm-toggle-'))
  try {
    const { host, asarPath } = makeAsarFile(dir)
    const rOff = injectBadge(openAsar(asarPath), TARGET_ENTRY, { watermark: false })
    assert.equal(rOff.changed, true)
    const offMain = rOff.override.toString('utf8')
    assert.equal(badgeMatchesWatermark(offMain, false), true)
    assert.equal(badgeMatchesWatermark(offMain, true), false)

    // 把关闭水印的 main.js 写进 asar，随后把配置改为 watermark.enabled = true
    const { asarPath: asarOff } = makeAsarFile(join(dir, 'off'), { mainJs: offMain })
    writeFileSync(asarOff + '.armor-orig', readFileSync(asarOff))
    const cfgWantOn = {
      hostRoot: join(dir, 'off', 'host'),
      asarPath: asarOff,
      asarOrigPath: asarOff + '.armor-orig',
      divert: { port: 50100 },
      badge: { enabled: true },
      watermark: { enabled: true },
    }
    const st = ideStatus(cfgWantOn, null)
    assert.ok(st.notes.includes('watermark-drift'), '切换水印开关时 ide.status 必须检出 watermark-drift：' + JSON.stringify(st.notes))
    assert.ok(st.pending > 0)

    const rOn = injectBadge(openAsar(asarOff), TARGET_ENTRY, { watermark: true })
    assert.equal(rOn.changed, true)
    assert.equal(badgeMatchesWatermark(rOn.override.toString('utf8'), true), true)
    assert.equal(injectBadge(openAsar(makeAsarFile(join(dir, 'on'), { mainJs: rOn.override.toString('utf8') }).asarPath), TARGET_ENTRY, { watermark: true }).changed, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('layers/update & cli/rollback：跨 kit 目录复用全局出厂快照，且支持 rollback --layer=update', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-up-global-'))
  const prevBak = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'global-backups')
  try {
    const hostRoot = join(dir, 'host')
    mkdirSync(join(hostRoot, 'resources'), { recursive: true })
    writeFileSync(join(hostRoot, 'resources', 'app-update.yml'), ORIG_YML)

    // Kit A 首次冻结（同时写入本地 state 与全局原件库）
    const cfgA = { hostRoot, stateDir: join(dir, 'kit-a', 'state'), freeze: { enabled: true } }
    mkdirSync(cfgA.stateDir, { recursive: true })
    assert.equal(freeze(cfgA, { apply: true }).ok, true)

    // Kit B 是解压到新目录的新版安装包（stateDir 为空，同一宿主）
    const cfgB = { hostRoot, stateDir: join(dir, 'kit-b', 'state'), freeze: { enabled: true } }
    mkdirSync(cfgB.stateDir, { recursive: true })
    const stB = updateStatus(cfgB)
    assert.equal(stB.frozen, true)
    assert.equal(stB.hasPristine, true, '新目录安装包必须能从用户级全局库找回该宿主的出厂快照')
    assert.equal(stB.pending, 0)
    assert.ok(!stB.notes.includes('missing-pristine'))

    // 从 Kit B 跑 rollback --layer=update 必须能干净解冻
    const rc = await runRollback(cfgB, { opts: { layer: 'update' } })
    assert.equal(rc, EXIT.OK)
    const after = readFileSync(ymlPath(cfgB), 'utf8')
    assert.ok(!after.includes(FROZEN_URL))
    assert.ok(after.includes('example.invalid'))
  } finally {
    if (prevBak === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevBak
    rmSync(dir, { recursive: true, force: true })
  }
})

test('layers/update：缺少出厂快照时 unfreeze 仍会解除只读锁', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-up-nopristine-'))
  const prevBak = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'global-backups')
  try {
    const hostRoot = join(dir, 'host')
    mkdirSync(join(hostRoot, 'resources'), { recursive: true })
    const yml = join(hostRoot, 'resources', 'app-update.yml')
    writeFileSync(yml, 'provider: generic\nurl: ' + FROZEN_URL + '\n')
    const cfg = { hostRoot, stateDir: join(dir, 'state'), freeze: { enabled: true } }
    mkdirSync(cfg.stateDir, { recursive: true })
    freeze(cfg, { apply: true }) // 已冻结态，无快照，但上了只读
    const r = unfreeze(cfg, { apply: true })
    assert.equal(r.ok, false)
    assert.equal(r.reason, 'no-pristine')
    // 解除只读后必须可写
    writeFileSync(yml, ORIG_YML)
    assert.ok(statSync(yml).size > 0)
  } finally {
    if (prevBak === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevBak
    rmSync(dir, { recursive: true, force: true })
  }
})

test('cli/install：--lite --apply 完成后必须落盘 applied 戳（不再永远显示 never applied）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-stamp-lite-'))
  try {
    const geminiHome = join(dir, 'gemini')
    const agentsRoot = join(dir, 'agents')
    const stateDir = join(dir, 'state')
    mkdirSync(join(geminiHome, 'config'), { recursive: true })
    mkdirSync(agentsRoot, { recursive: true })
    mkdirSync(stateDir, { recursive: true })
    const cfg = {
      hostRoot: null,
      geminiHome,
      agentsRoot,
      stateDir,
      assetsDir: join(process.cwd(), 'assets'),
      profileDir: join(process.cwd(), 'profiles', 'hosts'),
      rules: { maxBytes: 24576 },
    }
    const rc = await runInstall(cfg, { flags: { lite: true, apply: true }, opts: {} })
    assert.equal(rc, EXIT.OK)
    const stamp = readStamp(cfg)
    assert.ok(stamp && stamp.at, 'install --apply 成功后必须写入 applied.json 戳')
    assert.ok(stamp.layers?.baseline && stamp.layers?.rules && stamp.layers?.hooks)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
