// 角标 + 背景水印：往 Electron 主进程塞一段「页面每次加载后注入 UI」的代码
//
// 为什么不走 CDP：宿主默认不开 9222，开还要改快捷方式。主进程的
// web-contents-created / did-finish-load 是现成钩子，不需要外部端口。
//
// 抗丢失（踩过）：只挂一次 did-finish-load，SPA 重渲染或刷新就没了。
// 现在四重时机 + 5 次轮询补插，且对"钩子注册前就已经开着的窗口"也补一遍。
import { readEntry } from '../host/asar/read.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MARK = '/* agarmor-badge v19 */'
export const OLD_MARKS = [
  '/* agarmor-badge v1 */', '/* agarmor-badge v2 */', '/* agarmor-badge v3 */', '/* agarmor-badge v4 */',
  '/* agarmor-badge v5 */', '/* agarmor-badge v6 */', '/* agarmor-badge v7 */', '/* agarmor-badge v8 */',
  '/* agarmor-badge v9 */', '/* agarmor-badge v10 */', '/* agarmor-badge v11 */', '/* agarmor-badge v12 */',
  '/* agarmor-badge v13 */', '/* agarmor-badge v14 */', '/* agarmor-badge v15 */', '/* agarmor-badge v16 */',
  '/* agarmor-badge v17 */', '/* agarmor-badge v18 */', MARK,
]
export const TEXT = '无限N代'
export const SOURCE = 'https://openorigin.link/'
export const TARGET_ENTRY = '/dist/main.js'
// 2.41.1 起渲染进程页面是 http://127.0.0.1:<port>（2.39 及以前是 https）。
// 只认 https 会把整页跳过 —— 角标永远注不进去，这里两种都放行。
export const HUB_RE = '^https?:\\/\\/127\\.0\\.0\\.1'

const HERE = dirname(fileURLToPath(import.meta.url))
const B64_PATH = join(HERE, '..', '..', 'assets', 'logo-neon-wm.b64')

/** 背景水印图（base64 webp，透明底） */
export function logoSrc() {
  if (!existsSync(B64_PATH)) return ''
  return 'data:image/webp;base64,' + readFileSync(B64_PATH, 'utf8').trim()
}

/**
 * 生成注入渲染进程的脚本。
 * watermark=false 只留角标：不插水印节点，也不把应用底色打透明
 * （打透明是为了让水印透出来，水印关掉后必须一起停，否则正文会浮在窗口底色上）。
 */
