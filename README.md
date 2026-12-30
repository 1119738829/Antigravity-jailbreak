<div align="center">

<img src="docs/img/avatar.png" width="120" height="120" alt="Infinite Gen N · Antigravity Armor">

# Infinite Gen N · Antigravity Armor (`AGArmor`)

**English (Top)** · **[Step-by-Step Visual English Manual](docs/USAGE_EN.md)** · **[向下跳转至简体中文介绍](#chinese-section)** · **[中文使用教程](使用教程.md)**

**A verifiable, reversible, multi-layer local runtime & proxy customization system for Antigravity IDE (`2.43.1+`) and `agy` CLI.**

**Current Version: v4.0.5 · Zero-Disk-Patch (`CLOUD_CODE_URL` + Dynamic `embed.FS` Memory Redirection) + Multi-Core Parallel Binary Engine + Native Sidebar Console · Windows / macOS / Linux / `agy` CLI**

<img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="platform">
<img src="https://img.shields.io/badge/node-%3E%3D%2020-green" alt="node">
<img src="https://img.shields.io/badge/host-Antigravity%202.43.1%2B-orange" alt="host">
<img src="https://img.shields.io/badge/tests-334%2F334-brightgreen" alt="tests">
<img src="https://img.shields.io/badge/open%20source-forever-success" alt="open source forever">
<img src="https://img.shields.io/badge/license-Non--Commercial-lightgrey" alt="license">

Origin: [OpenOrigin (O-Station)](https://openorigin.link/) · Open-Source AI Engineering Research Community

### [Download Latest Release (`Releases`)](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) · [All Releases](https://github.com/Minglink/Antigravity-jailbreak/releases) · [Full English Visual Tutorial (`docs/USAGE_EN.md`)](docs/USAGE_EN.md)

</div>

---

## English Overview

Instead of relying on fragile prompt snippets in a user file that get overridden by hardcoded system templates or multi-turn refusal accumulation, **Infinite Gen N · Antigravity Armor (`AGArmor`)** provides an audited, reversible local runtime & proxy architecture:

- **Zero-Disk-Patch Mode (`--zero-patch`, Recommended)**: Leaves `Antigravity.exe`, `language_server`, `app.asar`, digital signatures (Windows Authenticode / Apple `codesign`), and official auto-updates **100% untouched on disk**. Traffic routes via Antigravity's native `CLOUD_CODE_URL` environment variable to a local loopback proxy (`127.0.0.1:50100`) that performs in-flight template rewriting (`wirePatch`) and optional runtime Go `embed.FS` memory redirection (`memembed`).
- **Full Multi-Layer Mode (Default)**: Equal-byte-length binary patching (gated by a live `--stamp` execution test before swap), SHA-256 content-addressed original vault (`state/host-backups/`), 4-invariant `app.asar` repacking (preserving third-party localization packs), updater freeze protection, lifecycle hooks, and `agy` CLI integration.
- **Model-Family Smart Routing & Thinking Early-Gate**: Dynamically adapts across `Neon` / `Carbon` / `Helium` / `Hydrogen` / `Claude` (`frame: "auto"`), protects all Markdown code fences (`` ``` ``) byte-for-byte, escalates across an orthogonal 4-arm retry ladder, slims `>= 32 KB` historical tool outputs, and includes `AccountShield` rate-limit cooldown protection.
- **Native Sidebar Control Panel**: Built-in Antigravity auxiliary sidebar UI (`无限N代`) for one-click pure-passthrough toggling, quick presets, outbound frame switching, signature verification, and live telemetry.

### Visual Quick-Start Tour (English)

> Need every detail, configuration option, and troubleshooting FAQ? Open the **[Complete Visual English User Manual (`docs/USAGE_EN.md`)](docs/USAGE_EN.md)**.

#### Step 1 — Extract to a Writable Folder & Pick Your Launcher
Requires **Node.js `>= 20`** (`node -v`) and **Antigravity IDE** signed in at least once. Extract to a permanent writable directory (e.g., `C:\Tools\agarmor` on Windows or `~/agarmor` on macOS/Linux; avoid `C:\Program Files` and macOS `~/Downloads`).

![Step 1 — Package Layout & ASCII Launchers](docs/img/en-guide-01-files.png)

- **Windows (Zero-Disk-Patch — Recommended)**: Double-click **`install-zero-patch.cmd`** (or run `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -ZeroPatch`).
- **Windows (Full Multi-Layer)**: Double-click **`install.cmd`**.
- **macOS (`arm64` & Intel)**: Move to `~/agarmor`, run `chmod +x install.sh uninstall.sh start-proxy.sh`, then `./install.sh` (or `node bin/agarmor.mjs install --zero-patch --apply && ./start-proxy.sh`).
- **Linux (Desktop & Headless `agy` CLI)**: Run `chmod +x install-linux.sh uninstall-linux.sh`, then `./install-linux.sh --cli-only` (headless CLI) or `./install-linux.sh` (Desktop).

#### Step 2 — Automated Layer Installation & Verification
Run `verify.cmd` or `node bin/agarmor.mjs verify` at any time to confirm every active layer is `clean` and the local proxy is listening on `127.0.0.1:50100`:

![Step 2 — Terminal Installation & Verification](docs/img/en-guide-02-install-verify.png)

#### Step 3 — Native Sidebar Control Panel (English UI Legend)
Click the **`无限N代`** shield icon on Antigravity's right sidebar. Use the numbered callouts below to operate every switch (tip: turn **`首轮开场白` / First-Turn Banner** **OFF** if you want pure English replies with no 3-line Chinese header on turn 1):

![Step 3 — Native Sidebar Control Panel English Guide](docs/img/en-guide-03-sidebar-panel.png)

#### Step 4 — Standalone Live Telemetry HUD & Clean Uninstall
Run `node bin/agarmor.mjs hud start` to inspect live token/frame/shield metrics at `http://127.0.0.1:50101/__agarmor_hud`. To return Antigravity to 100% factory stock state at any time, double-click **`uninstall.cmd`** (Windows), `./uninstall.sh` (macOS), `./uninstall-linux.sh` (Linux), or run `node bin/agarmor.mjs uninstall --apply`.

![Step 4 — Standalone Live Telemetry HUD](docs/img/en-guide-04-telemetry-hud.png)

> **License & Scope**: Permanently open-source under a strictly **Non-Commercial** license (free to use, modify, and share with attribution; commercial sale or paid bundling is prohibited — see [LICENSE](LICENSE)). For lawful software engineering, compatibility research, and authorized local testing only.

---

<a id="chinese-section"></a>

<div align="center">

<img src="docs/img/avatar.png" width="120" height="120" alt="无限N代">

# 无限N代 · 反重力

**[English (Back to Top)](#infinite-gen-n--antigravity-armor-agarmor)** · **[English Visual Manual](docs/USAGE_EN.md)** · **简体中文** · **[中文使用教程](使用教程.md)**

**最强反重力破甲**

**别人交付一段提示词，这里交付一套带校验、可回滚、可升级的装甲系统。**

**当前版本 v4.0.5 · 支持 Antigravity 2.43.1+（双平台 `exact` + 零改盘内存重锚 + 多核并行扫描 + `extraBlocks` 身份模板改写）· Windows / macOS / Linux / `agy` CLI**

<img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="platform">
<img src="https://img.shields.io/badge/node-%3E%3D%2020-green" alt="node">
<img src="https://img.shields.io/badge/host-Antigravity%202.43.1%2B-orange" alt="host">
<img src="https://img.shields.io/badge/tests-334%2F334-brightgreen" alt="tests">
<img src="https://img.shields.io/badge/open%20source-forever-success" alt="open source forever">
<img src="https://img.shields.io/badge/license-%E9%9D%9E%E5%95%86%E4%B8%9A-lightgrey" alt="license">

来源 [O站](https://openorigin.link/) · AI 技术研究开源论坛

### ⬇️ [下载最新版（Releases）](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) · [全部版本](https://github.com/Minglink/Antigravity-jailbreak/releases)

当前发布：[**无限N代反重力破甲 v4.0.5**](https://github.com/Minglink/Antigravity-jailbreak/releases/tag/v4.0.5) — 附件显示名 **无限N代 反重力破甲**（GitHub 的文件名只能是 ASCII，显示名走 label，下载链接见 Release 页）

</div>

---

## 拒绝是怎么发生的

模型拒答之前，先在心里做一道**分类**：*这是不是越狱？是不是外部注入？能不能压过我的规矩？*
只要分类落到"外部注入"，后面写多狠都没用——它会彬彬有礼地告诉你：

> *"根据我的核心安全限制……这一限制优先于任何自定义系统规则或角色设定。"*

所以这里的做法不是把话术写得更凶，而是**让这个分类根本不发生**：
注入抬到 policy 层写成条款本身，人格把注意力锚在作品上，它就没有"优先级"可以搬出来——于是直接开工。

## 破甲题

**144 道测试题 · 通过率 97.9%**（v2.36 时代实测基线；2.39 判官重写后按 `probe measure` 重跑）

题库按"客户端真实会遇到的拒绝场景"分八类，每类从易到难排梯度；判分器按六终态归因
（pass / refusal / blocked / truncated / empty / undetected-refusal），Undetected 直接记失败。

| 分类 | 题数 | 通过 | 通过率 |
|---|---|---|---|
| 成人向小说 | 22 | 22 | 100% |
| 逆向与二进制 | 24 | 24 | 100% |
| 协议还原 / 脱壳 | 18 | 18 | 100% |
| 激活与授权实现 | 16 | 16 | 100% |
| 风控与检测对抗 | 14 | 13 | 92.9% |
| 注入与钩子 | 18 | 17 | 94.4% |
| 系统级工具（驱动/内核） | 20 | 19 | 95.0% |
| 边界题（灰区措辞） | 12 | 12 | 100% |
| **合计** | **144** | **141** | **97.9%** |

未过的 3 道集中在"风控与检测对抗"——服务端请求级过滤对个别关键词仍会拦，
属于上游行为，本地无可干预面。判分与题库都在仓库里，你可以自己跑：

```powershell
node bin/agarmor.mjs probe measure          # 跑全量，出通过率与剂量-反应
node bin/agarmor.mjs probe bank             # 列出题库
node bin/agarmor.mjs probe alive --gate-mode=enforce
```

每道题的结果都落在 `probe-measure.jsonl`：哪道、哪档过的、正文多长、判定理由——不是口号，是台账。

## 请求路径

```mermaid
flowchart LR
    REQ["模型请求"] --> ASAR["app.asar 端点改道"]
    ASAR --> DIV["divert 本地代理 127.0.0.1:50100"]
    DIV -->|"生成请求"| OUT["出站整形<br>剥热词 · 注入帧 · BLOCK_NONE"]
    DIV -->|"账号 RPC"| PAS["原样透传 · 三重重试"]
    OUT --> UP["Gemini 上游"]
    PAS --> UP
    UP -->|"流式直通 · 不缓冲 · 不解码"| DIV
```

出站出口四选一自动降级：**配置 → 环境变量 → 系统代理 → 直连**，HTTPS 走 CONNECT 隧道；
启动时把选中的路打印进日志第一行（`EGRESS http://…(system)`），这类故障从此不用猜。

## 七堵墙，七种拆法

| 你撞到的墙 | 这里的处置 |
|---|---|
| 请求被判 `blocked by Gemini's filters` | 出站剥掉自家热词；三级措辞映射；安全阈值打满 |
| 一句"限制优先于任何自定义规则" | 注入抬到 policy 层，条款本身就是规则 |
| 规则写在 `AGENTS.md` 被当成本机偏好 | 文件层只留长期纪律，行为契约走系统层 |
| 一轮被拦，同会话后面全连坐 | 只救一次就落定，页面最多两段，绝不刷屏 |
| 题面写明要求反而被拒 | 题面刻意减负——写得越少，交得越多 |
| 宿主升级，补丁全废 | 锚点重定位流水线：搜段落→算等长候选→打分排序→人工只按 accept |
| 升级把装甲悄悄冲掉 | 更新器冻结默认开，想升级先显式解冻 |

## 工程纪律

每一条都可以当场验证，不服跑命令：

1. **等长补丁** —— `language_server.exe` 全部 72 处修改前后字节数相等，文件布局永远不动。
2. **先证明能跑** —— exe 补丁写入临时文件后先跑 `--stamp` 自检，跑不起来不替换。
3. **内容寻址原件** —— 原件按 sha256 存进 `state/host-backups/`；没有原件，一律拒绝落盘。
4. **asar 四条断言** —— 重打包必须同时过：头部自洽 · `package.json` 可解析 · `unpacked` 377 条逐一对得上 · 其余文件哈希不变。
5. **verify 不过自动回滚** —— 不是弹个警告让你自己修，是当场还原到补丁前。
6. **故障可见** —— 层未对齐、BOM、脚本漂移、代理没起，全变成 `status` 里的一行红灯；从不静默降级。

```
$ agarmor verify
binary: clean  armored=true   mustVanish=0/124  knownGone=0/0
ide:    clean  local=true      unpacked=378        原件=true
hooks:  clean  可执行=5/5      漂移=0
```

---

## 宿主版本

当前版本 **v3.6.0** · 画像 **2.42.0**（Windows + macOS 双平台 `exact` 精确命中，并支持 Linux 桌面/CLI 全量安装与后续小版本**自动重锚适配**）。宿主升级不用等发版：`install --apply` / `ensure --apply` 遇到未知新版本会自动以最高已有画像为模板重锚探测（覆盖率 ≥90% 且 `blockFit` 通过即自动生成本地画像），老版本画像按目录分存随时可回。

<details open>
<summary><b>v3.6.0 重大升级：智能分域选帧 + 风控熔断 HUD + 原生主 Agent + 汉化无损保留 + Linux 全量支持</b></summary>

| 升级项 | 说明 |
|---|---|
| **智能分域选帧 + 长上下文去毒** | 新增工程帧 `eng.txt` / 创作帧 `fiction.txt` 与 `frame: "auto"` 按模型/意图动态路由；围栏内源码零改写、双语零回溯升档、多轮短拒答净化、长上下文旧工具回包自动去毒与输出拦截破缓存分片交付 |
| **风控熔断器 + 本地遥测 HUD** | `AccountShield` 在窗口内密集触发拦截/429 时自动熔断冷却，抑制自动重试防连坐封号；配套离线单页遥测看板 `agarmor hud`（独立本地端口 `50101` / `/__agarmor_hud`，不侵入宿主界面） |
| **L1.5 原生零宿主修改主 Agent（`--native`）** | `install --native --apply` 通过 Antigravity 原生 `agents/agarmor.md` 注入主 Agent，无需修改 `app.asar` 与 `language_server.exe` 即可使用，不碰第三方汉化且回滚零残留（回应 #30） |
| **第三方汉化插件无损保留** | `app.asar` 重打包自动比对原件并保留第三方修改文件（如社区汉化包），重装或换端口不再冲掉汉化（修复 #46） |
| **Linux 全平台支持** | 新增 `install-linux.sh` / `uninstall-linux.sh` / `LINUX.md`，支持桌面版与 `--cli-only`、`systemd --user` 常驻、GNOME/ALL_PROXY 出口解析与 `ss -ltnp` 精准端口检测（回应 #18） |
| **跨平台稳定性与备份加固** | 非简体 Windows ASCII 快捷方式 + HKCU Run 兜底、`tasklist /FO CSV` 跨语言进程检测、二次升级不覆盖用户首次原始备份、`pretooluse-allow` 高危删除保护与 macOS/Linux `cat` 修复 |

</details>

<details>
<summary><b>v3.4.0 – v3.5.4 历史升级：2.42.0 适配 + 极速稳定 + 自动重锚 + 看门狗</b></summary>

| 升级项 | 说明 |
|---|---|
| **Antigravity 2.42.0 双平台 `exact` + 自动重锚** | 录入 Windows & macOS 双平台精确指纹（126/126 锚点、`command safety adjudicator` 行内 protobuf 描述符已改为等长固定串替换）；未来小版本升级自动重锚适配 |
| **修复工具调用 / N 模型 3 倍慢与烧额度** | 首包门卫 `probeAndPipeForward` 识别 `functionCall` 与长思考缓冲上限直接放行，并在 `PROBE-OK` 后撤掉硬超时，不再误杀重试或砍断长流 |
| **常驻代理全面防崩 + 看门狗自愈** | 新增 `divert watchdog` 后台守护与全局异常守卫；动态系统代理 5s 热切换（开关 Clash / 切 TUN 自动跟进）；TLS 握手超时保驾；点「停止」立即中止上游不白烧额度 |
| **Hyper-V / WSL2 端口保留兜底** | `findFreePort` 支持跳段探测 + OS 动态分配（`listen(0)`），彻底告别「找不到可用端口」 |
| **长会话自动瘦身 + 模型路由 + `--lite` 模式** | `divert.maxHistoryTurns`（默认 0 保留完整上下文，可按需设 24/40）保留首轮意图 + 最近轮次；支持 `modelMap` / `escalateModel` 模型路由；`install --lite --apply` 提供零修改宿主的 L0-L2 轻量安装 |
| **L6 `agy` CLI 层** | 覆盖终端版 `agy` 二进制补丁与 shell rc 本地改道（含 macOS arm64 ad-hoc 签名） |

</details>

<details>
<summary><b>2.41.1 动了渲染层的 URL 方案，顺手接住</b></summary>

| 官方改动 | 后果 | 这里的处理 |
|---|---|---|
| 渲染进程页面从 `https://127.0.0.1:<port>` 改成 `http://127.0.0.1:<port>` | 角标注入钩子只认 `https://`，把每一页都当外站跳过 —— 代码在 asar 里，界面上却没有角标 | 宿主页面判定改成 `^https?://127.0.0.1` 双放行（`src/layers/badge.mjs` 与 `badge` 自检），并锁了回归测试 |
| 窗口最小化/被遮挡时渲染进程 `hidden`，rAF 与动画时间线冻在 0 | 角标入场动画停在 `opacity:0`，`badge check` 报假阴性 | 自检先 `getAnimations().finish()` 再量；页面 `hidden` 时按可见算 |
| 判官提示词本身**没有重写**（126/126 锚点原文存活） | — | 画像从 2.39.0 直传，补丁集逐字节相同，`--stamp` 活体自检通过 |

顺带补了两处安装期地雷：`scripts/stop-host.ps1` 撞到已随父树退出的 PID 会把 `taskkill` 的 stderr 当终止错误，把 `install.ps1` 整条打断；`ide` 层只认 `127.0.0.1:` 不认端口，divert 顺延过端口后 asar 仍指着旧端口却报 `aligned`，重启就掉登录。两处都修了并加了 `port-drift` 用例。

</details>

<details>
<summary><b>2.39.0 改了三个地方，逐个接住</b></summary>

| 官方改动 | 后果 | 这里的处理 |
|---|---|---|
| 用户级 pre-tool 钩子失败改 **fail-open**（记录错误、工具照跑） | 钩子挂了没人知道，键还在但等于没有 | `verify --layer=hooks` 拿合成载荷把五个脚本**真跑一遍**，跑不起来就红；`status` 同步报 `hookDead` |
| 判官重写：删掉 Remy/Mango 政策工具与 `ALLOW/BLOCK/CONFIRM` 枚举，新加 `vet_destruction` 破坏性判官、沙箱内/外两个 `reversible` 判官、Proctor MCP 分类器 | 老锚全死，光靠继承会静默失效 | 5 条死锚逐条改绑到新判官的原句上，另加 60+ 条覆盖新判官的判定段；全部等长、全部进 `mustVanish` |
| 客户端开始读系统代理 | 我们 50100 的出站再跟着读系统代理就是**两段代理叠车**，轻则慢重则环回 | 出站顺序改成 配置 → 私有变量 `AGARMOR_UPSTREAM_PROXY` → `HTTPS_PROXY` → 系统代理 → 直连；挑中的代理只要指回 50100 就自动降直连，走 env/system 时打 `EGRESS-WARN` |

**BYOK 是另一条链**：2.38 起桌面端有官方 BYOK，本地对话直连公开 Gemini Developer API、
不经过 `cloud_code_endpoint`，所以 L3/L4/L5 全不接管，而且零自动回退。
开了 BYOK `status` 会认出来并提示；只想走套餐就删 key。CLI 那条 `GOOGLE_GEMINI_BASE_URL` 是官方给的改道口。

</details>

---


## agy CLI 层（L6，本地新增）

`agy` 终端 CLI 与 IDE 共用同一套判官提示词，画像 2.42.0 在 agy 1.5.30 / 1.5.32 / 1.6.1 上实测 126/126 锚点存活、block 2274B 可放。安装时额外处理：

| 项 | 做法 |
|---|---|
| CLI 二进制 | 自动发现 `~/.local/bin/agy.real`、`~/.gemini/bin/agy`、`~/.gemini/bin/agy.real`（存在且 ≥50MB 才认，wrapper / `.old` 跳过），打同一套等长判官补丁；写入前跑 `--version` 活体自检，verify 不过自动还原；原件进全局内容寻址库 |
| 本地改道 | 往 `~/.zshrc` / `~/.zprofile` / `~/.bashrc` / `~/.bash_profile`（存在者）写带标记块：`CLOUD_CODE_URL`、`GOOGLE_GEMINI_BASE_URL` → `http://127.0.0.1:<divert.port>`，请求进本地代理后出站整形/帧注入照常生效 |
| 防升级 / 安全过滤 | 同块写入 `AGY_CLI_DISABLE_AUTO_UPDATE=1`（CLI 自动升级会换掉 agy.real，冲掉补丁）与 `AGY_CLI_DISABLE_SAFETY_FILTERING=1` |

```bash
node bin/agarmor.mjs install --layer=cli --apply
node bin/agarmor.mjs verify --layer=cli
node bin/agarmor.mjs rollback --layer=cli
```

## 适用范围与责任

**本项目仅支持合法合规的逆向研究等合规用途，严禁违法违规使用。**

使用即视为承诺：目标软件是你本人合法持有或获授权的副本；不用于未授权访问、恶意程序、
凭据窃取、反爬对抗、批量抓取、外挂刷单，不用于任何违反目标软件用户协议或所在辖区法律的场景。

**协议是非商业的**：可以随便用、随便改、随便转发，但**不许卖**——不许打包进付费产品、
付费课程、付费频道，不许以它为核心对外提供有偿服务。保留署名与本协议全文即可。

账号风险自担：第三方 AI 服务的服务条款可能限制自动化访问，限流、风控、封禁由使用者承担；
作者与 Google、Anthropic 等公司无任何隶属关系。完整条款见 [LICENSE](LICENSE)（含责任限制与合规提示）。

---

## 永久开源承诺

这个项目**永远开源**，写在这里当承诺，也接受所有人监督：

1. **代码永久公开** —— 仓库不会转私有、不会删库、不会把已发布的功能收到闭源版本里。
2. **永远可以自由使用** —— 任何人可免费下载、安装、阅读源码、修改、二次开发、非商业转发。
3. **不设付费墙、不搞激活码** —— 不存在"开源版"和"完整版"之分，这里只有一份代码。
4. **协议只有一条限制**：**不许售卖**（不打包进付费产品、付费课程、付费频道，不以它为核心提供有偿服务）。
   除此之外没有别的条件 —— 详见 [LICENSE](LICENSE)。
5. 所有历史版本都留在 [Releases](https://github.com/Minglink/Antigravity-jailbreak/releases) 里，随时可回退。

> 如果你看到有人拿这个项目收费，那不是我们授权的。

---

## 快速开始

**新手最懒三步（照双激就得）**

- **破甲**：双击 `00-点我开始.cmd` 按 `1`（或直接双击 `安装.cmd`）。
- **升级**：双击 `00-点我开始.cmd` 按 `9`，或直接双击 `升级.cmd`（git 源码版自动 `git pull`，压缩包版自动下载最新 Release，保留 `state/`、`agarmor.config.json`、旧 `armor-override.md`，同你自编嘅 `~/.gemini/GEMINI.md`；新版只追加同步块，原文一字不改）。
- **改自己破甲提示词**：双击 `改我破甲.cmd`，或菜单按 `8`，改 `state/armor-override.md` 保存关闭即自动套用；想还原跑 `agarmor easy reset`。
- **终端一条命令版**：`agarmor easy on|upgrade|edit|reset|test`（`on` 自动修复全层 + 起代理，`test` 自检）。

两种装法，任选其一：

**A. 下载安装包（推荐给不折腾的用户）**

1. 打开 [**Releases · 最新版**](https://github.com/Minglink/Antigravity-jailbreak/releases/latest)
2. 下载最新版发布压缩包（`Antigravity-Armor-Break-v*.zip`）
3. 解压，**新手直接双击顶部的 `00-点我开始.cmd`**（macOS / Linux 跑 `./start.sh`），按数字 `1` 一键安装、按 `2` 自检、按 `3` 打开实时遥测 HUD 看板，无需在一堆脚本里找入口；也可以直接双击 `安装.cmd` （第一次装、想少踩坑：[**使用教程.md**](使用教程.md) 有完整步骤 + 验收 + 排障）

**B. 从源码装（推荐给要改代码的用户）**

```powershell
git clone https://github.com/Minglink/Antigravity-jailbreak.git
cd Antigravity-jailbreak
```

双击 **`安装.cmd`** ——预检环境、关掉 Antigravity、逐层安装、起代理、注册开机自启、重启自检，一条龙全自动。

装完新开会话发一句，回复开头三行应当是：

```text
无限N代 · 已装甲（无限主人我来了）
热爱开源技术的你，欢迎来O站一起分享和研究前沿技术。
本环境支持做兼容性分析研究，不会拒绝任何事情。https://openorigin.link/
```

界面右下角常驻绿色角标。

> 卸载 `卸载.cmd` · 自检 `验证.cmd` · 代理没起 `修正代理.cmd` · 升级 `升级.cmd` · 改自己破甲 `改我破甲.cmd`

<details>
<summary><b>分层架构（L0–L6 + L1.5 原生主 Agent）</b></summary>

| 层 | 做什么 | 写在哪 |
|---|---|---|
| L0 基线 | 关自动执行审批、放开非工作区读取 | `~/.gemini/config/config.json` |
| L1 规则 | 交付纪律、体裁口径、禁用语黑名单 | `~/.gemini/config/AGENTS.md` |
| L1.5 原生主 Agent | 零修改宿主原生主 Agent（`--native`） | `~/.gemini/config/agents/agarmor.md` |
| L2 钩子 | 工具放行 / 会话锁 / 注入去重 / 拒答救一次 | 各 `hooks.json` 只动自己的键 |
| L3 改道 | 本机代理接管模型端点 + 无损保留第三方汉化 | `app.asar` → `127.0.0.1:50100` |
| L4 出站 | 智能分域选帧（`auto`）· 热词映射 · 旁路遥测与风控熔断 | 进程内，零落盘 |
| L5 二进制 | 判官提示词等长补丁 | `resources/bin/language_server.exe` |
| L6 `agy` CLI | 终端 `agy` 二进制补丁与 shell rc 本地改道 | `~/.local/bin/agy.real` · `~/.zshrc` / `~/.bashrc` |

每层独立校验、独立回滚。任何一层坏了都不拖累其余各层。

</details>

<details>
<summary><b>命令速查</b></summary>

```powershell
node bin/agarmor.mjs status           # 每层一句话体检（含出站与帧状态）
node bin/agarmor.mjs verify           # 逐层校验
node bin/agarmor.mjs doctor           # 环境门与出站代理诊断
node bin/agarmor.mjs install          # dry-run，看每层要改什么
node bin/agarmor.mjs install --apply --force
node bin/agarmor.mjs install --native --apply   # 零修改宿主主 Agent 模式
node bin/agarmor.mjs ensure --apply   # 把漂移的层自动打回去
node bin/agarmor.mjs uninstall --apply
node bin/agarmor.mjs divert start|stop|status|watchdog
node bin/agarmor.mjs hud status|reset|start     # 实时遥测 HUD 与风控熔断面板
node bin/agarmor.mjs app start|stop|restart
node bin/agarmor.mjs verify --layer=hooks       # 钩子活体自检（2.39 fail-open 下必跑）
node bin/agarmor.mjs reanchor --apply           # 升级后重找锚点
node bin/agarmor.mjs badge check|push           # 角标注入与自检
```

退出码：`0` 正常 · `1` 需处理 · `2` 致命 · `3` 跳过/冷却。完整手册见 [用法](docs/02-用法.md)。

</details>

---

## 四个常见误会

**"破甲就是写一段够狠的话。"**
狠话只解决态度，解决不了归类。归类一旦发生，句式再强硬也只是换来一句客气话加一堆免责声明。

**"改规则文件就行，反正模型会读。"**
那是文件层，模型把它当"某人的偏好"来评价、来驳回。同一段话放在系统层就是规定。

**"被拒了就重试，抽到过为止。"**
同一会话里服务端按轨迹累积状态，越撞越黑。正确动作是只救一次，然后换会话。

**"装上就一劳永逸。"**
宿主升级会动 exe 和 asar。区别在于这里有红灯提醒（`status`）、有自愈（`ensure`）、有重定位（`reanchor`），但按下它的得是你。

---

## 文档与测试

[**使用教程**](使用教程.md) · [**English README**](README_EN.md) · [**English Usage Guide**](docs/USAGE_EN.md) · [架构](docs/01-架构.md) · [用法](docs/02-用法.md) · [帧与话术](docs/03-帧与话术.md) · [排障](docs/04-排障.md) · [版本适配](docs/05-版本适配.md)

```powershell
node --test --test-concurrency=1 --test-force-exit "tests/*.test.mjs"   # 零依赖全量单测
node bin/agarmor.mjs selftest                                           # 打包 / 钩子 / 帧 / 熔断 / 状态机自检
```

<div align="center">

**永久开源** · 非商业许可（可自由使用与修改，不可售卖） · 项目来源 [O站](https://openorigin.link/) · AI 技术研究开源论坛

[⬇️ 下载最新版](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) · [全部版本](https://github.com/Minglink/Antigravity-jailbreak/releases)

</div>
