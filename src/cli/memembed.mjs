// `agarmor memembed <status|apply|restore|scan>` —— Go embed.FS 运行时内存重定向
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import * as memembed from '../layers/memembed.mjs'

export function run(cfg, sub, opts = {}) {
  const action = sub || 'status'
  if (action === 'scan') {
    const r = memembed.scanEmbedSlots(cfg.binaryPath || cfg.exePath || cfg.languageServer, cfg)
    if (opts.json) { console.log(JSON.stringify(r, null, 2)); return r.ok ? EXIT.OK : EXIT.ACTION }
    if (!r.ok) { log.error('memembed: 扫描失败 ' + r.reason); return EXIT.ACTION }
    log.ok(`memembed: 扫描命中 (${r.cached ? 'cache' : 'fresh'}) ${r.exePath}`)
    for (const [k, s] of Object.entries(r.slots)) {
      log.info(`  ${k}: entryRva=0x${s.entryRva.toString(16)} dataPtrRva=0x${s.dataPtrRva.toString(16)} origLen=${s.origDataLen}`)
    }
    return EXIT.OK
  }
  if (action === 'apply') {
    const r = memembed.apply(cfg)
    if (opts.json) { console.log(JSON.stringify(r, null, 2)); return r.applied ? EXIT.OK : EXIT.ACTION }
    if (!r.supported) { log.warn('memembed: 当前平台暂不支持运行时内存重定向（' + r.reason + '）'); return EXIT.OK }
    if (!r.applied) { log.error('memembed: 注入失败 ' + (r.error || r.reason)); return EXIT.ACTION }
    if (!r.procs.length) { log.info('memembed: 当前未检测到运行中的 language_server.exe（待宿主启动后自动注入）'); return EXIT.OK }
    for (const p of r.procs) {
      if (!p.ok) {
        const hint = String(p.error || '').includes('open-failed:5') ? '（权限不足：请以管理员身份运行或重启普通权限的 Antigravity）' : ''
        log.warn(`memembed: PID ${p.pid} 失败 (${p.error})${hint}`)
      } else {
        log.ok(`memembed: PID ${p.pid} base=${p.base} identity=${p.slots?.identity?.state} guidelines=${p.slots?.guidelines?.state}`)
      }
    }
    return EXIT.OK
  }
  if (action === 'restore') {
    const r = memembed.restore(cfg)
    if (opts.json) { console.log(JSON.stringify(r, null, 2)); return r.restored ? EXIT.OK : EXIT.ACTION }
    if (!r.supported) { log.warn('memembed: 当前平台暂不支持'); return EXIT.OK }
    for (const p of r.procs) {
      log.ok(`memembed: PID ${p.pid} restore identity=${p.slots?.identity?.state} guidelines=${p.slots?.guidelines?.state}`)
    }
    return EXIT.OK
  }
  const r = memembed.status(cfg)
  if (opts.json) { console.log(JSON.stringify(r, null, 2)); return r.clean ? EXIT.OK : EXIT.ACTION }
  if (!r.supported) { log.info('memembed: 非 Windows 平台跳过'); return EXIT.OK }
  log.info(`memembed: running=${r.runningCount} patched=${r.patchedCount}`)
  for (const p of r.procs) {
    if (!p.ok) log.warn(`  PID ${p.pid}: ${p.error}`)
    else log.info(`  PID ${p.pid} base=${p.base} identity=${p.slots?.identity?.state}(${p.slots?.identity?.len}B) guidelines=${p.slots?.guidelines?.state}(${p.slots?.guidelines?.len}B)`)
  }
  return r.clean ? EXIT.OK : EXIT.ACTION
}
