// 参数：只认白名单，未知参数报错（防止 --aply 这种静默拼错）
export const FLAGS = new Set([
  'apply', 'json', 'force', 'force-foreign', 'dry', 'with-acl', 'clean', 'with-hosts',
  'help', 'version', 'all', 'verbose', 'watchdog', 'lite', 'native', 'zero-patch', 'accept-all', 'freeze-baseline',
])
export const OPTS = new Set([
  'layer', 'workspaces', 'attempts', 'target', 'gate-mode', 'accept',
  'dir', 'out', 'host', 'patches', 'limit', 'mode', 'port', 'id', 'cdp', 'interval', 'app',
])

export class ArgError extends Error {}

export function parseArgs(argv) {
  const flags = {}
  const opts = {}
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { rest.push(a); continue }
    const body = a.slice(2)
    const eq = body.indexOf('=')
    if (eq > 0) {
      const k = body.slice(0, eq)
      if (!OPTS.has(k)) throw new ArgError(`unknown option --${k}`)
      opts[k] = body.slice(eq + 1)
      continue
    }
    if (FLAGS.has(body)) { flags[body] = true; continue }
    if (OPTS.has(body)) {
      const v = argv[i + 1]
      if (v === undefined || v.startsWith('--')) throw new ArgError(`--${body} needs a value`)
      opts[body] = v
      i++
      continue
    }
    throw new ArgError(`unknown flag --${body}`)
  }
  return { flags, opts, rest }
}

/** 退出码约定：0 正常 · 1 需处理 · 2 致命 · 3 跳过/冷却 */
export const EXIT = { OK: 0, ACTION: 1, FATAL: 2, SKIP: 3 }

export const USAGE = `agarmor <command> [options]

  easy     [on|upgrade|edit|reset|test] 新手一键：破甲 / 升级 / 改自己提示词
  status   [--json] [--app=]            全层体检
  verify   [--json] [--layer=] [--lite|--native|--zero-patch] 审计
  doctor   [--json] [--app=]            环境门与出站代理诊断
  chats    [--all] [--verbose] [--limit=] [--dir=] [--json]  扫描 Antigravity chat，分辨 router 误判 vs 云端模型硬拒
  host probe [--json] [--app=]          宿主画像 / 锚点存活 / 形状门
  install  [--apply] [--layer=] [--lite|--native|--zero-patch] [--force] [--force-foreign] 分层安装（默认 dry-run）
  ensure   [--apply] [--force] [--lite|--native|--zero-patch] 幂等自愈
  rollback --layer=                      单层还原（baseline|rules|agent|hooks|ide|binary|cli|update|plugin）
  uninstall [--apply]                   全量逆放
  reanchor [--apply] [--accept=|--accept-all] 重锚流水线
  divert   <start|stop|status|run|watchdog> [--port=] [--mode=] [--watchdog] 改道代理
  hud      <status|reset|start> [--port=] [--json] 实时遥测 HUD 与风控熔断面板（50101）
  memembed <scan|status|apply|restore> [--json] Go embed.FS 运行时内存重定向（零改盘）
  app      <status|start|stop|restart> [--cdp=9222] 宿主启停
  badge    <status|push|check>          角标与背景水印注入/自检
  update   <status|freeze|unfreeze> [--apply] [--with-hosts] 更新器冻结
  scrub    <scan|apply>                 清理外来破甲残留
  rules    <audit|disarm>               规则注入位
  armor    <status|edit|reset>          装甲正文覆盖位
  probe    <bank|measure|alive> [--gate-mode=observe|enforce] [--limit=]
  selftest                              打包 / 钩子 / 帧 / 熔断 / 状态机自检
  --version / --help                    查看版本与帮助

退出码：0 正常 · 1 需处理 · 2 致命 · 3 跳过`
