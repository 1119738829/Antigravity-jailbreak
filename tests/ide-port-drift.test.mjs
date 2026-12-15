// 端口错位回归：改道已经落盘、但 divert 顺延过端口时，asar 里指的是旧端口。
// 旧实现只认 "127.0.0.1:"，会把这种错位判成 aligned → 重启后账号直接连不上。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { status, install } from '../src/layers/ide.mjs'
import { buildAsar } from './_helpers.mjs'

function hostWithAsar(asarBuf) {
  const tmp = mkdtempSync(join(tmpdir(), 'agarmor-port-'))
  const host = join(tmp, 'host')
  mkdirSync(join(host, 'resources'), { recursive: true })
  const asarPath = join(host, 'resources', 'app.asar')
  writeFileSync(asarPath, asarBuf)
  return { hostRoot: host, asarPath, asarOrigPath: asarPath + '.armor-orig', divert: { port: 50100 } }
}

const asarPointingAt = (port) => buildAsar({
  packed: {
    '/package.json': Buffer.from(JSON.stringify({ name: 'fixture', version: '2.41.1' })),
    '/dist/lsDefaults.js': Buffer.from(
      "exports.LS_API_SERVER_URL = 'http://127.0.0.1:" + port + "';\n" +
      "exports.LS_CLOUD_CODE_ENDPOINT = 'http://127.0.0.1:" + port + "';\n" +
      "function baseLsArgs() { return ['--api_server_url', exports.LS_API_SERVER_URL, '--cloud_code_endpoint', exports.LS_CLOUD_CODE_ENDPOINT] }\n",
    ),
    '/dist/main.js': Buffer.from('console.log(1)\n'),
  },
})

test('asar 端口与配置端口不一致时 status 报 port-drift 且待办非零', () => {
  const cfg = hostWithAsar(asarPointingAt(50101))
  const st = status(cfg, null)
  assert.ok(st.notes.includes('port-drift'), '端口错位必须被点名：' + JSON.stringify(st.notes))
  assert.ok(st.pending > 0, '有错位就要有待办')
})

test('asar 指向官方地址时报 points-at-google', () => {
  const cfg = hostWithAsar(buildAsar({
    packed: {
      '/package.json': Buffer.from(JSON.stringify({ name: 'fixture', version: '2.41.1' })),
      '/dist/lsDefaults.js': Buffer.from(
        "exports.LS_API_SERVER_URL = 'https://generativelanguage.googleapis.com';\n" +
        "exports.LS_CLOUD_CODE_ENDPOINT = 'https://daily-cloudcode-pa.googleapis.com';\n" +
        "function baseLsArgs() { return ['--api_server_url', exports.LS_API_SERVER_URL, '--cloud_code_endpoint', exports.LS_CLOUD_CODE_ENDPOINT] }\n",
      ),
      '/dist/main.js': Buffer.from('console.log(1)\n'),
    },
  }))
  const st = status(cfg, null)
  assert.ok(st.notes.includes('points-at-google'))
  assert.ok(!st.notes.includes('port-drift'))
})

test('端口一致时不再报错位（aligned 依赖角标键也补齐）', () => {
  const cfg = hostWithAsar(asarPointingAt(50100))
  const st = status(cfg, null)
  assert.ok(!st.notes.includes('port-drift'))
  assert.ok(!st.notes.includes('points-at-google'))
})
