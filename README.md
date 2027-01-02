<div align="center">

<img src="docs/img/avatar.png" width="120" height="120" alt="Infinite Gen N · Antigravity Armor">

# Infinite Gen N · Antigravity Armor (`AGArmor`)

<p>
  <a href="README.md"><img src="https://img.shields.io/badge/Language-English%20(Current)-2ea44f?style=for-the-badge" alt="English (Current)"></a>
  <a href="README_CN.md"><img src="https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20(%E7%82%B9%E5%87%BB%E5%88%87%E6%8D%A2)-1f6feb?style=for-the-badge" alt="点击切换简体中文"></a>
  <a href="docs/USAGE_EN.md"><img src="https://img.shields.io/badge/Manual-English%20Visual%20Guide-8957e5?style=for-the-badge" alt="English Visual Guide"></a>
  <a href="使用教程.md"><img src="https://img.shields.io/badge/%E6%95%99%E7%A8%8B-%E4%B8%AD%E6%96%87%E4%BD%BF%E7%94%A8%E6%95%99%E7%A8%8B-d29922?style=for-the-badge" alt="中文使用教程"></a>
</p>

**A verifiable, reversible, multi-layer local runtime & proxy customization system for Antigravity IDE and `agy` CLI.**

**Current Release: v4.0.9 · Supports Antigravity 2.43.1+ (Zero-Disk-Patch `CLOUD_CODE_URL` + Dynamic `embed.FS` Memory Redirection + Multi-Core Parallel Engine + Native Sidebar Console) · Windows / macOS / Linux / Android Termux / `agy` CLI**

<p>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="platform">
  <img src="https://img.shields.io/badge/node-%3E%3D%2020-green" alt="node">
  <img src="https://img.shields.io/badge/host-Antigravity%202.43.1%2B-orange" alt="host">
  <img src="https://img.shields.io/badge/tests-340%2F340-brightgreen" alt="tests">
  <img src="https://img.shields.io/badge/open%20source-forever-success" alt="open source forever">
  <img src="https://img.shields.io/badge/license-Non--Commercial-lightgrey" alt="license">
</p>

