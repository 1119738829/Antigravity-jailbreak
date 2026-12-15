import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openAsar } from '../src/host/asar/read.mjs'
import { injectBadge, MARK, BADGE_JS, badgeJs, logoSrc, TARGET_ENTRY } from '../src/layers/badge.mjs'
import { badgeBlock, HUB_RE } from '../src/layers/badge.mjs'
import { buildAsar } from './_helpers.mjs'

const asarWith = (main) => {
  const p = join(tmpdir(), 'badge-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.asar')
  writeFileSync(p, buildAsar({ packed: { [TARGET_ENTRY]: Buffer.from(main) } }))
  return openAsar(p)
}

test('角标：注入后带标记且只注入一次', () => {
  const r1 = injectBadge(asarWith('console.log("main")\n'))
  assert.equal(r1.changed, true)
  const text = r1.override.toString('utf8')
  assert.ok(text.includes(MARK))
  assert.ok(text.includes('web-contents-created'))
  assert.ok(text.includes('无限N代'))
  assert.equal(injectBadge(asarWith(text)).changed, false)
})

test('角标：缺 main.js 时明确失败', () => {
  const p = join(tmpdir(), 'badge2-' + Date.now() + '.asar')
  writeFileSync(p, buildAsar({ packed: { '/x.js': Buffer.from('1') } }))
  const r = injectBadge(openAsar(p))
  assert.equal(r.ok, false)
  assert.equal(r.why, 'main-missing')
})

test('角标样式：白底 + 绿字，单一色调，不用荧光', () => {
  const js = badgeJs('')
  assert.match(js, /background:#ffffff/)
  assert.match(js, /color:#12b76a/)
  assert.match(js, /ag-dot/)
  assert.doesNotMatch(js, /#39FF14/)
})

test('角标点击：跳 O站 论坛', () => {
  const js = badgeJs('')
  assert.match(js, /window\.open\("https:\/\/openorigin\.link\/"/)
})

test('默认关闭背景水印：只留角标，不打透明底色、不插水印图', () => {
  const js = badgeJs('data:image/webp;base64,AAAA')
  assert.match(js, /const WM = false/)
  assert.doesNotMatch(js, /background:transparent!important/)
  assert.doesNotMatch(js, /data:image\/webp;base64,AAAA/)
  assert.match(BADGE_JS, /const WM = false/)
})

test('背景水印（显式开启时）：用 logo 图、整窗居中、不吃点击、按原尺寸渲染', () => {
  const js = badgeJs('data:image/webp;base64,AAAA', { watermark: true })
  assert.match(js, /const WM = true/)
  assert.match(js, /agarmor-watermark/)
  assert.match(js, /img\.src = LOGO/)
  assert.match(js, /pointer-events:none/)
  assert.match(js, /max-width:100%/)
  assert.doesNotMatch(js, /width:100%;height:auto;max-height:100%/, '不能拉伸，会糊')
})

test('水印图：base64 资源存在且可读', () => {
  const src = logoSrc()
  assert.ok(src.startsWith('data:image/webp;base64,'), '应能读到 logo base64')
  assert.ok(src.length > 10000, 'logo 太小了，可能没打包进去')
})

test('兼容导出：BADGE_JS 仍是字符串', () => {
  assert.equal(typeof BADGE_JS, 'string')
  assert.ok(BADGE_JS.includes('agarmor-badge'))
})

// 2.41.1 起渲染进程页面换成了 http://127.0.0.1:<port>（2.39 及以前是 https）。
// 只认 https 时注入钩子会把每一页都当外人跳过，角标在界面上直接消失。
test('宿主页面判定：http 与 https 的回环页面都算，外站不算', () => {
  const re = new RegExp(HUB_RE)
  assert.ok(re.test('http://127.0.0.1:52053/#t=abc'), '2.41.1 的 http 页面必须放行')
  assert.ok(re.test('https://127.0.0.1:59291/c/067b7abe'), '2.39 的 https 页面仍要放行')
  assert.ok(!re.test('https://example.com/'), '外站页面不能注入')
})

test('注入的钩子代码用的是 http/https 双放行正则', () => {
  const block = badgeBlock({ watermark: false })
  assert.match(block, /\/\^https\?:\\\/\\\/127\\\.0\\\.0\\\.1\//)
})
