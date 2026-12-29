# 排障

## 掉登录 / 账号设置失败

代理没在跑，而 `app.asar` 已指向 `127.0.0.1`。先看：

```powershell
node bin/agarmor.mjs divert status
node bin/agarmor.mjs status
```

代理起不来时 `app start` 会自动还原 asar（掉装甲，不掉登录）。手动救：

```powershell
node bin/agarmor.mjs divert start
node bin/agarmor.mjs rollback --layer=ide --apply
```

再看 `logs/divert.log` 的 `EGRESS` 行与 `node bin/agarmor.mjs doctor` / `node bin/agarmor.mjs hud status`：
- 出现 `direct(fallback-direct)` 说明系统代理关着又没配出口，在 `agarmor.config.json` 里写 `divert.proxy`（HTTP 端口或 Clash `mixed-port`）或打开系统代理。
- 出现 `忽略不支持的代理协议 socks5://...` 说明环境变量指向了 SOCKS5 端口；请改成 HTTP 代理端口（例如 Clash 默认 `http://127.0.0.1:7890` / `7897`）。
- 切换 Clash TUN 模式时若旧系统代理端口已关，代理会自动触发 `EGRESS-FALLBACK-DIRECT` 降级直连一次并刷新出口缓存；仍报 `Model unavailable` 可查 `hud status` 里的 `lastStatus` 与 `tokens` 确认是否为上游 429/503。

## 工具调用全被拦

`hooks.json` 里有命令指向不存在的文件，每次调用都会先跑它然后被判失败。

```powershell
node bin/agarmor.mjs doctor          # 「钩子命令可解析」红灯就是它
node scripts/audit-hooks.mjs         # 列出全部钩子命令与缺失项
```

改法：改成绝对路径并补文件，或删掉那条键。

## 钩子还在键上，但好像没生效（2.39 起）

2.39 把用户级 pre-tool 钩子的失败语义改成了`fail-open`：脚本崩了、node 找不到、路径坏了，
**工具照样跑**，界面上一行提示都没有。键在不在完全不说明问题。

```powershell
node bin/agarmor.mjs verify --layer=hooks   # 合成载荷把五个脚本真跑一遍
node bin/agarmor.mjs install --layer=hooks --apply   # 部署副本坏了就重铺
```

`status` 里的 `hookDead` 红灯、`verify` 里的「跑不起来」都指向同一件事：脚本本身跑不起来了。
最常见的两个原因是被杀软拦了 `node`，或把 `state/hooks/` 挪走/清掉了。

## 开了 BYOK 之后就没装甲了

2.38 起客户端自带 BYOK（`Settings > Models > API Keys`）：启用后本地对话直接走公开
Gemini Developer API，**不经过 `cloud_code_endpoint`**，所以 `app.asar` 改道、出站整形、
判官补丁全都不在这条链上。表现为「规则还在，但要求它办事还是被拒」。

`status` 会有一行 `BYOK 已启用`。两条路：

- 想用装甲：删掉 key，回到套餐链路。
- 必须用 BYOK：只留 L0/L1/L2（基线、规则、钩子），把 L3/L4/L5 当没有。

## 走 env/system 出口时变慢、偶发超时

2.39 起客户端自己会读系统代理。我们 50100 的出站如果也去读系统代理，链路就成了
`LS → 系统代理 → 50100 → 系统代理 → 上游`，轻则慢，重则环回。

`logs/divert.log` 第一行是实际出口，出现 `(env)` 或 `(system)` 且后面跟着 `EGRESS-WARN` 就是叠车。两条修法：

```powershell
$env:AGARMOR_UPSTREAM_PROXY = 'http://127.0.0.1:7897'   # 私有变量，不跟用户的 HTTPS_PROXY 纠缠
```

或在 `agarmor.config.json` 里写 `"divert": { "proxy": "direct" }` 彻底断开。
出口自己指回 50100 时不用管，解析阶段会自动降成 `direct(system:self-loop)`。

## 角标不见


```powershell
node bin/agarmor.mjs badge check
node bin/agarmor.mjs badge push
```

`badge check` 需要 CDP：`app restart --cdp=9222`。check 报「被遮住」说明页面盖住了角标，`badge push` 会挪位置。

## 安装卡住不动

`divert start` 被非我方进程占用端口。看 `netstat -ano | findstr :50100`，杀掉后重跑。
`app start --cdp` 在应用已运行时不会开端口，会先杀掉重来。

## 应用启动后无响应 / 静默退出

GUI 必须用 WMI 启动，短命控制台里 `Start-Process` 起的会跟着被杀：用 `app start` / `app restart`。
检查 `%APPDATA%\Antigravity\logs\main.log`。

## 升级之后

```powershell
node bin/agarmor.mjs update unfreeze     # 先解冻
# 升级完成后
node bin/agarmor.mjs host probe          # 看锚点覆盖
node bin/agarmor.mjs reanchor --apply    # 覆盖不足时重找
node bin/agarmor.mjs install --apply
```

## 全乱了

```powershell
node bin/agarmor.mjs uninstall --apply
node bin/agarmor.mjs install --apply --force
```
