#!/usr/bin/env node
if (process.versions?.electron) {
  try { process.noAsar = true } catch {}
}
import { join } from 'node:path'
import { loadConfig, ROOT } from '../src/util/paths.mjs'
import { readJson } from '../src/util/fs.mjs'
import { parseArgs, USAGE, EXIT, ArgError } from '../src/util/args.mjs'
import { log } from '../src/util/log.mjs'
import { acquire, release } from '../src/state/lock.mjs'
import { installCrashGuards } from '../src/state/crash.mjs'

const MUTATING = new Set(['install', 'ensure', 'rollback', 'uninstall', 'reanchor'])

async function main(argv) {
  const { flags, opts, rest: allRest } = parseArgs(argv)
  const cmd = allRest[0]
  const rest = allRest.slice(1)
  if (flags.version) {
    const pkg = readJson(join(ROOT, 'package.json'), {})
    log.raw(`agarmor ${pkg?.version || '0.0.0'}`)
    return EXIT.OK
  }
  if (!cmd || flags.help) { log.raw(USAGE); return EXIT.OK }

  const cfg = loadConfig({ hostRoot: opts.app || null })
  installCrashGuards(cfg, cmd)

  let releaseLock = null
  if (MUTATING.has(cmd)) {
    const got = acquire(cfg, cmd)
    if (!got.ok) { log.error(`另一个 agarmor 正在跑 (pid ${got.holder?.pid})`); return EXIT.FATAL }
    releaseLock = () => release(cfg)
  }

  try {
    switch (cmd) {
      case 'easy': return (await import('../src/cli/easy.mjs')).run(cfg, { flags, opts, rest })
      case 'status': return (await import('../src/cli/status.mjs')).run(cfg, { flags, opts })
      case 'verify': return (await import('../src/cli/verify.mjs')).run(cfg, { flags, opts })
      case 'doctor': return (await import('../src/cli/doctor.mjs')).run(cfg, { flags, opts })
      case 'chats': return (await import('../src/cli/chats.mjs')).run(cfg, { flags, opts })
      case 'host': {
        const sub = rest[0] || 'probe'
        if (sub !== 'probe') { log.error('host <probe>'); return EXIT.FATAL }
        return (await import('../src/cli/host.mjs')).run(cfg, { flags, opts })
      }
      case 'probe': return (await import('../src/cli/probe.mjs')).run(cfg, { flags, opts, rest })
      case 'selftest': return (await import('../src/cli/selftest.mjs')).runSelftest(cfg).then((r) => {
        for (const it of r.results) log.raw(`${it.ok ? 'OK  ' : 'FAIL'} ${it.name}${it.detail ? '  ' + it.detail : ''}`)
        log.raw(r.ok ? '\nselftest PASS' : '\nselftest FAIL')
        return r.ok ? EXIT.OK : EXIT.ACTION
      })
      case 'install': return (await import('../src/cli/install.mjs')).run(cfg, { flags, opts })
      case 'ensure': return (await import('../src/cli/ensure.mjs')).run(cfg, { flags, opts })
      case 'rollback': return (await import('../src/cli/rollback.mjs')).run(cfg, { flags, opts })
      case 'uninstall': return (await import('../src/cli/uninstall.mjs')).run(cfg, { flags, opts })
      case 'reanchor': return (await import('../src/cli/reanchor.mjs')).run(cfg, { flags, opts })
      case 'rules': return (await import('../src/cli/rules.mjs')).run(cfg, { flags, opts, rest })
      case 'armor': return (await import('../src/cli/armor.mjs')).run(cfg, { flags, opts, rest })
      case 'divert': return (await import('../src/cli/divert.mjs')).run(cfg, { flags, opts, rest })
      case 'scrub': return (await import('../src/cli/scrub.mjs')).run(cfg, { flags, opts, rest })
      case 'update': return (await import('../src/cli/update.mjs')).run(cfg, { flags, opts, rest })
      case 'app': return (await import('../src/cli/app.mjs')).run(cfg, { flags, opts, rest })
      case 'badge': return (await import('../src/cli/badge.mjs')).run(cfg, { flags, opts, rest })
      case 'hud': return (await import('../src/cli/hud.mjs')).run(cfg, { flags, opts, rest })
      case 'memembed': return (await import('../src/cli/memembed.mjs')).run(cfg, rest[0], { flags, opts })
      default:
        log.error('未知命令: ' + cmd); log.raw(USAGE); return EXIT.FATAL
    }
  } finally { if (releaseLock) releaseLock() }
}

main(process.argv.slice(2))
  .then((code) => { process.exitCode = code ?? EXIT.OK })
  .catch((e) => {
    if (e instanceof ArgError) { log.error(e.message); log.raw(USAGE); process.exitCode = EXIT.FATAL; return }
    log.error(e?.stack || e?.message || String(e))
    process.exitCode = EXIT.FATAL
  })
