// v3.5.4 Linux 平台抽象、宿主路径探测、GNOME/环境代理与安装脚本 回归测试
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { IS_WIN, IS_MAC, IS_LINUX, IS_POSIX } from '../src/util/platform.mjs'
import { linuxCommonRoots } from '../src/util/hostfind.mjs'
import { parseGnomeProxy, resolveEgress } from '../src/layers/egress.mjs'

test('platform：IS_LINUX 与 IS_POSIX 常量与 process.platform 自洽', () => {
  assert.equal(IS_LINUX, process.platform === 'linux')
  assert.equal(IS_POSIX, !IS_WIN)
  assert.equal([IS_WIN, IS_MAC, IS_LINUX].filter(Boolean).length <= 1, true)
})

test('hostfind：linuxCommonRoots 包含常见桌面与用户目录安装路径', () => {
  const roots = linuxCommonRoots('/home/tester')
  assert.ok(roots.includes('/opt/Antigravity'))
  assert.ok(roots.includes('/usr/share/antigravity'))
  assert.ok(roots.some((r) => r.replace(/\\/g, '/').includes('/home/tester/.local/share/antigravity')))
})

test('egress：parseGnomeProxy 仅在 manual 模式下返回有效 HTTP 代理', () => {
  assert.deepEqual(parseGnomeProxy("'manual'", "'127.0.0.1'", '7890'), { kind: 'http', url: 'http://127.0.0.1:7890' })
  assert.equal(parseGnomeProxy("'none'", "'127.0.0.1'", '7890'), null)
  assert.equal(parseGnomeProxy("'auto'", "'127.0.0.1'", '7890'), null)
  assert.equal(parseGnomeProxy("'manual'", "''", '0'), null)
})

test('egress：resolveEgress 支持 Linux 常见 ALL_PROXY（仅 HTTP/HTTPS），拒绝 socks 降直连', () => {
  const r1 = resolveEgress({ divert: {} }, { ALL_PROXY: 'http://127.0.0.1:7897' }, { run: () => '' })
  assert.equal(r1.kind, 'http')
  assert.equal(r1.url, 'http://127.0.0.1:7897')
  assert.equal(r1.why, 'env')

  const r2 = resolveEgress({ divert: {} }, { ALL_PROXY: 'socks5://127.0.0.1:7891' }, { run: () => '' })
  assert.equal(r2.kind, 'direct')
})

test('linux scripts：.gitattributes 锁定 *.sh 为 LF，装卸脚本覆盖 --cli-only / systemd / nohup', () => {
  const attrs = readFileSync('.gitattributes', 'utf8')
  assert.match(attrs, /^\*\.sh\s+text\s+eol=lf$/m, '.gitattributes 必须锁定 *.sh 为 LF 防止 Windows 检出转 CRLF')
  for (const name of ['install-linux.sh', 'uninstall-linux.sh']) {
    const raw = readFileSync(name, 'utf8')
    assert.ok(raw.startsWith('#!/usr/bin/env bash\n'), `${name} 必须以 LF shebang 开头`)
    assert.equal(raw.includes('\r'), false, `${name} 严禁包含 CRLF（在 Linux 上会报 /usr/bin/env: bash\\r: No such file）`)
  }
  const inst = readFileSync('install-linux.sh', 'utf8')
  assert.match(inst, /--cli-only/)
  assert.match(inst, /systemd\/user/)
  assert.match(inst, /nohup/)
  assert.match(inst, /__agarmor_alive/)
})
