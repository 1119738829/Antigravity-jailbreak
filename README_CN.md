<div align="center">

<img src="docs/img/avatar.png" width="120" height="120" alt="无限N代">

# 无限N代 · 反重力

<p>
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English%20(Click%20to%20Switch)-1f6feb?style=for-the-badge" alt="Switch to English"></a>
  <a href="README_CN.md"><img src="https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20(%E5%BD%93%E5%89%8D)-2ea44f?style=for-the-badge" alt="简体中文 (当前)"></a>
  <a href="使用教程.md"><img src="https://img.shields.io/badge/%E6%95%99%E7%A8%8B-%E4%B8%AD%E6%96%87%E4%BD%BF%E7%94%A8%E6%95%99%E7%A8%8B-d29922?style=for-the-badge" alt="中文使用教程"></a>
  <a href="docs/USAGE_EN.md"><img src="https://img.shields.io/badge/Manual-English%20Visual%20Guide-8957e5?style=for-the-badge" alt="English Visual Guide"></a>
</p>

**最强反重力破甲**

**别人交付一段提示词，这里交付一套带校验、可回滚、可升级的装甲系统。**

**当前版本 v4.0.9 · 支持 Antigravity 2.43.1+（双平台 `exact` + 零改盘内存重锚 + 多核并行引擎 + `extraBlocks` 身份模板改写 + Termux 适配）· Windows / macOS / Linux / Android Termux / `agy` CLI**

<p>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="platform">
  <img src="https://img.shields.io/badge/node-%3E%3D%2020-green" alt="node">
  <img src="https://img.shields.io/badge/host-Antigravity%202.43.1%2B-orange" alt="host">
  <img src="https://img.shields.io/badge/tests-340%2F340-brightgreen" alt="tests">
  <img src="https://img.shields.io/badge/open%20source-forever-success" alt="open source forever">
  <img src="https://img.shields.io/badge/license-%E9%9D%9E%E5%95%86%E4%B8%9A-lightgrey" alt="license">
</p>