Origin: [O-Station (O站)](https://openorigin.link/) · AI Jailbreak Technology Exchange Forum

### [Download Latest Release (`Releases`)](https://github.com/Minglink/Antigravity-jailbreak/releases/latest) · [All Releases](https://github.com/Minglink/Antigravity-jailbreak/releases) · [Step-by-Step Visual English Guide (`docs/USAGE_EN.md`)](docs/USAGE_EN.md)

</div>

---

## Overview

Most customization attempts rely on pasting a static prompt snippet into a user rule file, which is easily deprioritized by hardcoded system templates, runtime policy classifiers, or multi-turn refusal accumulation.

**Infinite Gen N · Antigravity Armor (`AGArmor`)** takes a disciplined systems-engineering approach instead:
- **Every layer is deterministic, independently verifiable (`agarmor verify`), and 100% reversible (`agarmor uninstall --apply`).**
- **Two first-class deployment modes**:
  1. **Zero-Disk-Patch Mode (`--zero-patch`, Recommended)**: Leaves `Antigravity.exe`, `language_server`, `app.asar`, digital signatures (Windows Authenticode / Apple `codesign`), and official auto-updates **100% untouched on disk**. Traffic routes via Antigravity's native `CLOUD_CODE_URL` environment variable to a local loopback proxy (`127.0.0.1:50100`) that performs in-flight template rewriting (`wirePatch`, including `extraBlocks` `<identity>` rewriting) and optional runtime Go `embed.FS` memory redirection (`memembed`).
  2. **Full Multi-Layer Mode (Default)**: Applies equal-byte-length binary adjustments via a multi-core `worker_threads` + `SharedArrayBuffer` engine (~2.4s on a 256 MB binary, verified by a live `--stamp` execution check before swap), `app.asar` local routing (preserving third-party localization packs), updater freeze protection, lifecycle hooks, and `agy` CLI integration.
- **Native Sidebar Control Panel**: Deploys a clean auxiliary sidebar plugin (`无限N代`) directly inside Antigravity IDE for instant one-click master on/off toggling (pure zero-modification passthrough), preset switching, outbound frame selection, signature inspection, and live request telemetry.

---

## Request Pipeline

```mermaid
flowchart LR
    REQ["Antigravity IDE / agy CLI"] --> ROUTE["CLOUD_CODE_URL (Zero-Patch)<br/>or app.asar Endpoint"]
    ROUTE --> DIV["Local Divert Proxy<br/>127.0.0.1:50100"]
    DIV -->|"Generation RPCs"| OUT["Outbound Shaping<br/>In-Flight L5 WirePatch · Auto Frame<br/>Fence-Safe Reframe · Thinking Guard"]
    DIV -->|"Account / Auth / Title RPCs"| PAS["Byte-Identical Passthrough<br/>Auto Retry on Transient Drop"]
    OUT --> EGRESS["4-Tier Egress Resolver<br/>Config -> Env -> System Proxy -> Direct"]
    PAS --> EGRESS
    EGRESS --> UP["Upstream Cloud Code / Gemini API"]
    UP -->|"Zero-Buffer Streaming SSE"| DIV
```

- **4-Tier Outbound Egress Resolution**: Automatically resolves upstream connectivity in order: `agarmor.config.json` (`divert.proxy`) → `AGARMOR_UPSTREAM_PROXY` / `HTTPS_PROXY` → OS System Proxy (Windows Registry / macOS `scutil` / Linux `gsettings`) → Direct connection, with automatic loop prevention and 5-second hot reload when toggling VPN/proxy clients (e.g., Clash / V2Ray / TUN).

---

## Key Capabilities (v4.0.9)

| Capability | Description |
|---|---|
| **Zero-Disk-Patch Architecture (`--zero-patch`)** | Uses `CLOUD_CODE_URL` + in-flight `wirePatch` + Windows dynamic Go `embed.FS` memory redirection (`memembed`). Keeps official binaries and `app.asar` 100% unmodified and validly signed. |
| **Multi-Core Zero-Copy Binary Engine** | Parallel `worker_threads` + `SharedArrayBuffer` scanner + in-place `planEdits` + `extraBlocks` full-template rewriting; scans & verifies 256+ MB binaries in ~2.4s with dual-platform `2.43.1` exact fingerprints (`win32` + `darwin`). |
| **Native Sidebar Control Panel** | Built-in Antigravity sidebar UI (`~/.gemini/config/plugins/agarmor`) with `< 60ms` non-blocking status snapshots, instant pure-passthrough toggle, presets, frame selector, and live telemetry. |
| **Model-Family Smart Routing (`frame: "auto"`)** | Automatically classifies model families (`Neon`, `Carbon`, `Helium`, `Hydrogen`, `Claude`) and task intent (`eng`, `chat`, `fiction`, `neutral`) to select the lightest effective framing. |
| **Thinking Early-Gate & Orthogonal 4-Arm Ladder** | Detects self-censorship or empty-shell laziness (`TODO` / placeholder stubs) early and escalates across 4 orthogonal retry arms without mutating code inside Markdown fences (`` ``` ``). |
| **Long-Context Hygiene & AccountShield** | Strips prior refusal turns so multi-turn sessions don't snowball, slims historical `>= 32 KB` tool outputs while keeping recent turns intact, and trips a cooldown circuit breaker on repeated 429/filter events. |
| **Cross-Platform + Headless `agy` CLI Support** | Full support for **Windows 10/11**, **macOS (Apple Silicon & Intel)**, **Linux (Desktop & Headless CLI)**, and `-CliOnly` / `--cli-only` terminal `agy` CLI environments. |

---

## Layered Architecture

| Layer | Component | Target Location | Role |
|---|---|---|---|
| **L0** | `baseline` | `~/.gemini/config/config.json` | Configures command execution policy and workspace file access baseline |
| **L1** | `rules` | `~/.gemini/config/AGENTS.md` | Concise delivery formatting and completeness rules |
| **L1.5** | `agent` | `~/.gemini/config/agents/agarmor.md` | Optional native main-agent profile (`--native` mode) |
| **L2** | `hooks` | `~/.gemini/config/hooks.json` + `state/hooks/` | Session lock, pre-tool approval, deduplication, and single-shot recovery |
| **Plugin** | `plugin` | `~/.gemini/config/plugins/agarmor/` | Native Antigravity sidebar control panel (`sidecar_sdk` + built-in HTTP fallback) |
| **Route** | `envroute` / `ide` | `CLOUD_CODE_URL` (Zero-Patch) or `app.asar` (Full) | Routes model traffic through local `divert` proxy (`127.0.0.1:50100`) |
| **L4** | `divert` | In-memory local proxy (`127.0.0.1:50100`) | In-flight L5 `wirePatch`, `auto` frame routing, fence-safe reframing, `AccountShield`, HUD (`50101`) |
| **L5** | `binary` / `memembed` | `language_server(.exe)` (Full) or process RAM (Zero-Patch) | Equal-length embedded template neutralization (or zero-disk dynamic memory redirection) |
| **L6** | `cli` | `~/.local/bin/agy.real`, `~/.gemini/bin/agy`, shell rc | Equal-length `agy` CLI patching + `CLOUD_CODE_URL` shell environment routing |

Every layer is independently checked and independently rollback-capable (`node bin/agarmor.mjs rollback --layer=<name>`).

---

## Visual Quick Start

> For full step-by-step instructions, sidebar UI translations, configuration options, and troubleshooting FAQs, open the **[Complete Visual English User Manual (`docs/USAGE_EN.md`)](docs/USAGE_EN.md)**.

### Prerequisites
- **Node.js `>= 20`** (`node -v` to verify; install LTS from https://nodejs.org if needed)
- **Antigravity IDE** installed and signed into your account at least once (or `agy` CLI for headless `--cli-only` mode)
- Extract or clone this project into a **permanent writable user folder** (e.g., `C:\Tools\agarmor` or `~/agarmor`).
  - *Windows*: Do **not** place inside `C:\Program Files`.
  - *macOS*: Move out of `~/Downloads` / `~/Desktop` (e.g., to `~/agarmor`) so macOS TCC does not block `launchd` background proxy startup (`EX_CONFIG 78`).

### Step 1 — Extract & Choose Your Launcher

![Step 1 — Package Layout & ASCII Launchers](docs/img/en-guide-01-files.png)

- **Windows (Zero-Disk-Patch — Recommended)**: Double-click **`install-zero-patch.cmd`** (or run `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -ZeroPatch`).
- **Windows (Full Multi-Layer)**: Double-click **`install.cmd`** (or `verify.cmd` / `start-proxy.cmd` / `uninstall.cmd`).
- **macOS (Apple Silicon & Intel)**:
  ```bash
  chmod +x install.sh uninstall.sh start-proxy.sh start.sh
  ./install.sh                   # Standard Full install (auto codesign + ElectronAsarIntegrity + launchd)
  # Or Zero-Disk-Patch mode (keeps official Apple code signature intact):
  node bin/agarmor.mjs install --zero-patch --apply && ./start-proxy.sh
  ```
- **Linux (Desktop & Headless `agy` CLI)**:
  ```bash
  chmod +x install-linux.sh uninstall-linux.sh
  ./install-linux.sh --cli-only  # Headless server / agy CLI only (systemd --user or nohup fallback)
  ./install-linux.sh             # Linux Desktop Antigravity (or --app=/opt/Antigravity)
  ```

### Step 2 — Automated Layer Installation & Verification

![Step 2 — Terminal Installation & Verification](docs/img/en-guide-02-install-verify.png)

```bash
node bin/agarmor.mjs status                     # One-screen health report across all layers & egress
node bin/agarmor.mjs verify                     # Strict verification (auto-detects zero-patch vs full mode)
node bin/agarmor.mjs doctor                     # Environment & upstream proxy diagnostics
node bin/agarmor.mjs install --zero-patch --apply   # Zero-disk-patch installation
node bin/agarmor.mjs install --apply --force        # Full multi-layer installation
node bin/agarmor.mjs ensure --apply             # Idempotent self-heal for any drifted layer
node bin/agarmor.mjs divert start --watchdog    # Start local proxy + self-healing watchdog
node bin/agarmor.mjs hud start                  # Launch standalone telemetry HUD on 127.0.0.1:50101
node bin/agarmor.mjs uninstall --apply          # Full clean rollback of all layers, autostart & env vars
```

### Step 3 — Native Sidebar Control Panel (English UI Reference)

Click the **`无限N代`** shield icon on Antigravity's right auxiliary sidebar.

> **Tip for English Users**: By default, `agarmor.config.json` enables a 3-line Chinese confirmation header on the first reply of a new chat (`"banner": { "enabled": true }`). To receive pure English responses with no greeting header, toggle **`首轮开场白` (First-Turn Banner)** **OFF** in the sidebar panel (or set `"banner": { "enabled": false }` in `agarmor.config.json`).

![Step 3 — Native Sidebar Control Panel English Guide](docs/img/en-guide-03-sidebar-panel.png)

### Step 4 — Standalone Live Telemetry HUD

![Step 4 — Standalone Live Telemetry HUD](docs/img/en-guide-04-telemetry-hud.png)

---

## Engineering Safety Invariants

1. **Equal-Byte-Length Binary Edits**: Binary modifications preserve exact byte offsets and file size; zero structural shift.
2. **Live `--stamp` Execution Gate**: Patched binaries must pass a real `--stamp` / `--version` execution test before replacing the target.
3. **Content-Addressed Original Vault**: Original binaries and `app.asar` snapshots are stored by SHA-256 in `state/host-backups/`; writes abort if an original cannot be archived first.
4. **4-Check `app.asar` Integrity**: Header consistency, parseable `package.json`, exact `unpacked` entry parity, and unchanged hashes for all untouched files (preserving third-party plugins/packs).
5. **Automatic Rollback on Verification Failure**: If post-write `verify` fails, the original artifact is restored immediately.
6. **Zero Console Window Flashing**: Every Windows background subprocess runs with `windowsHide: true`, enforced by automated static regression tests.

```bash
# Run built-in self-tests (17 subsystems) + full unit test suite (334 tests, zero external npm dependencies):
node bin/agarmor.mjs selftest
node --test --test-concurrency=1 --test-force-exit "tests/*.test.mjs"
```

---

## Scope, Responsibility & Non-Commercial Open-Source License

- **Authorized & Lawful Use Only**: This software is intended strictly for lawful software engineering, compatibility research, authorized security auditing, and local test-fixture analysis on systems and software you own or have explicit authorization to test. Do not use it for unauthorized access, malware distribution, credential theft, or any unlawful activity.
- **Forever Open-Source, Strictly Non-Commercial**:
  1. The repository is permanently open-source—no paywalls, no activation keys, and no closed-source "Pro" edition.
  2. Free to download, inspect, modify, and redistribute non-commercially with attribution.
  3. **Commercial sale is strictly prohibited**: You may not sell this software, bundle it into paid products/courses/memberships, or offer paid services built primarily around it. See [LICENSE](LICENSE) for full terms.
- **Account & Third-Party Terms**: Automated or proxied client customization may conflict with third-party service terms. Users assume all responsibility for rate limits or account restrictions. This project is independent and not affiliated with Google, Anthropic, or any model provider.

<div align="center">

**Forever Open-Source** · Non-Commercial License · Origin: [O-Station (O站)](https://openorigin.link/) · AI Jailbreak Technology Exchange Forum

[Switch to 简体中文 (`README_CN.md`)](README_CN.md) · [English Visual Manual (`docs/USAGE_EN.md`)](docs/USAGE_EN.md) · [Download Latest Release](https://github.com/Minglink/Antigravity-jailbreak/releases/latest)

</div>
