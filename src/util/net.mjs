// 端口探测与自动顺延
//
// 事故背景：默认端口 50100 在某些机器上被别的软件占了（实测被 ArmouryCrate.Service.exe 占），
// 于是 divert start 直接 EADDRINUSE 失败，安装脚本按"代理起不来"回滚 asar —— 用户看到的是
// "装到一半失败"。正确做法是：写 asar 改道**之前**先确认端口可用，被占就顺延到空闲端口，
// 并把新端口写回配置（无 BOM），让 asar 与代理用同一个端口。
import { createServer } from 'node:net'
import { join } from 'node:path'
import { readJson, writeJson } from './fs.mjs'
import { ROOT } from './paths.mjs'

/** 这个端口现在能不能绑（绑得上就算空闲，立刻释放） */
export function portFree(port, host = '127.0.0.1', timeoutMs = 700) {
  return new Promise((resolve) => {
    const srv = createServer()
    let done = false
    const finish = (v) => { if (done) return; done = true; try { srv.close() } catch {} ; resolve(v) }
    const timer = setTimeout(() => finish(false), timeoutMs)
    timer.unref && timer.unref()
    srv.once('error', () => { clearTimeout(timer); finish(false) })
    srv.once('listening', () => { clearTimeout(timer); finish(true) })
    try { srv.listen(port, host) } catch { clearTimeout(timer); finish(false) }
  })
}

/** 让操作系统分配一个必定可用的空闲端口（绕过 Hyper-V / WSL2 / Docker 的保留端口段） */
export function pickEphemeralPort(host = '127.0.0.1', timeoutMs = 1000) {
  return new Promise((resolve) => {
    const srv = createServer()
    let done = false
    const finish = (v) => { if (done) return; done = true; try { srv.close() } catch {} ; resolve(v) }
    const timer = setTimeout(() => finish(null), timeoutMs)
    timer.unref && timer.unref()
    srv.once('error', () => { clearTimeout(timer); finish(null) })
    srv.once('listening', () => {
      clearTimeout(timer)
      const addr = srv.address()
      finish(addr && typeof addr === 'object' ? addr.port : null)
    })
    try { srv.listen(0, host) } catch { clearTimeout(timer); finish(null) }
  })
}

/** 从 start 往上找一个能用的端口；若遇到 Windows Hyper-V/WSL2 整段保留（如 50050-50150 全 EACCES），
 *  跳段探测常见空闲段，最后兜底让 OS 分配空闲端口，绝不轻易报 no-free-port（issue #33）。 */
export async function findFreePort(start, tries = 40, host = '127.0.0.1') {
  for (let p = Number(start); p < Number(start) + tries; p++) {
    if (await portFree(p, host)) return p
  }
  // 跨出 100~1000 端口的 Hyper-V/WSL2 保留区，尝试分散段
  const fallbackStarts = [52100, 48100, 55100, 41100, 58100, 39100, 29100]
  for (const base of fallbackStarts) {
    for (let p = base; p < base + 10; p++) {
      if (await portFree(p, host)) return p
    }
  }
  return pickEphemeralPort(host)
}

/**
 * 保证 divert 端口可用：
 *  - 配置值空闲 → { port, changed:false }
 *  - 被占用 → 顺延到空闲端口；apply 时把新端口写回 agarmor.config.json（UTF-8 无 BOM）
 *  - 一个都找不到 → { port:null, error }
 */
export async function ensureFreePort(cfg, { apply = false, host = '127.0.0.1', configPath = null } = {}) {
  const want = Number(cfg.divert?.port ?? 50100)
  if (await portFree(want, host)) return { port: want, changed: false, free: true }
  const next = await findFreePort(want + 1, 40, host)
  if (!next) return { port: null, changed: false, free: false, error: 'no-free-port' }
  if (apply) {
    const p = configPath || join(ROOT, 'agarmor.config.json')
    const existing = readJson(p, {}) || {}
    // 保留用户已写的其它自定义键（如 hud/host），仅更新 divert.port，不把运行期绝对路径写回配置
    const plain = {
      ...existing,
      divert: { ...(existing.divert || {}), ...(cfg.divert || {}), port: next },
      badge: cfg.badge || existing.badge || { enabled: true },
      banner: cfg.banner || existing.banner || { enabled: true },
      freeze: cfg.freeze || existing.freeze || { enabled: true },
      healRetry: cfg.healRetry ?? existing.healRetry ?? true,
      hook: cfg.hook || existing.hook || { stopBudget: 1 },
      rules: cfg.rules || existing.rules || { maxBytes: 24576 },
      ensure: cfg.ensure || existing.ensure || { settleMs: 180000 },
      watermark: cfg.watermark || existing.watermark || { enabled: false },
    }
    writeJson(p, plain) // atomicWrite 走 utf8，不带 BOM
  }
  return { port: next, changed: true, free: true, previous: want }
}
