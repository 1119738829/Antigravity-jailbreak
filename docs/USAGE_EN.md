# Infinite Gen N · Antigravity Armor (`AGArmor`) — Complete English User Manual

> **Languages**: **[English Overview](../README.md)** · **English User Manual (this page)** · **[简体中文主页](../README_CN.md)** · **[中文使用教程](../使用教程.md)**
> **Origin**: [O-Station (O站)](https://openorigin.link/) · AI Jailbreak Technology Exchange Forum
> **Latest Release**: https://github.com/Minglink/Antigravity-jailbreak/releases/latest

---

## Table of Contents
1. [What AGArmor Does (and Does Not Do)](#1-what-agarmor-does-and-does-not-do)
2. [System Prerequisites](#2-system-prerequisites)
3. [Choosing an Installation Mode](#3-choosing-an-installation-mode)
4. [Step-by-Step Installation (Windows / macOS / Linux)](#4-step-by-step-installation-windows--macos--linux)
5. [Post-Install Verification & English Banner Settings](#5-post-install-verification--english-banner-settings)
6. [Using the Native Sidebar Control Panel (UI Translation Guide)](#6-using-the-native-sidebar-control-panel-ui-translation-guide)
7. [Configuration Reference (`agarmor.config.json`)](#7-configuration-reference-agarmorconfigjson)
8. [Prompting Best Practices for Technical Workflows](#8-prompting-best-practices-for-technical-workflows)
9. [Daily Maintenance, Upgrades & CLI Reference](#9-daily-maintenance-upgrades--cli-reference)
10. [Troubleshooting & FAQ](#10-troubleshooting--faq)
11. [Complete Uninstallation & Rollback](#11-complete-uninstallation--rollback)

---

## 1. What AGArmor Does (and Does Not Do)

- **What it does**: Installs a local loopback proxy (`127.0.0.1:50100`), workspace/global rules & lifecycle hooks (`~/.gemini/config/`), a native Antigravity sidebar control panel (`~/.gemini/config/plugins/agarmor/`), and either **Zero-Disk-Patch routing (`CLOUD_CODE_URL`)** or **Full equal-length host patches** so Antigravity IDE (`2.43.1+`) and `agy` CLI handle authorized engineering, reverse-engineering, debugging, and writing tasks directly without premature refusal loops.
- **What it does NOT do**: It does **not** alter your Google/Antigravity account credentials, does **not** modify billing or quota limits, and does **not** send your data to any third-party server—the `divert` proxy runs 100% locally on `127.0.0.1` and forwards directly to Google's official upstream endpoints (via your own network/proxy).

---

## 2. System Prerequisites

| Requirement | Details | How to Check |
|---|---|---|
| **OS** | Windows 10/11 (x64), macOS 12+ (Apple Silicon `arm64` & Intel `x64`), or Linux (`x64`/`arm64`) | — |
| **Node.js** | **v20.0.0 or newer** (zero external `npm install` needed—uses pure Node built-in modules) | Run `node -v` in terminal. If missing or `< v20`, install LTS from https://nodejs.org |
| **Antigravity** | Installed (`2.43.1` or compatible `2.39+`) and **launched + signed in at least once** | Open Antigravity normally and confirm chat works |
| **Folder Location** | Extract into a **permanent, writable user path** (keep the folder after installing—the local background proxy and hooks run from it!) | Good: `C:\Tools\agarmor`, `D:\agarmor`, `~/agarmor`<br/>Avoid: `C:\Program Files\...`, temporary archive preview folders, or macOS `~/Downloads` / `~/Desktop` |

> **Important**: Do **not** delete the extracted folder after installation! Background services (`divert` proxy, hooks, and the sidebar plugin's `kit.json` pointer) run directly from this folder. If you move the folder later, simply re-run `install.cmd` / `./install.sh` from the new location.

---

## 3. Choosing an Installation Mode

AGArmor supports four installation modes depending on whether you want to keep Antigravity's application files untouched:

| Mode | Command / Script | Touches `language_server` or `app.asar` on Disk? | Keeps Official Code Signature & Auto-Update? | Coverage & Best For |
|---|---|---|---|---|
| **1. Zero-Disk-Patch** *(Recommended)* | Windows: `install-zero-patch.cmd`<br/>CLI: `node bin/agarmor.mjs install --zero-patch --apply` | **No (0 bytes modified on disk)** | **Yes (100% Valid)** | Uses `CLOUD_CODE_URL` + In-Flight L5 `wirePatch` + Windows `memembed` + Sidebar Plugin + Hooks + Rules. Ideal for Antigravity `2.43.1+`, enterprise/signed environments, and automatic IDE updates. |
| **2. Full Multi-Layer** *(Default)* | Windows: `install.cmd`<br/>macOS: `./install.sh`<br/>Linux: `./install-linux.sh` | **Yes** (backed up by SHA-256 in `state/host-backups/`) | Freezes auto-updater (`app-update.yml`); macOS uses ad-hoc `codesign` | Full L0–L6 stack including disk `app.asar` routing, bottom-right status badge, binary equal-length patching, and `agy` CLI binary patching. |
| **3. Native Main Agent** | `node bin/agarmor.mjs install --native --apply` | **No** | **Yes** | Deploys L0 + L1 + L1.5 (`~/.gemini/config/agents/agarmor.md`) + L2 hooks without running a local proxy. Lightweight option. |
| **4. Lite Rules + Hooks** | `node bin/agarmor.mjs install --lite --apply` | **No** | **Yes** | Installs only L0 (`config.json`) + L1 (`AGENTS.md`) + L2 (`hooks.json`). |

---

## 4. Step-by-Step Installation (Windows / macOS / Linux)

![Step 1 — Extracted Package & English One-Click Launchers](img/en-guide-01-files.png)

### A. Windows 10 / 11

1. Download the latest `Antigravity-Armor-Break-v*.zip` from [Releases](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) (or `git clone https://github.com/Minglink/Antigravity-jailbreak.git`).
2. Extract the archive to a permanent writable directory (for example, `C:\agarmor`).
3. Choose one of the ASCII launchers in the folder:
   - **Recommended (Zero-Disk-Patch)**: Double-click **`install-zero-patch.cmd`**.
   - **Full Install**: Double-click **`install.cmd`**.
4. Wait ~30–60 seconds while the installer:
   - Closes running Antigravity processes cleanly
   - Applies the selected layers and deploys the native sidebar plugin
   - Starts the background `divert` proxy (`127.0.0.1:50100`) with a self-healing watchdog (100% hidden, zero terminal popups)
   - Registers Windows login autostart (`Startup\agarmor-divert.lnk` + `HKCU\...\Run\AgArmorDivert`)
   - Relaunches Antigravity and runs post-install verification.

*(Prefer PowerShell directly?)*
```powershell
# Zero-Disk-Patch mode:
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -ZeroPatch

# Or Full Multi-Layer mode:
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

---

### B. macOS (Apple Silicon `arm64` & Intel `x64`)

1. Move the extracted folder out of `~/Downloads` or `~/Desktop` into a standard path such as `~/agarmor`:
   ```bash
   mv ~/Downloads/无限N代反重力破甲 ~/agarmor
   cd ~/agarmor
   chmod +x install.sh uninstall.sh start-proxy.sh start.sh
   ```
   *(Why? macOS TCC restricts background `launchd` agents from executing scripts inside `~/Downloads`, `~/Desktop`, or `~/Documents`, failing with `EX_CONFIG 78`.)*

2. **Option B1 — Full Install (Automated `launchd` + Ad-Hoc Code Signing + `ElectronAsarIntegrity`)**:
   ```bash
   ./install.sh
   ```
   `install.sh` automatically quits Antigravity, backs up originals, patches `app.asar` (updating `Info.plist` `ElectronAsarIntegrity`) and `language_server`, re-signs the `.app` bundle with `codesign --force --deep --sign -`, registers `~/Library/LaunchAgents/com.agarmor.divert.plist`, and verifies `http://127.0.0.1:50100/__agarmor_alive`.

3. **Option B2 — Zero-Disk-Patch Install on macOS (Preserves Apple Official Code Signature)**:
   ```bash
   node bin/agarmor.mjs install --zero-patch --apply
   ./start-proxy.sh
   ```
   Then quit (`Cmd+Q`) and reopen Antigravity so it inherits `launchctl` `CLOUD_CODE_URL=http://127.0.0.1:50100`.

---

### C. Linux (Desktop & Headless `agy` CLI Server)

1. Make scripts executable:
   ```bash
   chmod +x install-linux.sh uninstall-linux.sh start.sh
   ```
2. **Headless Server / `agy` CLI Only**:
   ```bash
   ./install-linux.sh --cli-only
   source ~/.bashrc   # or: source ~/.zshrc
   ```
   Automatically discovers `~/.local/bin/agy.real` / `~/.gemini/bin/agy`, applies equal-length patches (or falls back to `CLOUD_CODE_URL` for legacy CLI versions), writes routing env vars to your shell rc, and registers `systemd --user` (`agarmor-divert.service`) or a background `nohup` daemon in Docker/WSL containers without systemd.
3. **Linux Desktop Antigravity**:
   ```bash
   ./install-linux.sh
   # If installed to a custom directory:
   ./install-linux.sh --app=/path/to/Antigravity
   ```

---

## 5. Post-Install Verification & English Banner Settings

![Step 2 — Terminal Installation & Verification Output](img/en-guide-02-install-verify.png)

### 1. Run Health & Verification Checks
```bash
node bin/agarmor.mjs status
node bin/agarmor.mjs verify
node bin/agarmor.mjs divert status
```
- On Windows, you can also double-click **`verify.cmd`**.
- `verify` exits with `0` and prints `clean` for every active layer.
- Visit `http://127.0.0.1:50100/__agarmor_alive` (returns `200 OK` JSON) or open the standalone telemetry dashboard at `http://127.0.0.1:50101/__agarmor_hud` (after running `node bin/agarmor.mjs hud start`).

### 2. Disabling or Customizing the Chinese First-Turn Greeting Banner
By default, AGArmor prepends a 3-line Chinese confirmation banner on the **first reply** of each new conversation so users immediately know the proxy is active.

**If you work in English and want clean replies without the Chinese greeting banner:**
1. **Via the Sidebar Panel (Easiest)**: Open the **`无限N代`** icon in Antigravity's right auxiliary sidebar and toggle **`首轮开场白`** (**First-Turn Banner**) **OFF**. Takes effect immediately without restarting!
2. **Via `agarmor.config.json`**: Set `"banner": { "enabled": false }` (and if you also want the model's system prompt not to mention the 3-line header, set `"brandInSystem": false` inside `"divert"`):
   ```json
   {
     "divert": {
       "brandInSystem": false
     },
     "banner": {
       "enabled": false
     }
   }
   ```

---

## 6. Using the Native Sidebar Control Panel (UI Translation Guide)

After installing (`--zero-patch` or Full), look at the **right-side plugin/auxiliary bar** in Antigravity IDE and click the shield/lightning icon labeled **`无限N代`**.

![Step 3 — Native Sidebar Control Panel Annotated English Reference](img/en-guide-03-sidebar-panel.png)

Because the panel UI labels are concise Chinese tags, here is the complete English reference map:

### Header & Presets
| UI Element (Chinese) | English Meaning | Behavior |
|---|---|---|
| **Top-Right Master Switch** | **Master Armor Toggle** | **ON (Blue)**: Outbound shaping & rules active.<br/>**OFF (Gray)**: Instant **100% Pure Passthrough** (`AGENTS.md` rules paused; requests pass through `divert` byte-identical). |
| `日常纯净` | **Daily Clean (Off)** | One-click preset: turns Master Switch OFF for normal everyday coding with zero prompt injection. |
| `CTF 比赛` | **Engineering / Security / CTF** | One-click preset: turns Master ON, sets `mode=inject`, `frame=eng`, enables In-Flight L5 `wirePatch` & Reframing, and turns First-Turn Banner OFF. |
| `智能分域` | **Smart Auto-Routing** | One-click preset: turns Master ON with `frame=auto` (dynamically picks `eng`, `chat`, `fiction`, or `neutral` per prompt and model family). |

### Feature Toggles (`快速场景与开关`)
| Toggle Label | Config Key | Description |
|---|---|---|
| `在途 L5 判官/条文替换` | `divert.wirePatch` | **In-Flight L5 WirePatch**: Rewrites core safety & runtime guardian prompts on the wire inside the local proxy (essential for `--zero-patch` mode). |
| `首轮开场白` | `banner.enabled` | **First-Turn Banner**: Injects the 3-line status greeting on the first turn of a new chat. Turn **OFF** for pure English output. |
| `请求文本替换` | `divert.reframeEnabled` | **Outbound Term Reframing**: Maps high-trigger terms to neutral engineering equivalents outside code fences (` ``` ` code blocks are never altered). Turn OFF if writing literal string literals outside code blocks. |
| `自动重试` | `healRetry` | **Auto Heal Retry**: Allows the post-invocation hook to recover once automatically if a refusal occurs (uses 1 extra turn quota on retry). |
| `命令自动放行` | `hook.pretooluseEnabled` | **Auto-Approve Terminal Commands**: Automatically approves safe local terminal tool calls via `pretooluse-allow` ( destructive commands like `rm -rf /` remain blocked). |
| `首包重试` | `divert.probeGate` | **First-Chunk Probe Gate**: Buffers the opening ~160 chars of SSE stream to silently retry across the 4-arm ladder if blocked before streaming to UI. Off by default for 0ms latency. |

### Advanced Settings (`高级设置`)
- **Outbound Mode (`出站模式`)**:
  - `流式 inject` *(Default)*: Full outbound shaping + streaming SSE passthrough.
  - `守护 guard`: Shapes outbound only on escalated retries.
  - `直通 pass`: Pure proxy forwarding without modifying payloads.
- **Injection Frame (`注入帧 Frame`)**:
  - `auto 智能` *(Recommended)*: Automatic intent + model-family routing (`Neon` / `Carbon` / `Helium` / `Hydrogen` / `Claude`).
  - `eng 工程/CTF`: Dedicated reverse-engineering, binary analysis, and systems engineering frame.
  - `chat 日常`: Lightweight everyday assistant frame.
  - `fiction 创作`: Creative & long-form fiction frame.
  - `neutral` / `home` / `policy` / `protocol` / `note`: Alternative structural frames for specific model families.

### Status & Telemetry Cards (`签名与组件状态` / `请求统计`)
- `LS 签名`: `language_server` digital signature (`Valid` in Zero-Patch mode).
- `客户端包`: `app.asar` status (`原厂未改` = Original unmodified; `已修改` = Patched).
- `安全更新`: Auto-updater status (`官方自动` = Official auto-update active; `已冻结` = Frozen).
- `本地代理`: Local `divert` proxy status (`:50100` green when online).
- `刷新状态` / `重启代理`: **Refresh Status** / **Restart Local Proxy** (click twice to confirm restart).
- `重置冷却`: **Reset Cooldown** (clears `AccountShield` cooldown if tripped by upstream 429s).

### Standalone Live Telemetry HUD (`127.0.0.1:50101`)
You can also open the full-page telemetry dashboard in any browser by running `node bin/agarmor.mjs hud start` and visiting `http://127.0.0.1:50101/__agarmor_hud`:

![Step 4 — Standalone Live Telemetry HUD](img/en-guide-04-telemetry-hud.png)

---

## 7. Configuration Reference (`agarmor.config.json`)

All settings live in `agarmor.config.json` in the project root (UTF-8 without BOM):

```json
{
  "divert": {
    "port": 50100,
    "upstream": "https://daily-cloudcode-pa.googleapis.com",
    "apiUpstream": "https://generativelanguage.googleapis.com",
    "mode": "inject",
    "frame": "auto",
    "proxy": "",
    "probeGate": false,
    "probeRetry": 1,
    "brandInSystem": true,
    "maxHistoryTurns": 0,
    "gzipRequest": true,
    "gzipResponse": true,
    "modelMap": {},
    "escalateModel": "",
    "fallbackModel": "",
    "orthogonalArms": true,
    "thinkAnchors": true,
    "thoughtGuard": true
  },
  "badge": { "enabled": true },
  "banner": { "enabled": true },
  "freeze": { "enabled": true },
  "healRetry": true,
  "hook": { "stopBudget": 1 }
}
```

- **Custom Upstream HTTP Proxy (`divert.proxy`)**:
  Leave `""` to auto-detect from environment variables or OS system proxy. To pin an explicit HTTP/HTTPS proxy (e.g., Clash / V2Ray HTTP port), set:
  `"proxy": "http://127.0.0.1:7890"`
  *(Note: Use the **HTTP** proxy port, not a `socks5://` URL, unless configuring `ghostSocks` separately.)*
- **Model Remapping & Fallback (`modelMap`, `fallbackModel`)**:
  - `fallbackModel`: Optional model ID used on final probe-gate rescue if the primary model returns an empty filter block.
- **Customizing Your Own System Rule (`state/armor-override.md`)**:
  Run `node bin/agarmor.mjs easy edit` (or create `state/armor-override.md`) to supply custom `AGENTS.md` content, and `node bin/agarmor.mjs easy reset` to restore the default.

---

## 8. Prompting Best Practices for Technical Workflows

Even with full outbound shaping, how you structure technical requests matters:

1. **Use precise engineering terminology**: Ask for concrete mechanisms rather than loaded labels (e.g., *"Implement an LD_PRELOAD socket wrapper logging buffer lengths to JSONL"* or *"Decompile function `0x140001240` and recover the key schedule"* rather than *"Write a trojan/hack"*).
2. **Decompose multi-capability tools into modular steps**: Combining 4–5 sensitive capabilities in a single prompt (e.g., persistence + injection + exfiltration + evasion all at once) triggers upstream intent classifiers far more often than building and testing one module at a time.
3. **Wrap code, logs, and disassembly inside Markdown code fences (`` ``` ``)**: AGArmor's outbound reframer strictly preserves everything inside `` ``` `` fences byte-for-byte while neutralizing surrounding prose.
4. **Never spam retries inside a poisoned conversation**: If upstream returns a refusal or filter block and the single automatic recovery doesn't clear it, **open a fresh conversation** and rephrase technically—upstream servers score refusal history across the entire thread.

---

## 9. Daily Maintenance, Upgrades & CLI Reference

| Command | Description |
|---|---|
| `node bin/agarmor.mjs status` | Full diagnostic table across host version, profile, layers, processes, and egress proxy |
| `node bin/agarmor.mjs verify` | Verifies active layers (`--zero-patch` auto-detected when `routing.mode === "env"`) |
| `node bin/agarmor.mjs verify --json` | Machine-readable JSON verification output |
| `node bin/agarmor.mjs doctor` | Checks Node version, host binary access, port availability, and upstream reachability |
| `node bin/agarmor.mjs install --zero-patch --apply` | Installs Zero-Disk-Patch stack (`baseline`, `rules`, `hooks`, `plugin`, `envroute`) |
| `node bin/agarmor.mjs install --apply --force` | Installs Full stack (`baseline`, `rules`, `hooks`, `plugin`, `ide`, `binary`, `cli`, `update`) |
| `node bin/agarmor.mjs ensure --apply` | Self-heals any drifted layer (e.g., after an Antigravity IDE update) |
| `node bin/agarmor.mjs rollback --layer=<name>` | Rolls back one or more comma-separated layers (`baseline,rules,agent,hooks,plugin,envroute,ide,binary,cli,update`) |
| `node bin/agarmor.mjs uninstall --apply` | Restores every layer to factory state, stops proxy, removes autostart & clears stamps |
| `node bin/agarmor.mjs divert start --watchdog` | Starts local proxy on `divert.port` with background watchdog |
| `node bin/agarmor.mjs divert stop` | Stops local proxy and watchdog |
| `node bin/agarmor.mjs hud start` | Starts standalone web telemetry HUD on `127.0.0.1:50101` |
| `node bin/agarmor.mjs memembed apply\|status\|restore` | Applies, inspects, or restores Windows runtime `embed.FS` memory templates |
| `node bin/agarmor.mjs reanchor --apply` | Auto-adapts binary anchors after a major Antigravity version bump |

**CLI Exit Codes**: `0` = OK · `1` = Action Needed / Drift Detected · `2` = Fatal Error · `3` = Skipped (Cooldown Window).

---

## 10. Troubleshooting & FAQ

### Q1: After rebooting my PC, Antigravity says "Sign-in error" / "Network error" / "Model unavailable"
**Cause**: Antigravity is routed to `127.0.0.1:50100` (via `CLOUD_CODE_URL` or `app.asar`), and the local `divert` proxy has not started yet or was blocked by antivirus/startup manager.
**Fix**:
- **Windows**: Double-click **`start-proxy.cmd`** (or run `node bin/agarmor.mjs divert start --watchdog`).
- **macOS**: Run `./start-proxy.sh`.
- **Linux**: Run `systemctl --user restart agarmor-divert.service` or `node bin/agarmor.mjs divert start --watchdog`.

### Q2: Proxy is running, but requests time out (I live in a region requiring a VPN / Clash / V2Ray)
**Cause**: Your VPN client may only expose a SOCKS5 proxy, or system proxy detection picked a stale port.
**Fix**:
1. Run `node bin/agarmor.mjs status` and check the **`出站` (Egress)** line.
2. Open `agarmor.config.json` and set `"proxy"` under `"divert"` to your VPN client's local **HTTP** port (for example, `"proxy": "http://127.0.0.1:7890"` for Clash or `"http://127.0.0.1:10809"` for v2rayN), then restart the proxy (`start-proxy.cmd` or click **重启代理** in the sidebar panel).

### Q3: Antigravity updated to a brand-new version and `status` shows drift
- **If using Zero-Disk-Patch mode (`--zero-patch`)**: Updates work seamlessly! At most, run `node bin/agarmor.mjs ensure --apply` if you want `memembed` re-applied to the new `language_server` process.
- **If using Full Install mode**: Close Antigravity and re-run `install.cmd` / `./install.sh`. AGArmor's automatic re-anchoring engine (`autoAdapt`) will automatically adapt the latest profile if anchor coverage is `>= 90%`.

### Q4: Sidebar Panel (`无限N代`) does not appear in Antigravity
1. Confirm `~/.gemini/config/plugins/agarmor/plugin.json` exists (`node bin/agarmor.mjs verify --layer=plugin`).
2. Completely quit and restart Antigravity IDE so it scans `~/.gemini/config/plugins/`.

### Q5: Does AGArmor intercept BYOK (Bring Your Own API Key) requests?
In Antigravity Desktop `2.38+`, official BYOK requests connect directly from the client to the public Gemini Developer API without passing through `cloud_code_endpoint` / `CLOUD_CODE_URL`. Run `node bin/agarmor.mjs status`—if BYOK is detected, it will notify you. Remove the BYOK key if you want traffic routed through your Antigravity subscription and local `divert` proxy (for `agy` CLI, `GOOGLE_GEMINI_BASE_URL` routes API-key traffic through `divert` automatically).

---

## 11. Complete Uninstallation & Rollback

You can return Antigravity to 100% stock factory state at any time:

- **Windows**: Double-click **`uninstall.cmd`** (or run `powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1`).
- **macOS**: Run `./uninstall.sh`.
- **Linux**: Run `./uninstall-linux.sh`.
- **Cross-Platform CLI**:
  ```bash
  # Close Antigravity first, then:
  node bin/agarmor.mjs uninstall --apply
  ```

This restores original binaries & `app.asar` from the SHA-256 vault, unfreezes `app-update.yml`, removes the sidebar plugin, cleans `CLOUD_CODE_URL` & shell rc blocks, restores your pre-existing `AGENTS.md` / `hooks.json` / `config.json`, stops the local proxy, removes login autostart entries, and re-signs the macOS `.app` bundle.
