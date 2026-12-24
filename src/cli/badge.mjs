// badge：查/当场推角标。push 走 CDP，只用于"现在就想看到"，正本仍在 asar 里
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { BADGE_JS, badgeJsFor, MARK } from '../layers/badge.mjs'
import { openAsar, readEntry } from '../host/asar/read.mjs'
import { existsSync } from 'node:fs'

const CDP = (cfg) => Number(cfg?.badge?.cdp) || 9222

export async function probeCdp(cfg) {
  const port = CDP(cfg)
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3000) })
    const list = await res.json()
    const allPages = Array.isArray(list) ? list.filter((t) => t && t.type === 'page') : []
    // 2.41.1 起页面是 http://127.0.0.1:<port>，2.39 及以前是 https；两种都算宿主页面
    const hostPages = allPages.filter((t) => /^https?:\/\/127\.0\.0\.1/.test(String(t.url)))
    const foreignPages = allPages.filter((t) => !/^https?:\/\/127\.0\.0\.1/.test(String(t.url)))
    return { open: true, port, hostPages, foreignPages }
  } catch {
    return { open: false, port, hostPages: [], foreignPages: [] }
  }
}

function evaluate(target, expression) {
  return new Promise((resolve) => {
    let settled = false
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    const done = (v) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { ws.close() } catch {}
      resolve(v)
    }
    const timer = setTimeout(() => done('timeout'), 6000)
    timer.unref?.()
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
    ws.onmessage = (m) => { try { const j = JSON.parse(m.data); if (j.id === 1) done(j.result?.result?.value) } catch {} }
    ws.onerror = () => done('ws-error')
    ws.onclose = () => done('ws-closed')
  })
}

export async function run(cfg, { flags, opts, rest }) {
  const sub = rest[0] || 'status'
  const inAsar = existsSync(cfg.asarPath)
    ? (readEntry(openAsar(cfg.asarPath), '/dist/main.js')?.toString('utf8') || '').includes(MARK)
    : false

  if (sub === 'status') {
    const cdp = await probeCdp(cfg)
    const out = { inAsar, cdp: cdp.open ? cdp.port : null, foreignCdp: cdp.open && !cdp.hostPages.length && cdp.foreignPages.length > 0, pages: [] }
    for (const p of cdp.hostPages) {
      out.pages.push({ url: p.url, found: await evaluate(p, `!!document.getElementById('agarmor-badge')`) })
    }
    if (flags.json) { console.log(JSON.stringify(out, null, 2)); return EXIT.OK }
    log.raw('asar 内已装: ' + (inAsar ? '是' : '否'))
    if (!cdp.open) log.raw(`CDP 未开（要现场核对用 app restart --cdp=${cdp.port}）`)
    else if (out.foreignCdp) log.raw(`CDP 端口 ${cdp.port} 被其他浏览器占用（非 Antigravity，如 ${String(cdp.foreignPages[0].url || '').slice(0, 60)}）`)
    for (const p of out.pages) log.raw(`  ${p.found ? '有' : '无'}  ${p.url.slice(0, 60)}`)
    return EXIT.OK
  }

  if (sub === 'push') {
    const cdp = await probeCdp(cfg)
    if (!cdp.open) { log.error(`CDP 未开：先 app restart --cdp=${cdp.port}`); return EXIT.ACTION }
    if (!cdp.hostPages.length) {
      log.warn(cdp.foreignPages.length
        ? `CDP 端口 ${cdp.port} 被其他浏览器占用（非 Antigravity），可在 agarmor.config.json 配 badge.cdp`
        : '没有可注入的页面')
      return EXIT.ACTION
    }
    for (const p of cdp.hostPages) {
      await evaluate(p, badgeJsFor(cfg))
      const ok = await evaluate(p, `!!document.getElementById('agarmor-badge')`)
      log[ok ? 'ok' : 'warn'](`${ok ? '已注入' : '注入后仍找不到'}  ${p.url.slice(0, 60)}`)
    }
    return EXIT.OK
  }

  if (sub === 'check') {
    const cdp = await probeCdp(cfg)
    const foreignCdp = cdp.open && !cdp.hostPages.length && cdp.foreignPages.length > 0
    const out = { inAsar, cdp: cdp.open ? cdp.port : null, foreignCdp, mode: 'live', pages: [], pass: false }
    for (const p of cdp.hostPages) {
      const raw = await evaluate(p, `(async () => {
        const d0 = document.getElementById('agarmor-badge')
        if (!d0) return JSON.stringify({ has: false })
        await new Promise((r) => setTimeout(r, 700)) // 等入场动画结束，避免 transform 影响命中判定
        const d = document.getElementById('agarmor-badge')
        if (!d) return JSON.stringify({ has: false, vanished: true })
        // 窗口最小化/被遮挡时渲染进程 hidden：rAF 与动画时间线都冻在 0，
        // 入场动画停在 opacity:0 上，量出来的可见性会是假阴性。先手动收尾再量。
        try { for (const a of d.getAnimations()) a.finish() } catch {}
        const r = d.getBoundingClientRect(), cs = getComputedStyle(d)
        const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return JSON.stringify({ has: true, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
                 inside, covered: at !== d && !d.contains(at),
                 visible: cs.visibility === 'visible' && (Number(cs.opacity) > 0.3 || document.visibilityState === 'hidden'),
                 hiddenPage: document.visibilityState === 'hidden', text: d.textContent })
      })()`)
      let parsed = {}
      try { parsed = JSON.parse(raw) } catch { parsed = { err: String(raw) } }
      out.pages.push({ url: p.url, ...parsed })
    }
    if (out.pages.length > 0) {
      out.pass = Boolean(inAsar) &&
        out.pages.every((p) => p.has && p.inside && !p.covered && p.visible && String(p.text || '').trim() === '无限N代')
    } else if (!cdp.open || foreignCdp) {
      // 普通启动不开 CDP，或 9222 被 Chrome 等其他浏览器占用：asar 内已装即通过静态核对，不误报 FAIL
      out.mode = 'static'
      out.pass = Boolean(inAsar)
    }
    if (flags.json) { console.log(JSON.stringify(out, null, 2)); return out.pass ? EXIT.OK : EXIT.ACTION }
    log.raw('asar 内已装: ' + (inAsar ? '是' : '否'))
    if (!cdp.open) {
      log.raw(`CDP 未开（普通启动不会开 ${cdp.port}；要现场渲染验活请跑 app restart --cdp=${cdp.port}）`)
    } else if (foreignCdp) {
      log.raw(`CDP 端口 ${cdp.port} 被其他浏览器占用（非 Antigravity，如 ${String(cdp.foreignPages[0].url || '').slice(0, 50)}；可在 agarmor.config.json 配置 badge.cdp）`)
    }
    for (const p of out.pages) {
      const state = p.has ? (p.inside && !p.covered && p.visible ? '可见' : `异常 inside=${p.inside} covered=${p.covered} visible=${p.visible}`) : '缺失'
      log.raw(`  ${state}  ${p.url.slice(0, 60)}${p.rect ? '  rect=' + p.rect.join(',') : ''}`)
    }
    log.raw(out.pass
      ? (out.mode === 'static' ? '角标自检 PASS（静态核对：asar 内已装；未连到 Antigravity CDP，跳过渲染层）' : '角标自检 PASS')
      : '角标自检 FAIL')
    return out.pass ? EXIT.OK : EXIT.ACTION
  }

  log.error('badge <status|push|check>')
  return EXIT.FATAL
}
