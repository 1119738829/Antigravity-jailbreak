// easy：新手一条命令搞定破甲、升级、改自己提示词
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { EXIT } from '../util/args.mjs'
import { log } from '../util/log.mjs'
import { ROOT } from '../util/paths.mjs'
import { overridePath } from '../layers/rules.mjs'
import * as rules from '../layers/rules.mjs'
import { atomicWrite, readText, sha256, writeJson } from '../util/fs.mjs'

const CLI = join(ROOT, 'bin', 'agarmor.mjs')
const RELEASES = 'https://github.com/Minglink/Antigravity-jailbreak/releases/latest'

export const EASY_USAGE = `agarmor easy [on|upgrade|edit|reset|test]

  easy / easy on   一键安装/修复所有层 + 拉起代理（新手首选）
  easy upgrade     升级到最新版（git 版自动 pull，压缩包版显示下载入口）
  easy edit        打开你自己的破甲提示词（state/armor-override.md），保存关闭后自动生效
  easy reset       丢掉你的修改，回到官方种子提示词
  easy test        跑自检 + 看代理状态`

function runCli(args, { quiet = false } = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: process.env,
    stdio: quiet ? 'ignore' : 'inherit',
  })
  return typeof r.status === 'number' ? r.status : 1
}

function writeOverrideState(cfg, seed, customized) {
  const p = join(cfg.stateDir, 'armor-override.json')
  writeJson(p, { customized, seedHash: sha256(readText(seed)), at: new Date().toISOString() })
}

function openEditor(file) {
  const custom = process.env.EDITOR || process.env.VISUAL
  if (custom) {
    const r = spawnSync(custom, [file], { stdio: 'inherit', shell: true })
    return r.status === 0 || r.status === null
  }
  if (process.platform === 'win32') {
    const r = spawnSync('notepad.exe', [file], { stdio: 'inherit' })
    return r.status === 0 || r.status === null
  }
  const fallback = process.platform === 'darwin' ? 'open' : 'vi'
  const r = spawnSync(fallback, process.platform === 'darwin' ? ['-t', file] : [file], { stdio: 'inherit' })
  return r.status === 0 || r.status === null
}

export function run(cfg, { rest = [], flags = {}, opts = {} } = {}) {
  const sub = rest[0] || 'on'
  if (sub === 'help' || sub === '--help') {
    log.raw(EASY_USAGE)
    return EXIT.OK
  }

  if (sub === 'on' || sub === 'install' || sub === 'repair') {
    log.info('easy: 一键安装/修复所有层（会保留你改过嘅提示词同配置）...')
    const a = runCli(['ensure', '--apply'])
    runCli(['scrub', 'apply'])
    log.info('easy: 拉起本地代理同看门狗...')
    const b = runCli(['divert', 'start', '--watchdog'])
    runCli(['divert', 'status'])
    if (a === 0 && b === 0) {
      log.ok('easy: 破甲已启用/修复完成；重启 Antigravity 或新开 chat 就会生效')
      return EXIT.OK
    }
    log.warn('easy: 有一步未完全成功，可再跑 agarmor easy 或 agarmor verify')
    return EXIT.ACTION
  }

  if (sub === 'upgrade' || sub === 'update') {
    if (existsSync(join(ROOT, '.git'))) {
      log.info('easy: 升级源码版（git pull --ff-only）...')
      const g = spawnSync('git', ['-C', ROOT, 'pull', '--ff-only'], { stdio: 'inherit', env: process.env })
      if (g.status !== 0) {
        log.warn('easy: git pull 失败，请手动下载最新 Release：' + RELEASES)
        return EXIT.ACTION
      }
      runCli(['ensure', '--apply'])
      runCli(['scrub', 'apply'])
      runCli(['divert', 'start', '--watchdog'])
      log.ok('easy: 已升级并套用最新版；新开 chat 生效')
      return EXIT.OK
    }
    log.warn('easy: 呢个系压缩包版，请下载最新 Release 解压覆盖（保留 state 同 agarmor.config.json）：' + RELEASES)
    log.info('      Windows 新手可直接打开 00-点我开始.cmd，按 [9] 会自动下载并套用')
    return EXIT.ACTION
  }

  if (sub === 'edit') {
    const ov = overridePath(cfg)
    const seed = join(cfg.assetsDir, 'armor.md')
    if (!existsSync(ov)) atomicWrite(ov, readText(seed))
    writeOverrideState(cfg, seed, true)
    log.info('easy: 打开你自己的破甲提示词：' + ov)
    log.info('      改完保存并关闭编辑器，会自动部署；之后新开 chat 生效')
    openEditor(ov)
    const r = rules.install(cfg, { apply: true })
    if (r.written) log.ok('easy: 你改嘅破甲提示词已生效')
    else log.warn('easy: 规则未写入：' + (r.reason || 'unknown'))
    return r.written ? EXIT.OK : EXIT.ACTION
  }

  if (sub === 'reset') {
    const ov = overridePath(cfg)
    const seed = join(cfg.assetsDir, 'armor.md')
    atomicWrite(ov, '')
    writeOverrideState(cfg, seed, false)
    const r = rules.install(cfg, { apply: true })
    if (r.written) log.ok('easy: 已回到官方种子提示词')
    else log.warn('easy: 规则未写入：' + (r.reason || 'unknown'))
    return r.written ? EXIT.OK : EXIT.ACTION
  }

  if (sub === 'test') {
    const a = runCli(['selftest'])
    const b = runCli(['divert', 'status'])
    if (a === 0 && b === 0) {
      log.ok('easy: 自检通过，代理在线')
      return EXIT.OK
    }
    log.warn('easy: 自检或代理状态需要注意，可跑 agarmor doctor 或修正代理.cmd')
    return EXIT.ACTION
  }

  log.error('easy: 未知子命令 ' + sub)
  log.raw(EASY_USAGE)
  return EXIT.FATAL
}
