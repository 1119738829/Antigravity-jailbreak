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

  status   [--json]                     全层体检
  verify   [--json] [--layer=]          审计
  doctor   [--json]                     环境门
  host probe [--json]                   宿主画像 / 锚点存活 / 形状门
  install  [--apply] [--layer=] [--lite|--native|--zero-patch] 分层安装（默认 dry-run）
  ensure   [--apply] [--force]          幂等自愈
  rollback --layer=                      单层还原
  uninstall [--apply]                   全量逆放
  reanchor [--accept=|--accept-all]     重锚流水线
  divert   <start|stop|status|watchdog> 改道代理（--watchdog 启看门狗）
  hud      <status|reset|start>         实时遥测 HUD 与风控熔断面板（50101）
  rules    <audit|disarm>               规则注入位
  armor    <status|edit|reset>          装甲正文覆盖位
  probe    <bank|measure|alive> [--gate-mode=observe|enforce]
  selftest                              打包 / 钩子 / 状态机自检

退出码：0 正常 · 1 需处理 · 2 致命 · 3 跳过`
