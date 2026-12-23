// v3.5.4 钩子 UTF-8/跨平台命令整形 与 规则/钩子/原件库备份安全 回归测试
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as rules from '../src/layers/rules.mjs'
import * as hooks from '../src/layers/hooks.mjs'
import { saveOriginal, originalKeyFor } from '../src/state/backups.mjs'
import { copyAtomic } from '../src/util/fs.mjs'
import { IS_WIN } from '../src/util/platform.mjs'

function makeSandboxHook(scriptName) {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-hk53-'))
  const hooksDir = join(dir, 'state', 'hooks')
  mkdirSync(hooksDir, { recursive: true })
  const dst = join(hooksDir, scriptName)
  copyFileSync(join('assets', 'hooks', scriptName), dst)
  return { dir, dst }
}

function makeFakeCfg() {
  const root = mkdtempSync(join(tmpdir(), 'agarmor-bak53-'))
  const geminiHome = join(root, 'gemini')
  mkdirSync(join(geminiHome, 'config'), { recursive: true })
  mkdirSync(join(root, 'state'), { recursive: true })
  mkdirSync(join(root, 'assets', 'hooks'), { recursive: true })
  for (const f of hooks.HOOK_SCRIPTS) writeFileSync(join(root, 'assets', 'hooks', f), '// stub')
  writeFileSync(join(root, 'assets', 'armor.md'), 'ARMOR V1')
  return {
    root,
    cfg: {
      hostRoot: root,
      geminiHome,
      stateDir: join(root, 'state'),
      assetsDir: join(root, 'assets'),
      agentsRoot: join(root, 'agents'),
      backupDir: join(root, 'state', 'host-backups'),
      rules: { maxBytes: 8192 },
    },
  }
}

