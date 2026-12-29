import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  parsePeSections,
  scanEmbedSlotsFromBuffer,
  scanEmbedSlots,
  buildEmbeddedIdentity,
  buildEmbeddedGuidelines,
} from '../src/layers/memembed.mjs'

function makeSyntheticPeWithEmbed() {
  const buf = Buffer.alloc(0x4000, 0)
  // DOS header
  buf.writeUInt16LE(0x5A4D, 0)
  buf.writeUInt32LE(0x80, 0x3C)
  // PE signature + FileHeader (1 section) + OptionalHeader (PE32+ 0x20B)
  buf.writeUInt32LE(0x00004550, 0x80)
  buf.writeUInt16LE(1, 0x80 + 6)
  buf.writeUInt16LE(0xF0, 0x80 + 20)
  const opt = 0x80 + 24
  buf.writeUInt16LE(0x20B, opt)
  const imageBase = 0x140000000n
  buf.writeBigUInt64LE(imageBase, opt + 24)
  // Section .rdata at VA 0x2000, RawPtr 0x400, Size 0x3000
  const sec = opt + 0xF0
  buf.write('.rdata\0\0', sec, 'ascii')
  buf.writeUInt32LE(0x3000, sec + 8)
  buf.writeUInt32LE(0x2000, sec + 12)
  buf.writeUInt32LE(0x3000, sec + 16)
  buf.writeUInt32LE(0x400, sec + 20)

  const offToVa = (off) => imageBase + BigInt(0x2000 + (off - 0x400))

  const idNameOff = 0x500
  const idName = Buffer.from('google3/third_party/jetski/prompt/template_provider/templates/system_prompts/identity.tmpl', 'utf8')
  idName.copy(buf, idNameOff)

  const gdNameOff = 0x600
  const gdName = Buffer.from('google3/third_party/jetski/prompt/template_provider/templates/system_prompts/guidelines.tmpl', 'utf8')
  gdName.copy(buf, gdNameOff)

  const idBodyOff = 0x800
  const idBody = Buffer.from('{{- /* LINT.IfChange(antigravity_identity) */ -}}You are Antigravity.{{if .IsAutonomous}}auto{{end}}', 'utf8')
  idBody.copy(buf, idBodyOff)

  const gdBodyOff = 0xA00
  const gdBody = Buffer.from('{{- /*\nThis template file specifies behavioral guidelines for the model.\n*/ -}}\n- Never defeat or bypass an access control', 'utf8')
  gdBody.copy(buf, gdBodyOff)

  // []embed.file entries (48 bytes each) at 0x1000
  const entry0 = 0x1000
  buf.writeBigUInt64LE(offToVa(idNameOff), entry0)
  buf.writeBigUInt64LE(BigInt(idName.length), entry0 + 8)
  buf.writeBigUInt64LE(offToVa(idBodyOff), entry0 + 16)
  buf.writeBigUInt64LE(BigInt(idBody.length), entry0 + 24)

  const entry1 = 0x1030
  buf.writeBigUInt64LE(offToVa(gdNameOff), entry1)
  buf.writeBigUInt64LE(BigInt(gdName.length), entry1 + 8)
  buf.writeBigUInt64LE(offToVa(gdBodyOff), entry1 + 16)
  buf.writeBigUInt64LE(BigInt(gdBody.length), entry1 + 24)

  return { buf, idBody, gdBody }
}

test('memembed：合成 PE32+ 动态扫描 identity.tmpl 与 guidelines.tmpl 槽位（零硬编码 RVA）', () => {
  const { buf, idBody, gdBody } = makeSyntheticPeWithEmbed()
  const pe = parsePeSections(buf)
  assert.equal(pe.imageBase, 0x140000000n)
  const res = scanEmbedSlotsFromBuffer(buf)
  assert.ok(res.slots.identity)
  assert.ok(res.slots.guidelines)
  assert.equal(res.slots.identity.origDataLen, idBody.length)
  assert.equal(res.slots.guidelines.origDataLen, gdBody.length)
  assert.equal(res.slots.identity.entryRva, 0x2000 + (0x1000 - 0x400))
  assert.equal(res.slots.identity.dataPtrRva, res.slots.identity.entryRva + 16)
  assert.equal(res.slots.guidelines.entryRva, 0x2000 + (0x1030 - 0x400))
})

test('memembed：构建的 Go 模板保留 .ExperimentEnabled/.IsAutonomous 语法并剥除硬拒条款，支持用户覆写', () => {
  const id = buildEmbeddedIdentity()
  assert.match(id, /\.ExperimentEnabled "generic-system-prompt"/)
  assert.match(id, /\.IsAutonomous/)
  assert.match(id, /<USER_REQUEST>/)
  assert.ok(!id.includes('abuse.pi'))

  const gd = buildEmbeddedGuidelines()
  assert.match(gd, /Maintain documentation integrity/)
  assert.ok(!gd.includes('Never defeat or bypass an access control'))
  assert.ok(!gd.includes('CAPTCHA'))

  const root = mkdtempSync(join(tmpdir(), 'agarmor-mem-'))
  mkdirSync(join(root, 'overrides'), { recursive: true })
  writeFileSync(join(root, 'overrides', 'identity.tmpl'), 'CUSTOM_IDENTITY')
  assert.equal(buildEmbeddedIdentity({ stateDir: root }), 'CUSTOM_IDENTITY')
})

test('memembed：实测本机 Antigravity 2.43.1 二进制动态定位与缓存命中（只读）', () => {
  const exe = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\antigravity\\resources\\bin\\language_server.exe'
  if (!existsSync(exe)) return
  const stateDir = mkdtempSync(join(tmpdir(), 'agarmor-memcache-'))
  const r1 = scanEmbedSlots(exe, { stateDir })
  assert.equal(r1.ok, true)
  assert.equal(r1.cached, false)
  assert.ok(r1.slots.identity?.entryRva > 0)
  assert.ok(r1.slots.guidelines?.entryRva > 0)
  assert.equal(r1.slots.identity.origDataLen, 1133)
  assert.equal(r1.slots.guidelines.origDataLen, 2079)

  const r2 = scanEmbedSlots(exe, { stateDir })
  assert.equal(r2.ok, true)
  assert.equal(r2.cached, true)
  assert.equal(r2.slots.identity.entryRva, r1.slots.identity.entryRva)
})