export const badgeJs = (logoSrcUrl = '', { watermark = false } = {}) => {
  // 水印相关的样式：水印本体 + 把应用底色打透明（后者是水印能透出来的前提）
  const wmCss = watermark
    ? [
      /* 背景水印：用原图 logo，整窗居中；放到内容背后（z=-1），应用自己的白底被打透明后就能透出来 */
      '#agarmor-watermark{position:fixed;left:0;top:0;display:flex;align-items:center;justify-content:center;',
      'pointer-events:none;z-index:-1;user-select:none;transition:none;overflow:hidden}',
      '#agarmor-watermark img{width:auto;max-width:100%;max-height:100%;height:auto;',
      'opacity:.8;image-rendering:-webkit-optimize-contrast}',
      '#agarmor-watermark span{white-space:nowrap;font-family:system-ui,"Segoe UI","Microsoft YaHei",sans-serif;',
      'font-weight:900;font-style:italic;color:#3CFF2E;opacity:.7;',
      'text-shadow:0 0 22px rgba(60,255,46,.75),0 0 60px rgba(60,255,46,.45)}',
      /* 隐藏应用自带的白底 / 面板底色，让 logo 成为背景 */
      'html,body{background:transparent!important}',
      '.agy-home{background:transparent!important}',
      /* 顺手把应用自带的那个灰色 A 标记收掉，背景只留我们的 logo */
      'svg.home-greeting-mark{display:none!important}',
    ].join('')
    : ''

  return `(() => {
  const V = 25
  const WM = ${watermark ? 'true' : 'false'}
  const LOGO = ${JSON.stringify(watermark ? logoSrcUrl : '')}

  // 样式与水印放在版本守卫之前：样式升级必须能打进已有的 style 节点
  const ensureStyles = () => {
    try {
      let st = document.getElementById('agarmor-badge-style')
      if (!st) {
        st = document.createElement('style')
        st.id = 'agarmor-badge-style'
        document.documentElement.appendChild(st)
      }
      st.textContent = [
        /* 角标：白底 + 绿字，单一色调，不用荧光 */
        '#agarmor-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 13px;border-radius:999px;',
        'background:#ffffff;color:#12b76a;border:1px solid rgba(18,183,106,.55);',
        'font:700 13px/1.5 system-ui,"Segoe UI",sans-serif;letter-spacing:.6px;cursor:grab;user-select:none;touch-action:none;',
        'box-shadow:0 2px 10px rgba(0,0,0,.16);transition:transform .16s ease,box-shadow .16s ease}',
        // Electron 的标题栏 drag 区域会吞鼠标事件；角标可能被拖到其上方。
        '#agarmor-badge,#agarmor-badge *{-webkit-app-region:no-drag!important;app-region:no-drag!important}',
        '#agarmor-badge:hover{transform:translateY(-1px);box-shadow:0 4px 16px rgba(18,183,106,.35)}',
        '#agarmor-badge .ag-dot{width:6px;height:6px;border-radius:50%;background:#12b76a}',
        ${JSON.stringify(wmCss)}
      ].join('')
    } catch (e) {}
  }
  const ensureWatermark = () => {
    if (!WM) {
      try {
        const old = document.getElementById('agarmor-watermark')
        if (old) old.remove()
      } catch (e) {}
      return
    }
    try {
      let w = document.getElementById('agarmor-watermark')
      if (!w) {
        w = document.createElement('div')
        w.id = 'agarmor-watermark'
        document.documentElement.appendChild(w)
      }
      // 版本不符 / 节点类型不对（上一版可能留了 span 或 img）→ 整个重建
      const wantImg = Boolean(LOGO)
      const first = w.firstElementChild
      const ok = w.dataset.v === String(V) && first && ((wantImg && first.tagName === 'IMG') || (!wantImg && first.tagName === 'SPAN'))
      if (ok) return
      w.textContent = ''
      if (wantImg) {
        const img = document.createElement('img')
        img.src = LOGO
        img.alt = ''
        img.draggable = false
        w.appendChild(img)
      } else {
        const s = document.createElement('span')
        s.textContent = '${TEXT}'
        w.appendChild(s)
      }
      w.dataset.v = String(V)
    } catch (e) {}
  }
  ensureStyles()
  ensureWatermark()

  const EXIST = document.getElementById('agarmor-badge')
  if (EXIST && window.__agarmorBadgeV === V) return false
  const d = EXIST || document.createElement('div')
  d.id = 'agarmor-badge'
  d.innerHTML = '<span class="ag-dot"></span><span>${TEXT}</span>'
  d.title = '拖动调整位置，右键恢复自动位置；点击查看项目来源'
  Object.assign(d.style, {
    position: 'fixed', left: '0px', top: '0px', right: 'auto', bottom: 'auto', zIndex: '2147483001',
  })
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi))
  const validPosition = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
  let saved = validPosition(window.__agarmorBadgeSavedPosition) ? window.__agarmorBadgeSavedPosition : null
  let drag = null
  let suppressClick = false
  const moveNotice = (p) => {
    window.__agarmorBadgeMoved = { ...p, id: String(Date.now()) + '-' + Math.random() }
  }
  d.onpointerdown = (e) => {
    if (e.button !== 0) return
    const r = d.getBoundingClientRect()
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false }
    try { d.setPointerCapture(e.pointerId) } catch (e) {}
  }
  d.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    e.preventDefault()
    const bw = d.offsetWidth || 72, bh = d.offsetHeight || 24
    d.style.left = Math.round(clamp(drag.left + dx, 6, Math.max(6, innerWidth - bw - 6))) + 'px'
    d.style.top = Math.round(clamp(drag.top + dy, 6, Math.max(6, innerHeight - bh - 6))) + 'px'
  }
  d.onpointerup = (e) => {
    if (!drag || e.pointerId !== drag.id) return
    if (drag.moved) {
      const bw = d.offsetWidth || 72, bh = d.offsetHeight || 24
      saved = {
        x: clamp(parseFloat(d.style.left) / Math.max(1, innerWidth - bw), 0, 1),
        y: clamp(parseFloat(d.style.top) / Math.max(1, innerHeight - bh), 0, 1),
      }
      moveNotice(saved)
      suppressClick = true
      setTimeout(() => { suppressClick = false }, 0)
    }
    drag = null
  }
  d.onpointercancel = () => { drag = null }
  d.oncontextmenu = (e) => {
    e.preventDefault()
    saved = null
    moveNotice({ reset: true })
    place()
  }
  d.onclick = (e) => {
    if (suppressClick) { e.preventDefault(); suppressClick = false; return }
    try { window.open(${JSON.stringify(SOURCE)}, '_blank') } catch (e) {}
  }
  // 挂在 documentElement 而不是 body：SPA 首屏会把 body 的子节点整片换掉
  if (!d.isConnected) document.documentElement.appendChild(d)
  window.__agarmorBadgeV = V
  try { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }) } catch (e) {}

  // 找输入框：contenteditable / textarea / role=textbox，取视口下半部、靠中间、面积最大的那个
  const findAnchor = () => {
    const sel = '[contenteditable="true"], textarea, [role="textbox"]'
    let best = null, bestArea = 0
    const cx = innerWidth / 2
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect()
      if (r.width < 40 || r.height < 8) continue
      if (r.top < innerHeight * 0.45) continue
      if (Math.abs(r.left + r.width / 2 - cx) > innerWidth * 0.35) continue
      const a = r.width * r.height
      if (a > bestArea) { bestArea = a; best = el }
    }
    if (!best) return null
    let card = best, guard = 0
    while (card.parentElement && guard++ < 4) {
      const pr = card.parentElement.getBoundingClientRect()
      if (pr.width > card.getBoundingClientRect().width * 1.05) card = card.parentElement
      else break
    }
    return card
  }

  // 把应用自带的整屏底色打透明（只动近乎满屏的元素，卡片和小面板不碰）
  const hideAppBackground = () => {
    if (!WM) return
    try {
      const vw = innerWidth, vh = innerHeight
      const mine = document.getElementById('agarmor-watermark')
      // 多跑几趟：把一层打透明，下一层才会露出来
      for (let pass = 0; pass < 3; pass++) {
        for (const el of document.querySelectorAll('body, body *')) {
          if (el === mine || (mine && mine.contains(el))) continue
          if (el.dataset.agarmorBg === '1') continue
          const r = el.getBoundingClientRect()
          if (r.width < vw * 0.7 || r.height < vh * 0.7) continue
          const cs = getComputedStyle(el)
          const bg = cs.backgroundColor
          if (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') continue
          el.style.setProperty('background-color', 'transparent', 'important')
          el.style.setProperty('background-image', 'none', 'important')
          el.dataset.agarmorBg = '1'
        }
      }
      if (document.documentElement) document.documentElement.style.setProperty('background-color', 'transparent', 'important')
    } catch (e) {}
  }

  const place = () => {
    if (!d.isConnected) document.documentElement.appendChild(d) // 被 SPA 清掉就补回
    ensureWatermark()
    hideAppBackground()
    if (drag) return

    // 水印按**窗口**居中（背景居中就是整窗正中，不跟着侧栏/输入框跑）
    if (WM) {
      const wm = document.getElementById('agarmor-watermark')
      const span = wm && wm.firstElementChild
      if (wm && span) {
        wm.style.left = '0px'
        wm.style.top = '0px'
        wm.style.width = innerWidth + 'px'
        wm.style.height = innerHeight + 'px'
        const size = Math.max(56, Math.min(innerWidth * 0.20, innerHeight * 0.36))
        span.style.fontSize = Math.round(size) + 'px'
      }
    }

    const br = d.getBoundingClientRect()
    const bw = br.width || 72, bh = br.height || 24
    const a = saved ? null : findAnchor()
    let left, top
    if (saved) {
      left = saved.x * Math.max(0, innerWidth - bw)
      top = saved.y * Math.max(0, innerHeight - bh)
    } else if (a) {
      const r = a.getBoundingClientRect()
      left = r.left + r.width / 2 - bw / 2
      top = r.top - bh - 8
    } else {
      left = innerWidth / 2 - bw / 2
      top = innerHeight - bh - 60
    }
    left = Math.max(6, Math.min(left, innerWidth - bw - 6))
    top = Math.max(6, Math.min(top, innerHeight - bh - 6))
    d.style.left = Math.round(left) + 'px'
    d.style.top = Math.round(top) + 'px'
  }

  place()
  requestAnimationFrame(place); setTimeout(place, 240); setTimeout(place, 900)
  if (!window.__agarmorBadgeWatch) {
    window.__agarmorBadgeWatch = 1
    addEventListener('resize', place, { passive: true })
    addEventListener('scroll', place, { passive: true, capture: true })
    try { new ResizeObserver(place).observe(document.body) } catch (e) {}
    try {
      new MutationObserver(() => requestAnimationFrame(place))
        .observe(document.documentElement, { childList: true, subtree: true })
    } catch (e) {}
    setInterval(place, 1200)
  }
})()`
}