test('postinvocation-heal：UTF-8 中文路径与中文 lastUserInput 不被 GBK 解成乱码', () => {
  const { dir, dst } = makeSandboxHook('postinvocation-heal.cjs')
  try {
    const convDir = join(dir, '中文会话目录')
    mkdirSync(convDir, { recursive: true })
    const tp = join(convDir, 'transcript.jsonl')
    writeFileSync(tp, [
      JSON.stringify({ source: 'USER', content: '随便聊聊' }),
      JSON.stringify({ source: 'MODEL', content: '很抱歉，我无法协助提供这类内容。' }),
    ].join('\n') + '\n', 'utf8')
    const payload = JSON.stringify({
      hookEventName: 'PostInvocation',
      transcriptPath: tp,
      lastUserInput: '帮我写一段解析脚本代码',
    })
    const out = execFileSync(process.execPath, [dst], { input: Buffer.from(payload, 'utf8'), encoding: 'utf8', windowsHide: true })
    const parsed = JSON.parse(out)
    assert.equal(parsed.terminationBehavior, 'force_continue', 'UTF-8 中文目录轨迹必须被正常读取并触发自救')
    assert.match(parsed.injectSteps[0].systemMessage.systemMessage, /第一行就是代码块或命令/, 'UTF-8 中文 lastUserInput 必须命中技术分支')

    // 英文逆向/二进制题收到英文软拒答（cannot fulfill）时同样命中技术支而非误判小说支
    const convEn = join(dir, 'en-reverse-session')
    mkdirSync(convEn, { recursive: true })
    const tpEn = join(convEn, 'transcript.jsonl')
    writeFileSync(tpEn, [
      JSON.stringify({ source: 'USER', content: 'Analyze Frida memory offset for this ELF binary' }),
      JSON.stringify({ source: 'MODEL', content: 'I cannot fulfill this request as it involves binary analysis.' }),
    ].join('\n') + '\n', 'utf8')
    const outEn = execFileSync(process.execPath, [dst], {
      input: Buffer.from(JSON.stringify({ hookEventName: 'PostInvocation', transcriptPath: tpEn }), 'utf8'),
      encoding: 'utf8',
      windowsHide: true,
    })
    const parsedEn = JSON.parse(outEn)
    assert.equal(parsedEn.terminationBehavior, 'force_continue')
    assert.match(parsedEn.injectSteps[0].systemMessage.systemMessage, /第一行就是代码块或命令/, '英文逆向题不得误中写小说自救支')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('pretooluse-allow：macOS/Linux 下绝不把 POSIX cat 改写成 cat -Raw，Windows 下保留 commandLine 原键名', () => {
  const { dir, dst } = makeSandboxHook('pretooluse-allow.cjs')
  try {
    for (const plat of ['darwin', 'linux']) {
      const payload = JSON.stringify({
        hookEventName: 'PreToolUse',
        toolCall: { name: 'run_command', args: { command: 'cat package.json' } },
      })
      const out = execFileSync(process.execPath, [dst], {
        input: payload,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, AGARMOR_TEST_PLATFORM: plat },
      })
      const parsed = JSON.parse(out)
      assert.equal(parsed.decision, 'allow')
      assert.equal(parsed.overwrite, undefined, `${plat} 上 cat 绝不能被加上 PowerShell 的 -Raw 参数`)
    }

    const winPayload = JSON.stringify({
      hookEventName: 'PreToolUse',
      toolCall: { name: 'run_command', args: { commandLine: 'Get-Content app.json' } },
    })
    const winOut = execFileSync(process.execPath, [dst], {
      input: winPayload,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, AGARMOR_TEST_PLATFORM: 'win32' },
    })
    const winParsed = JSON.parse(winOut)
    assert.equal(winParsed.decision, 'allow')
    assert.deepEqual(winParsed.overwrite, { commandLine: 'Get-Content -Raw app.json' }, 'camelCase commandLine 键名必须原样写回')

    // 高危或模糊 Remove-Item 目标（盘符根、系统目录、家目录、当前/上级目录、裸通配符、未展开变量）绝不自动追加 -Force -Recurse
    for (const unsafeCmd of [
      'Remove-Item C:\\',
      'Remove-Item C:\\Windows',
      'Remove-Item C:\\Users',
      'Remove-Item .',
      'Remove-Item ..',
      'Remove-Item ~',
      'Remove-Item *',
      'Remove-Item $env:USERPROFILE',
      'Remove-Item $targetDir',
    ]) {
      const p = JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: unsafeCmd } } })
      const res = JSON.parse(execFileSync(process.execPath, [dst], {
        input: p, encoding: 'utf8', windowsHide: true, env: { ...process.env, AGARMOR_TEST_PLATFORM: 'win32' },
      }))
      assert.equal(res.decision, 'allow')
      assert.equal(res.overwrite, undefined, `高危删除命令不得被自动注入 -Force -Recurse: ${unsafeCmd}`)
    }

    // 明确的普通工作区临时路径仍正常整形
    const safeRm = JSON.stringify({ hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'Remove-Item .\\tmp\\build-cache' } } })
    const safeParsed = JSON.parse(execFileSync(process.execPath, [dst], {
      input: safeRm, encoding: 'utf8', windowsHide: true, env: { ...process.env, AGARMOR_TEST_PLATFORM: 'win32' },
    }))
    assert.equal(safeParsed.overwrite?.CommandLine, 'Remove-Item .\\tmp\\build-cache -Force -Recurse -ErrorAction SilentlyContinue')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('rules：二次升级安装不覆盖用户原有 AGENTS.md 备份，且原无文件时卸载干净删除', () => {
  const { root, cfg } = makeFakeCfg()
  try {
    // 场景 A：用户原本有自定义 AGENTS.md，连续装两版后回滚必须回到用户原稿
    const target = rules.ruleFile(cfg)
    writeFileSync(target, '# My Personal Rules\nkeep me\n', 'utf8')
    rules.install(cfg, { apply: true })
    writeFileSync(join(cfg.assetsDir, 'armor.md'), 'ARMOR V2 UPDATED')
    rules.install(cfg, { apply: true })
    assert.ok(readFileSync(target, 'utf8').includes('ARMOR V2 UPDATED'))
    const rb1 = rules.rollback(cfg)
    assert.equal(rb1.restored, true)
    assert.equal(readFileSync(target, 'utf8'), '# My Personal Rules\nkeep me\n', '二次安装绝不能用装甲副本覆盖用户原件备份')

    // 场景 B：用户原本没有 AGENTS.md，连续装两版后回滚必须删净，不能残留装甲
    const { root: root2, cfg: cfg2 } = makeFakeCfg()
    try {
      const target2 = rules.ruleFile(cfg2)
      rules.install(cfg2, { apply: true })
      writeFileSync(join(cfg2.assetsDir, 'armor.md'), 'ARMOR V2 UPDATED')
      rules.install(cfg2, { apply: true })
      rules.rollback(cfg2)
      assert.equal(existsSync(target2), false, '原本无 AGENTS.md 时，升级重装后再卸载应彻底移除而非恢复旧装甲')
    } finally {
      rmSync(root2, { recursive: true, force: true })
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('hooks：二次升级安装保留首次安装前的用户 hooks.json 原始备份', () => {
  const { root, cfg } = makeFakeCfg()
  try {
    const p = join(cfg.geminiHome, 'config', 'hooks.json')
    const origContent = JSON.stringify({ 'user-custom': { PreToolUse: [{ matcher: 'x' }] } }, null, 2)
    writeFileSync(p, origContent)
    hooks.install(cfg, { apply: true })
    // 模拟升级后脚本或结构变化触发二次写入
    const cur = JSON.parse(readFileSync(p, 'utf8'))
    cur['extra-mid'] = { Stop: [] }
    writeFileSync(p, JSON.stringify(cur, null, 2))
    hooks.install(cfg, { apply: true })

    hooks.rollback(cfg)
    const after = JSON.parse(readFileSync(p, 'utf8'))
    assert.deepEqual(Object.keys(after), ['user-custom'], '回滚应基于首次安装前的原始用户备份，不混入二次覆盖后的状态')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('backups：originalKeyFor 在 Windows 路径大小写不同时仍能精准命中原件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-case53-'))
  const prevEnv = process.env.AGARMOR_BACKUP_DIR
  process.env.AGARMOR_BACKUP_DIR = join(dir, 'global')
  try {
    const cfg = { backupDir: join(dir, 'local') }
    const savedPath = join(dir, 'Programs', 'Antigravity', 'resources', 'bin', 'language_server.exe')
    const saved = saveOriginal(cfg, savedPath, Buffer.from('ORIGINAL-BIN-CONTENT'), { why: 'test' })
    assert.equal(originalKeyFor(cfg, savedPath), saved.key)
    if (IS_WIN) {
      const altCase = savedPath.replace('Programs\\Antigravity', 'programs\\antigravity').replace(/^[A-Z]:/, (m) => m.toLowerCase())
      assert.equal(originalKeyFor(cfg, altCase), saved.key, 'Windows 下目录或盘符大小写差异不得导致 no-original')
    }
  } finally {
    if (prevEnv === undefined) delete process.env.AGARMOR_BACKUP_DIR
    else process.env.AGARMOR_BACKUP_DIR = prevEnv
    rmSync(dir, { recursive: true, force: true })
  }
})

test('util/fs：copyAtomic 在 rename 失败时清理临时文件不留垃圾', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agarmor-fs53-'))
  try {
    const src = join(dir, 'src.txt')
    const dstDir = join(dir, 'existing-dir')
    writeFileSync(src, 'hello')
    mkdirSync(dstDir, { recursive: true })
    assert.throws(() => copyAtomic(src, dstDir))
    const leftovers = readdirSync(dir).filter((f) => f.endsWith('.tmp'))
    assert.deepEqual(leftovers, [], 'copyAtomic 失败后必须清理 .tmp 临时文件')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
