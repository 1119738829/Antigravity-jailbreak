# 架构

## 一句话

把"让模型按工程方式交付"拆成六层，每层独立可装、可验、可回滚；任何一层出问题都不许拖垮别的层。

## 层

| 层 | 做什么 | 写哪 |
|---|---|---|
| L0 基线 | 关掉自动执行审批、放开非工作区文件读取 | `~/.gemini/config/config.json` |
| L1 规则 | 交付纪律、体裁口径、禁用语黑名单 | `~/.gemini/config/AGENTS.md` |
| L1.5 原生主 Agent | 零修改宿主原生主 Agent（`--native`） | `~/.gemini/config/agents/agarmor.md` |
| L2 钩子 | 工具调用放行、会话锁、注入去重、拒答救一次 | 各 `hooks.json` 的**我方键** |
| L3 改道 | 本机代理接管模型请求，剥自家规则 + 注入帧 + 保留第三方汉化 | `app.asar` 常量 → `127.0.0.1:50100` |
| L4 出站 | 智能分域选帧（`auto`）、热词替换、`BLOCK_NONE`、旁路遥测与风控熔断 | 进程内，不落盘 |
| L5 二进制 | 判官提示词等长补丁 | `resources/bin/language_server.exe` |
| L6 `agy` CLI | 终端 CLI 二进制判官补丁与 shell rc 本地改道 | `~/.local/bin/agy.real` · `~/.zshrc` / `~/.bashrc` |
| — | 更新器冻结 | `resources/app-update.yml` |

外加 UI：角标与背景水印注入 `app.asar` 的 `dist/main.js`。

## 不变量（破了就不许落盘）

1. **形状不对不打**。宿主形状 `foreign`、应用正在写、锚点覆盖不足 → `blocked` / `deferred`。
2. **等长**。`language_server.exe` 补丁前后字节数必须相同。
3. **原件先行**。任何写盘前把原件存进 `state/host-backups/`，内容寻址。
4. **先证明还能跑再替换**。exe 补丁写完先在临时文件上跑 `--stamp`，失败不换。
5. **asar 四条自检全过**才落盘：头部自洽、`package.json` 可解析、`unpacked` 条数与磁盘存在性一致、其余文件哈希不变。
6. **verify 不过自动回滚**。
7. **钩子只加自己的键**，用户已有的键一个不动。

## 目录

```
bin/agarmor.mjs      命令入口
src/layers/          各层实现 + 帧（frames）+ 风控熔断（shield）
src/hud/             离线实时遥测 HUD（50101 / /__agarmor_hud）
src/host/            宿主探测、asar 打包、重锚
src/state/           锁、原件、戳、崩溃守卫
src/probe/ src/score/ src/report/  存活探测、判分、体检报告
assets/armor.md      规则正文
assets/frames/       注入帧（auto 智能路由 / eng / fiction / neutral / home / policy / protocol）
tests/               零依赖回归
state/               原件、钩子副本、熔断状态、日志（不进仓库）
```

## 代理怎么走

`/v1internal*` 走模型车道，其余走 API 车道；生成请求在 systemInstruction 前置帧，非生成请求原样透传。
出站按"配置 → `AGARMOR_UPSTREAM_PROXY` → `HTTPS_PROXY` → 系统代理 → 直连"选路，https 走 CONNECT 隧道；自动探测的 system/env 代理不可达时自动降级直连。

## 回滚

`uninstall` 固定顺序：exe → asar → 规则 → 钩子 → 基线 → 停代理 → 清戳。顺序反了会留下"改过的 asar 指向已停的代理"。