/** 兼容旧调用（默认只留角标，不插背景水印） */
export const BADGE_JS = badgeJs('', { watermark: false })

/** 按配置生成：divert/badge 走同一份 config，水印默认关闭（显式 watermark.enabled === true 才开） */
export const badgeJsFor = (cfg) => {
  const wm = cfg?.watermark?.enabled === true
  return badgeJs(wm ? logoSrc() : '', { watermark: wm })
}

/** 主进程侧：四重时机 + 轮询补插 + 处理已存在的窗口 */
export function badgeBlock(opts = {}) {
  const wm = opts?.watermark === true
  const js = JSON.stringify(badgeJs(wm ? logoSrc() : '', { ...opts, watermark: wm }))
  const re = "/^https?:\\/\\/127\\.0\\.0\\.1/"
  return [
    MARK,
    'try {',
    "  const { app: _agApp, webContents: _agWcApi } = require('electron')",
    '  const _agFs = require("fs"), _agPath = require("path")',
    '  const _agPosFile = () => _agPath.join(_agApp.getPath("userData"), "agarmor-badge-position.json")',
    '  const _agValidPos = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1',
    '  const _agReadPos = () => { try { const p = JSON.parse(_agFs.readFileSync(_agPosFile(), "utf8")); return _agValidPos(p) ? { x: p.x, y: p.y } : null } catch (e) { return null } }',
    '  const _agSavePos = (p) => { try { if (p.reset) _agFs.rmSync(_agPosFile(), { force: true }); else if (_agValidPos(p)) _agFs.writeFileSync(_agPosFile(), JSON.stringify({ x: p.x, y: p.y }), { mode: 0o600 }) } catch (e) {} }',
    '  const _agPosWatch = new WeakSet()',
    '  const _agWatch = (_wc) => {',
    '    if (_agPosWatch.has(_wc)) return',
    '    _agPosWatch.add(_wc)',
    '    let lastId = null',
    '    const timer = setInterval(() => {',
    '      if (_wc.isDestroyed && _wc.isDestroyed()) { clearInterval(timer); return }',
    '      if (!/^https?:\\/\\/127\\.0\\.0\\.1/.test((_wc.getURL && _wc.getURL()) || "")) return',
    '      _wc.executeJavaScript("window.__agarmorBadgeMoved || null").then((p) => {',
    '        if (!p || !p.id || p.id === lastId) return',
    '        lastId = p.id',
    '        _agSavePos(p)',
    '      }).catch(() => {})',
    '    }, 500)',
    '    timer.unref && timer.unref()',
    '  }',
    '  const _agDbg = (m) => { try { require("fs").appendFileSync(process.env.AGARMOR_BADGE_DEBUG || require("path").join(require("os").tmpdir(), "agarmor-badge.log"), Date.now() + " " + m + "\\n") } catch (e) {} }',
    '  const _agPut = (_wc) => {',
    '    _agDbg("put called")',
    '    if (!_wc || (_wc.isDestroyed && _wc.isDestroyed())) { _agDbg("skip destroyed"); return }',
    '    const u = (_wc.getURL && _wc.getURL()) || ""',
    '    _agDbg("url=" + u.slice(0, 60))',
    '    if (!' + re + '.test(u)) { _agDbg("skip url"); return }',
    '    _agDbg("injecting")',
    '    const run = () => { try { _wc.executeJavaScript("window.__agarmorBadgeSavedPosition = " + JSON.stringify(_agReadPos()) + ";" + ' + js + ').then(() => _agDbg("resolved")).catch((e) => _agDbg("rejected " + (e && e.message))) } catch (e) { _agDbg("throw " + e.message) } }',
    '    run()',
    '    _agWatch(_wc)',
    '    let n = 0',
    '    const t = setInterval(() => { n++; run(); if (n >= 5) clearInterval(t) }, 1500)',
    '    t.unref && t.unref()',
    '  }',
    '  _agApp.on("web-contents-created", (_e, _wc) => {',
    '    _agDbg("hook fired")',
    '    for (const ev of ["dom-ready", "did-finish-load", "did-navigate", "did-frame-finish-load"]) {',
    '      _wc.on(ev, () => _agPut(_wc))',
    '    }',
    '  })',
    '  _agApp.whenReady().then(() => {',
    '    for (const wc of _agWcApi.getAllWebContents()) _agPut(wc)',
    '  }).catch(() => {})',
    "} catch (e) { console.error('[agarmor-badge]', e && e.message) }",
    '',
  ].join('\n')
}

/** 检查已注入的角标块是否与目标 watermark 开关一致 */
export function badgeMatchesWatermark(text, watermark = false) {
  if (!text || !text.includes(MARK)) return false
  const i = text.lastIndexOf(MARK)
  const tail = text.slice(i)
  const want = watermark === true ? 'const WM = true' : 'const WM = false'
  return tail.includes(want)
}

/** 幂等注入：已是当前版且水印开关一致就 noop；旧版或开关变化时先切尾巴再追加新版 */
export function injectBadge(asar, mainPath = TARGET_ENTRY, opts = {}) {
  const src = readEntry(asar, mainPath)
  if (!src) return { ok: false, why: 'main-missing' }
  const text = src.toString('utf8')
  const wantWm = opts?.watermark === true
  if (text.includes(MARK) && badgeMatchesWatermark(text, wantWm)) return { ok: true, changed: false, path: mainPath }

  let base = text
  for (const old of OLD_MARKS) {
    const i = base.lastIndexOf(old)
    if (i >= 0) { base = base.slice(0, i).replace(/\s+$/, '') + '\n'; break }
  }
  return { ok: true, changed: true, path: mainPath, upgraded: base !== text, override: Buffer.from(base + badgeBlock(opts), 'utf8') }
}
