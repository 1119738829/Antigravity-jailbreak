import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../src/util/paths.mjs'

test('v4.0.2：所有用户入口 .sh 脚本均为纯 LF 且无 UTF-8 BOM（避免 macOS/Linux bash\\r 报错）', () => {
  for (const rel of ['install.sh', 'uninstall.sh', 'start-proxy.sh', 'start.sh', 'install-linux.sh', 'uninstall-linux.sh']) {
    const buf = readFileSync(join(ROOT, rel))
    assert.ok(!(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF), `${rel} 不得带 UTF-8 BOM`)
    assert.ok(!buf.toString('utf8').includes('\r\n'), `${rel} 不得含 CRLF`)
  }
})

test('v4.0.2：install.ps1 严格校验 install 退出码不被 scrub 覆盖，并支持 -ZeroPatch', () => {
  const src = readFileSync(join(ROOT, 'install.ps1'), 'utf8')
  assert.match(src, /\[switch\]\$ZeroPatch/)
  assert.match(src, /\$installCode\s*=\s*\$LASTEXITCODE/)
  assert.match(src, /if\s*\(\$installCode\s*-ne\s*0\)/)
})

test('v4.0.2：verify.ps1 与 upgrade.ps1 自动感知 routing.mode=env（零改盘模式）', () => {
  const v = readFileSync(join(ROOT, 'verify.ps1'), 'utf8')
  assert.match(v, /routing\.mode\s*-eq\s*'env'/)
  assert.match(v, /verify\s+--zero-patch/)
  const u = readFileSync(join(ROOT, 'scripts', 'upgrade.ps1'), 'utf8')
  assert.match(u, /routing\.mode\s*-eq\s*'env'/)
  assert.match(u, /ensure.*--zero-patch/)
})

test('v4.0.2：start-proxy.ps1 幂等调用 divert start --watchdog，不再重复拉起多余 watchdog', () => {
  const src = readFileSync(join(ROOT, 'start-proxy.ps1'), 'utf8')
  assert.match(src, /divert\s+start\s+--watchdog/)
  assert.ok(!src.includes("Start-Process -FilePath $node.Source -ArgumentList @($Cli, 'divert', 'watchdog')"))
})

test('v4.0.2：macOS install.sh 检测 TCC 受保护目录并提醒防 EX_CONFIG 78', () => {
  const src = readFileSync(join(ROOT, 'install.sh'), 'utf8')
  assert.match(src, /EX_CONFIG/)
  assert.match(src, /Downloads/)
})
