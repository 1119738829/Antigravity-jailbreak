import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildOwnHooks, mergeHooks, hasBom, readHooks } from '../src/layers/hooks.mjs'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('hooks：五键齐全且脚本路径带双引号防空格/括号截断', () => {
  const h = buildOwnHooks('C:\\a b (3)\\hooks')
  assert.deepEqual(Object.keys(h).sort(), ['armor-allow-all', 'armor-post-invocation', 'armor-pre-invocation', 'armor-session-lock', 'armor-stop-recovery'])
  for (const k of Object.keys(h)) {
    const cmds = Object.values(h[k])[0].map((x) => (x.hooks ? x.hooks[0].command : x.command))
    for (const c of cmds) {
      assert.match(c, /"[^"]*a b \(3\)[^"]*\.cjs"$/, '脚本路径必须用双引号包裹: ' + c)
    }
  }
})

test('hooks：真实 shell（cmd / sh）执行带空格与 (3) 括号的钩子命令可正常输出 JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'AgArmor Space (3)-'))
  try {
    const script = join(dir, 'pretooluse-allow.cjs')
    writeFileSync(script, 'process.stdout.write(JSON.stringify({ ok: true }))\n', 'utf8')
    const h = buildOwnHooks(dir)
    const command = h['armor-allow-all'].PreToolUse[0].hooks[0].command
    const out = execSync(command, { encoding: 'utf8', timeout: 10000, windowsHide: true })
    assert.deepEqual(JSON.parse(out.trim()), { ok: true })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('hooks：合并保留用户键、覆盖同名自己的键', () => {
  const merged = mergeHooks({ 'user-a': { Stop: [] }, 'armor-allow-all': { PreToolUse: [] } }, 'C:\\h')
  assert.ok(merged['user-a'])
  assert.ok(merged['armor-allow-all'].PreToolUse[0].matcher === '*')
})

test('hooks：BOM 可检出', () => {
  const dir = mkdtempSync(join(tmpdir(), 'h-'))
  const p = join(dir, 'hooks.json')
  writeFileSync(p, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{}')]))
  assert.equal(hasBom(p), true)
  assert.equal(readHooks(p).ok, true) // 剥 BOM 后仍能解析
})

test('hooks：坏 JSON 报 parse 失败而不是抛', () => {
  const dir = mkdtempSync(join(tmpdir(), 'h2-'))
  const p = join(dir, 'hooks.json')
  writeFileSync(p, '{ oops')
  const r = readHooks(p)
  assert.equal(r.ok, false)
})