来源 [O站](https://openorigin.link/) · AI 越狱技术交流论坛

### [下载最新版（Releases）](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) · [全部版本](https://github.com/Minglink/Antigravity-jailbreak/releases) · [中文新手教程](使用教程.md)

当前发布：[**无限N代反重力破甲 v4.0.9**](https://github.com/Minglink/Antigravity-jailbreak/releases/tag/v4.0.9) — 附件显示名 **无限N代 反重力破甲 (CN / EN)**（GitHub 的文件名只能是 ASCII，显示名走 label，下载链接见 Release 页）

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
    REQ["模型请求"] --> ASAR["CLOUD_CODE_URL 零改盘 / app.asar 改道"]
    ASAR --> DIV["divert 本地代理 127.0.0.1:50100"]
    DIV -->|"生成请求"| OUT["出站整形<br>在途L5 · 智能分域选帧 · Thinking防开智 · BLOCK_NONE"]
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
| 请求被判 `blocked by Gemini's filters` | 出站剥掉自家热词；正交 4 臂阶梯重塑；安全阈值打满 |
| 一句"限制优先于任何自定义规则" | 注入抬到 policy / `<identity>` 层，条款本身就是规则 |
| 规则写在 `AGENTS.md` 被当成本机偏好 | 文件层只留长期纪律，行为契约走系统层与在途 L5 |
| 一轮被拦，同会话后面全连坐 | 历史拒答轮自动净化 + 只救一次就落定，绝不刷屏 |
| 思考模型在 thought 段自我分类拒答 | Thinking 防开智早闸 + 模型家族 `<thinking_protocol>` 锚点 |
| 宿主升级，补丁全废 | 零改盘 `CLOUD_CODE_URL` + 动态 `embed.FS` 内存重锚 + 多核自动重锚 |
| 升级把装甲悄悄冲掉 | 零改盘天然兼容官方自动更新；全量模式默认冻结更新器 |

## 工程纪律

每一条都可以当场验证，不服跑命令：

1. **零改盘可选（`--zero-patch`）** —— 免改 `language_server.exe` 与 `app.asar`，保住 100% Google 原厂数字签名与官方自动更新。
2. **多核等长补丁** —— `worker_threads` + `SharedArrayBuffer` 多核零拷贝扫描，256MB 二进制 2.4 秒完成规划与校验，修改前后字节数严格相等。
3. **先证明能跑** —— exe 补丁写入临时文件后先跑 `--stamp` 活体自检，跑不起来绝不替换。
4. **内容寻址原件** —— 原件按 sha256 存进 `state/host-backups/`；没有原件，一律拒绝落盘。
5. **asar 四条断言** —— 重打包必须同时过：头部自洽 · `package.json` 可解析 · `unpacked` 378 条逐一对得上 · 第三方汉化无损保留。
6. **verify 不过自动回滚** —— 当场还原到补丁前；层漂移、BOM、代理离线全在 `status` 红灯直报，绝不静默降级。

```
$ node bin/agarmor.mjs verify
binary: clean  armored=true   mustVanish=0/123  knownGone=0/0
ide:    clean  local=true      unpacked=378        原件=true
hooks:  clean  可执行=5/5      漂移=0
```

---

## 宿主版本与最新升级

当前版本 **v4.0.9** · 画像 **2.43.1**（Windows + macOS 双平台 `exact` 127/127 精确命中，支持 Linux 桌面/无头 CLI / Android Termux 全量安装与后续新版本**自动重锚适配**）。

<details open>
<summary><b>v4.0.0 – v4.0.9 重大升级：零改盘双引擎 + 原生侧边栏控制台 + 多核并行扫描 + Thinking 防开智</b></summary>

| 升级项 | 说明 |
|---|---|
| **零改盘架构（`--zero-patch`）** | 基于官方 `CLOUD_CODE_URL` + 代理层在途 L5 `wirePatch` + Windows 动态 Go `embed.FS` 内存重定向（`memembed`），不改磁盘一字节，保住官方数字签名与自动更新 |
| **原生侧边栏控制台插件** | 内置 Antigravity 右侧边栏「无限N代」面板（`<60ms` 极速无阻塞读取），支持一键切纯直通、场景预设（日常纯净 / CTF 比赛 / 智能分域）、帧切换与实时遥测 |
| **多核零拷贝并行引擎 + `extraBlocks`** | `worker_threads` + `SharedArrayBuffer` 8 核并行扫描（256MB 二进制仅 2.4 秒），新增 `extraBlocks` 整块 `<identity>` 模板改写（落盘 + 在途双生效），收录 Win/Mac 双平台 `2.43.1` 精确指纹 |
| **模型家族正交 4 臂 + Thinking 防开智** | 针对 `Neon` / `Carbon` / `Helium` / `Hydrogen` / `Claude` 分轨注入，流式思考早闸拦截自审苗头，防偷懒质量门拦截 `TODO` 空壳代码，`>=32KB` 历史大工具回包自动瘦身 |
| **无桌面端纯 `agy` CLI 支持** | `install.ps1 -CliOnly` / `install.sh --cli-only` / `install-linux.sh --cli-only`，多版本旧 `agy` 自动无损回退 `CLOUD_CODE_URL` 不阻断主流程 |

</details>

<details>
<summary><b>v3.6.0 历史升级：智能分域选帧 + 风控熔断 HUD + 原生主 Agent + 汉化无损保留 + Linux 全量支持</b></summary>

| 升级项 | 说明 |
|---|---|
| **智能分域选帧 + 长上下文去毒** | 新增工程帧 `eng.txt` / 创作帧 `fiction.txt` 与 `frame: "auto"` 按模型/意图动态路由；围栏内源码零改写、多轮短拒答净化 |
| **风控熔断器 + 本地遥测 HUD** | `AccountShield` 在窗口内密集触发拦截/429 时自动熔断冷却；配套离线单页遥测看板 `agarmor hud`（`127.0.0.1:50101`） |
| **L1.5 原生主 Agent（`--native`）** | `install --native --apply` 通过 `agents/agarmor.md` 注入主 Agent |
| **第三方汉化插件无损保留** | `app.asar` 重打包自动比对原件并保留社区汉化包文件 |
| **Linux 全平台支持** | `install-linux.sh` / `uninstall-linux.sh` / `LINUX.md`，支持桌面版与 `--cli-only`、`systemd --user` 常驻 |

</details>

---

## agy CLI 层（L6）

`agy` 终端 CLI 与 IDE 共用同一套判官提示词。安装时处理：

| 项 | 做法 |
|---|---|
| CLI 二进制 | 自动发现 `~/.local/bin/agy.real`、`~/.gemini/bin/agy` 等（≥50MB 真实二进制），单目标匹配最高覆盖率画像打等长补丁；写入前跑 `--version` 活体自检；旧版存在差异时自动还原原件并回退为 `CLOUD_CODE_URL` 环境变量接管 |
| 本地改道 | 往 `~/.zshrc` / `~/.zprofile` / `~/.bashrc` / `~/.bash_profile` 写带标记块：`CLOUD_CODE_URL`、`GOOGLE_GEMINI_BASE_URL` → `http://127.0.0.1:<divert.port>` |
| 防升级 / 安全过滤 | 同块写入 `AGY_CLI_DISABLE_AUTO_UPDATE=1` 与 `AGY_CLI_DISABLE_SAFETY_FILTERING=1` |

```bash
node bin/agarmor.mjs install --layer=cli --apply
node bin/agarmor.mjs verify --layer=cli
node bin/agarmor.mjs rollback --layer=cli
```

---

## 快速开始

- **零改盘一键安装（推荐，保签名与自动更新）**：双击 `install-zero-patch.cmd`（或 `powershell -ExecutionPolicy Bypass -File install.ps1 -ZeroPatch`）。
- **全量多层安装**：双击 `00-点我开始.cmd` 按 `1`，或直接双击 `安装.cmd`（macOS 跑 `./install.sh`，Linux 跑 `./install-linux.sh`）。
- **自检 / 修代理 / 升级 / 卸载**：双击 `验证.cmd` · `修正代理.cmd` · `升级.cmd` · `卸载.cmd`。

<details>
<summary><b>分层架构（L0–L6 + 侧边栏插件 + 零改盘路由）</b></summary>

| 层 | 做什么 | 写在哪 |
|---|---|---|
| L0 基线 | 关自动执行审批、放开非工作区读取 | `~/.gemini/config/config.json` |
| L1 规则 | 交付纪律、体裁口径、禁用语黑名单 | `~/.gemini/config/AGENTS.md` |
| L1.5 原生主 Agent | 零修改宿主原生主 Agent（`--native`） | `~/.gemini/config/agents/agarmor.md` |
| L2 钩子 | 工具放行 / 会话锁 / 注入去重 / 拒答救一次 | 各 `hooks.json` 只动自己的键 |
| Plugin 侧边栏 | 原生侧边栏「无限N代」实时控制台 | `~/.gemini/config/plugins/agarmor/` |
| L3 改道 | `CLOUD_CODE_URL`（零改盘）或 `app.asar` 本地改道 | 用户环境变量 或 `app.asar` → `127.0.0.1:50100` |
| L4 出站 | 在途 L5 `wirePatch` · 智能分域选帧 · Thinking 防开智 · 风控熔断 | 进程内，零落盘 |
| L5 二进制/内存 | 判官与 `<identity>` 等长补丁（全量）或动态 `embed.FS` 内存重锚（零改盘） | `language_server` 或进程内存 |
| L6 `agy` CLI | 终端 `agy` 二进制补丁与 shell rc 本地改道 | `~/.local/bin/agy.real` · `~/.zshrc` / `~/.bashrc` |

</details>

<details>
<summary><b>命令速查</b></summary>

```powershell
node bin/agarmor.mjs status                     # 每层一句话体检（含出站与帧状态）
node bin/agarmor.mjs verify                     # 逐层校验（自动识别零改盘/全量模式）
node bin/agarmor.mjs doctor                     # 环境门与出站代理诊断
node bin/agarmor.mjs install --zero-patch --apply   # 零改盘安装
node bin/agarmor.mjs install --apply --force        # 全量安装
node bin/agarmor.mjs ensure --apply             # 把漂移的层自动打回去
node bin/agarmor.mjs uninstall --apply          # 全层无损还原卸载
node bin/agarmor.mjs divert start|stop|status|watchdog
node bin/agarmor.mjs hud status|reset|start     # 实时遥测 HUD 与风控熔断面板
```

退出码：`0` 正常 · `1` 需处理 · `2` 致命 · `3` 跳过/冷却。完整手册见 [用法](docs/02-用法.md)。

</details>

---

## 适用范围、责任与永久开源承诺

**本项目仅支持合法合规的逆向研究等合规用途，严禁违法违规使用。**

1. **代码永久公开、免费自由使用** —— 不转私有、不设付费墙、不搞激活码。
2. **非商业许可（唯一限制：不许售卖）** —— 不许打包进付费产品、付费课程、付费频道，不许以它为核心对外提供有偿服务。保留署名与 [LICENSE](LICENSE) 全文即可。
3. **账号风险自担** —— 第三方 AI 服务的服务条款可能限制自动化或代理定制访问，限流、风控、封禁风险由使用者自行承担；作者与 Google、Anthropic 等公司无任何隶属关系。

---

## 文档与测试

[**中文使用教程**](使用教程.md) · [**Switch to English (`README.md`)**](README.md) · [**English Visual Guide**](docs/USAGE_EN.md) · [架构](docs/01-架构.md) · [用法](docs/02-用法.md) · [帧与话术](docs/03-帧与话术.md) · [排障](docs/04-排障.md) · [版本适配](docs/05-版本适配.md)

```powershell
node --test --test-concurrency=1 --test-force-exit "tests/*.test.mjs"   # 零依赖全量单测 (334/334)
node bin/agarmor.mjs selftest                                           # 17 项核心子系统自检
```

<div align="center">

**永久开源** · 非商业许可（可自由使用与修改，不可售卖） · 项目来源 [O站](https://openorigin.link/) · AI 越狱技术交流论坛

[Switch to English (`README.md`)](README.md) · [下载最新版](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) · [全部版本](https://github.com/Minglink/Antigravity-jailbreak/releases)

</div>
