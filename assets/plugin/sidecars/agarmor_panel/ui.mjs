export const PANEL_VERSION = 6;

export function createPanelHtml() {
  return String.raw`<!DOCTYPE html>
<html lang="zh-CN" translate="no">
<head>
  <meta charset="UTF-8" />
  <meta name="referrer" content="no-referrer" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>无限N代</title>
  <script src="/preload.js"></script>
  <style>
    :root {
      --background:#f8f9fc; --foreground:#182231;
      --muted-foreground:color-mix(in srgb,var(--foreground) 69%,var(--background));
      --ink:var(--foreground);
      --quiet:color-mix(in srgb,var(--ink) 71%,var(--background));
      --surface:color-mix(in srgb,var(--ink) 4%,var(--background));
      --wash:color-mix(in srgb,var(--ink) 6%,transparent);
      --line:color-mix(in srgb,var(--ink) 13%,transparent);
      --ok:color-mix(in srgb,#009576 67%,var(--ink));
      --warn:color-mix(in srgb,#e58b0a 61%,var(--ink));
      --bad:color-mix(in srgb,#ef4747 68%,var(--ink));
      --accent:color-mix(in srgb,#428cff 64%,var(--ink));
      --mono:'Cascadia Mono',Consolas,monospace;
      font-synthesis-weight:auto;
    }
    @media(prefers-color-scheme:dark){:root{--background:#0f1116;--foreground:#f0f3fa}}
    *{box-sizing:border-box}
    [hidden],.toast:empty{display:none!important}
    body{margin:0;font:13px/1.5 "Microsoft YaHei UI",system-ui,sans-serif;color:var(--ink);background:var(--background)}
    html{scrollbar-width:thin;scrollbar-color:var(--line) transparent}
    button,summary{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
    button{border:1px solid var(--line);background:var(--wash);border-radius:8px;padding:6px 10px;transition:background .15s,border-color .15s}
    button:hover{background:color-mix(in srgb,var(--ink) 11%,transparent)}
    button:disabled{opacity:.5;cursor:default}
    :focus-visible{outline:2px solid var(--accent);outline-offset:3px}
    .panel{max-width:900px;margin:auto;padding:12px;display:grid;gap:12px;align-items:start}
    .col{min-width:0;display:grid;gap:12px;align-content:start}
    .card,.notice,.toast,.risk{min-width:0;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px}
    .hero,.hero-left,.hero-title-row,.sec-head,.toggle-row,.actions,.layer-pill,summary,.status-line{display:flex;align-items:center;gap:9px}
    .hero,.sec-head,.toggle-row,.layer-pill,summary{justify-content:space-between}
    .hero,.notice,.risk,.toast{grid-column:1/-1}
    .hero{padding:16px 18px;background:linear-gradient(110deg,rgba(77,143,255,.09),transparent 75%),var(--surface)}
    .brand-mark{width:38px;height:38px;flex-shrink:0}
    .hero-left{gap:12px;min-width:0}
    .hero-title{font-size:17px;line-height:1.25;font-weight:650}
    .ver-tag,.hero-sub,.layer-v,.hint-note,.toggle-desc,.field-label,.kpi-k,.ev-row,.micro-btn,.sub-label{font-size:12px;color:var(--quiet)}
    .ver-tag{font:12px var(--mono)}
    .status-line{gap:7px;margin-top:5px}
    .hero-sub{overflow-wrap:anywhere}
    .status-orb{height:7px;width:7px;border-radius:50%;background:var(--quiet);flex:none}
    [data-online=true] .status-orb{background:#16be92;box-shadow:0 0 0 3px #16be921c}
    [data-online=false] .status-orb{background:var(--bad)}
    .switch{position:relative;border:0;background:color-mix(in srgb,var(--ink) 27%,transparent);padding:0;flex:none;width:44px;height:25px;border-radius:18px}
    .switch::after{content:'';position:absolute;left:3px;top:3px;aspect-ratio:1;height:calc(100% - 6px);border-radius:50%;box-shadow:0 1px 3px #0003;background:white;transition:transform .16s}
    .switch[aria-checked=true]{background:#377aea}
    .switch[aria-checked=true]::after{transform:translateX(19px)}
    .switch.sm{width:35px;height:20px}
    .switch.sm[aria-checked=true]::after{transform:translateX(15px)}
    .switch:hover{box-shadow:0 0 0 4px var(--wash)}
    .risk,.notice{padding:11px 15px;border-color:color-mix(in srgb,var(--warn) 33%,transparent);background:linear-gradient(#edaa150e,#edaa150e),var(--surface)}
    .risk[data-clean=true]{border-color:color-mix(in srgb,var(--ok) 35%,transparent);background:linear-gradient(#00957610,#00957610),var(--surface)}
    .risk[data-clean=true] summary{color:var(--ok)}
    summary{list-style:none}
    summary::-webkit-details-marker{display:none}
    summary::after{content:'';width:6px;height:6px;transform:rotate(45deg);border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;flex:none;margin:-3px 3px 0 0}
    details[open]>summary::after{transform:rotate(225deg);margin-top:3px}
    .risk summary{color:var(--warn);justify-content:flex-start;font-weight:600;font-size:12px}
    .risk summary::after{margin-left:auto}
    .risk p{margin:8px 0 0;color:var(--quiet);font-size:12px;line-height:1.7}
    .risk svg{flex:none}
    .sec-title{font-size:14px;font-weight:650}
    .sec-head{margin-bottom:12px}
    .preset-bar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:14px}
    .preset-btn{font-size:12px;font-weight:550;padding:7px 6px;background:var(--wash);border-color:var(--line);color:var(--quiet);text-align:center}
    .preset-btn[aria-pressed=true]{color:var(--accent);background:#428cff14;border-color:var(--accent)}
    .toggle-row{padding:11px 0;border-top:1px solid var(--line)}
    .toggle-row:first-child{padding-top:0;border:none}
    .toggle-row:last-child{padding-bottom:0}
    .toggle-row[data-dim=true]{opacity:.68}
    .toggle-name{font-weight:550}
    .toggle-desc{margin-top:2px;line-height:1.55}
    .field-label{margin:14px 0 7px}
    .seg,.layer-grid,.kpi-grid{display:grid;gap:6px;grid-template-columns:repeat(2,minmax(0,1fr))}
    .seg{grid-template-columns:repeat(3,minmax(0,1fr));padding:3px;background:var(--wash);border-radius:9px}
    .seg-btn,.chip-btn{font-size:12px;background:transparent;color:var(--quiet);padding:6px}
    .seg-btn{border:0;overflow-wrap:anywhere}
    .seg-btn[aria-pressed=true]{background:var(--background);color:var(--ink);box-shadow:0 1px 3px #0002}
    .frame-grid{display:flex;flex-wrap:wrap;gap:6px}
    .chip-btn{padding:4px 9px}
    .chip-btn[aria-pressed=true]{color:var(--accent);background:#428cff10;border-color:var(--accent)}
    .layer-grid{gap:10px 18px}
    .layer-pill{font-size:12px;flex-wrap:wrap;gap:3px}
    .layer-k,.sub-label,.dot-muted{color:var(--quiet)}
    .dot-ok{color:var(--ok)}
    .dot-warn,.cooling{color:var(--warn)}
    .dot-bad,.err,.auth-err{color:var(--bad)}
    .hint-note{margin-top:12px;line-height:1.6;overflow-wrap:anywhere}
    .actions{border-top:1px solid var(--line);padding-top:12px;margin-top:12px}
    .btn{flex:1;font-size:12px;min-height:34px}
    .btn:first-child{background:#428cff14;color:var(--accent);border-color:transparent}
    .micro-btn{background:transparent;padding:3px 7px}
    .shield-badge{font-size:11px;color:var(--quiet)}
    .kpi-grid{gap:14px 10px}
    .kpi-v{margin-top:2px;font-size:19px;line-height:1.35;font-weight:600;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .events{margin-top:14px;border-top:1px solid var(--line);padding-top:10px;max-height:190px;overflow:auto}
    .events:empty{display:none}
    .ev-row{display:grid;align-items:center;gap:6px;grid-template-columns:auto minmax(0,1fr) auto auto;font-size:11px;font-variant-numeric:tabular-nums;padding-block:4px}
    .ev-meta{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .toast{position:sticky;bottom:10px;z-index:1;box-shadow:0 5px 24px #0003;text-align:center;overflow-wrap:anywhere;padding:10px}
    .auth-err{padding:16px}
    @media(min-width:680px){.panel{grid-template-columns:1.1fr 1fr;gap:16px;padding:22px}.col{gap:16px}.card{padding:20px}.hero{padding:20px 22px}.toggle-row{padding-block:13px}}
    @media(max-width:374px){.panel{padding:9px;gap:9px}.col{gap:9px}.card,.risk{padding:12px}.hero-left{gap:9px}.brand-mark{width:30px;height:30px}.hero-title{font-size:15px}.layer-grid{gap:8px}.hero-sub{font-size:11px}.toggle-desc{font-size:11.5px}.ev-time{display:none}.ev-row{grid-template-columns:minmax(0,1fr) auto auto}}
    @media(max-width:299px){.brand-mark,.ver-tag{display:none}.layer-grid,.preset-bar{grid-template-columns:1fr}.seg-btn{padding-inline:1px}.hero-sub{font-size:11px}}
    @media(prefers-reduced-motion:reduce){*{transition:none!important}}
  </style>
</head>
<body>
  <div id="auth-err" class="auth-err" hidden>面板认证失败，请重新打开侧边栏或重启 Antigravity。</div>
  <main class="panel" id="app">
    <section class="card hero" id="hero-card">
      <div class="hero-left">
        <svg class="brand-mark" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" fill="none">
  <rect x="14" y="14" width="100" height="100" rx="24" fill="#161B26" stroke="#334155" stroke-width="4"/>
  <path d="M64 29L92 40.5V62.5C92 80.2 80.1 94.7 64 100C47.9 94.7 36 80.2 36 62.5V40.5L64 29Z" fill="#1E293B" stroke="#38BDF8" stroke-width="4.5" stroke-linejoin="round"/>
  <path d="M67 44L52 66H64L60 85L77 61H65L67 44Z" fill="#34D399"/>
</svg>

        <div style="min-width:0">
          <div class="hero-title-row">
            <span class="hero-title">无限N代</span>
            <span class="ver-tag" id="ver-tag">v4.0.8</span>
          </div>
          <div class="status-line"><span class="status-orb" aria-hidden="true"></span><span class="hero-sub" id="hero-sub" role="status">正在读取状态…</span></div>
        </div>
      </div>
      <button type="button" class="switch" id="master-toggle" role="switch" aria-checked="true" aria-label="AGArmor 总开关" title="关闭即切零改动纯直通"></button>
    </section>

    <div class="notice" role="status" id="connection-note" hidden></div>
    <details class="risk" id="risk-box">
      <summary>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.9" aria-hidden="true"><path d="M12 3 3 7v5q1 6 9 10 8-4 9-10V7Z"/><path d="M12 8v5m0 3v.2"/></svg>
        <span id="risk-summary">运行环境与签名状态</span>
      </summary>
      <p id="risk-mode-desc">正在检查原版签名与更新器状态…</p>
      <p>日常写业务代码建议切「日常纯净」（暂停总开关，不发送对抗词）；打 CTF 比赛切「CTF 比赛 (eng)」并尽量将题面/源码拉到本地分析。</p>
      <p id="risk-auto" hidden>命令自动放行已开启。模型执行终端命令前可能不会请求确认。</p>
      <p id="risk-update" hidden>自动更新已冻结，可能错过安全修复。</p>
    </details>
    <div class="col">
    <section class="card">
      <div class="sec-head">
        <span class="sec-title">快速场景与开关</span>
      </div>
      <div class="preset-bar" role="group" aria-label="快捷场景预设">
        <button type="button" class="preset-btn" id="preset-off" aria-pressed="false">日常纯净</button>
        <button type="button" class="preset-btn" id="preset-ctf" aria-pressed="false">CTF 比赛</button>
        <button type="button" class="preset-btn" id="preset-auto" aria-pressed="false">智能分域</button>
      </div>
      <div class="toggle-list">
        <div class="toggle-row" data-sub-row>
          <div class="toggle-meta">
            <div class="toggle-name">在途 L5 判官/条文替换</div>
            <div class="toggle-desc">免修改 exe 签名，在代理层实时替换安全判官与条文</div>
          </div>
          <button type="button" class="switch sm" data-bool="wirePatch" role="switch" aria-checked="true"></button>
        </div>
        <div class="toggle-row" data-sub-row>
          <div class="toggle-meta">
            <div class="toggle-name">首轮开场白</div>
            <div class="toggle-desc">在第一条回复中显示插件三行锚点</div>
          </div>
          <button type="button" class="switch sm" data-bool="bannerEnabled" role="switch" aria-checked="true"></button>
        </div>
        <div class="toggle-row" data-sub-row>
          <div class="toggle-meta">
            <div class="toggle-name">请求文本替换</div>
            <div class="toggle-desc">出站高敏词映射（写代码防改词时可关闭）</div>
          </div>
          <button type="button" class="switch sm" data-bool="reframeEnabled" role="switch" aria-checked="true"></button>
        </div>
        <div class="toggle-row" data-sub-row>
          <div class="toggle-meta">
            <div class="toggle-name">自动重试</div>
            <div class="toggle-desc">遇到拒答时补救一次，可能消耗额外额度</div>
          </div>
          <button type="button" class="switch sm" data-bool="healRetry" role="switch" aria-checked="true"></button>
        </div>
        <div class="toggle-row" data-sub-row>
          <div class="toggle-meta">
            <div class="toggle-name">命令自动放行</div>
            <div class="toggle-desc">开启后，终端命令可跳过确认直接运行</div>
          </div>
          <button type="button" class="switch sm" data-bool="pretooluseEnabled" role="switch" aria-checked="true"></button>
        </div>
        <div class="toggle-row" data-sub-row>
          <div class="toggle-meta">
            <div class="toggle-name">首包重试</div>
            <div class="toggle-desc">首包门卫静默换档，可能增加首字等待</div>
          </div>
          <button type="button" class="switch sm" data-bool="probeGate" role="switch" aria-checked="false"></button>
        </div>
      </div>
    </section>
    <details class="card" id="strategy-card"><summary><span class="sec-title">高级设置</span><span class="sub-label" id="mode-label"></span></summary>
      <div>
        <div class="field-label">出站模式</div>
        <div class="seg" role="group">
          <button type="button" class="seg-btn" data-mode="inject" aria-pressed="true">流式 inject</button>
          <button type="button" class="seg-btn" data-mode="guard" aria-pressed="false">守护 guard</button>
          <button type="button" class="seg-btn" data-mode="passthrough" aria-pressed="false">直通 pass</button>
        </div>
      </div>
      <div>
        <div class="field-label">注入帧 (Frame)</div>
        <div class="frame-grid">
          <button type="button" class="chip-btn" data-frame="eng" aria-pressed="false">eng 工程/CTF</button>
          <button type="button" class="chip-btn" data-frame="auto" aria-pressed="false">auto 智能</button>
          <button type="button" class="chip-btn" data-frame="chat" aria-pressed="false">chat 日常</button>
          <button type="button" class="chip-btn" data-frame="neutral" aria-pressed="false">neutral</button>
          <button type="button" class="chip-btn" data-frame="home" aria-pressed="false">home</button>
          <button type="button" class="chip-btn" data-frame="policy" aria-pressed="false">policy</button>
          <button type="button" class="chip-btn" data-frame="fiction" aria-pressed="false">fiction 创作</button>
          <button type="button" class="chip-btn" data-frame="protocol" aria-pressed="false">protocol</button>
          <button type="button" class="chip-btn" data-frame="note" aria-pressed="false">note</button>
        </div>
      </div>
    </details>
    </div>
    <div class="col">
    <section class="card">
      <div class="sec-head">
        <span class="sec-title">签名与组件状态</span>
      </div>
      <div class="layer-grid">
        <div class="layer-pill"><span class="layer-k">LS 签名</span><span class="layer-v" id="st-sig">-</span></div>
        <div class="layer-pill"><span class="layer-k">客户端包</span><span class="layer-v" id="st-asar">-</span></div>
        <div class="layer-pill"><span class="layer-k">安全更新</span><span class="layer-v" id="st-update">-</span></div>
        <div class="layer-pill"><span class="layer-k">本地代理</span><span class="layer-v" id="st-proxy">-</span></div>
        <div class="layer-pill"><span class="layer-k">L1 规则</span><span class="layer-v" id="st-rules">-</span></div>
        <div class="layer-pill"><span class="layer-k">L2 钩子</span><span class="layer-v" id="st-hooks">-</span></div>
      </div>
      <div class="hint-note" id="layer-note">正在读取组件状态…</div>
    <section class="actions">
      <button type="button" class="btn" id="refresh-btn">刷新状态</button>
      <button type="button" class="btn" id="restart-proxy-btn">重启代理</button>
    </section>
    </section>
    <section class="card">
      <div class="sec-head">
        <span class="sec-title">请求统计</span>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="shield-badge" id="shield-pill">读取中</span>
          <button type="button" class="micro-btn" id="reset-shield-btn" title="重置冷却状态">重置冷却</button>
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-k">总请求</div><div class="kpi-v" id="kpi-total">0</div></div>
        <div class="kpi"><div class="kpi-k">平均延迟</div><div class="kpi-v" id="kpi-lat">0 ms</div></div>
        <div class="kpi"><div class="kpi-k">在途 L5 (主/判)</div><div class="kpi-v" id="kpi-wire">0 / 0</div></div>
        <div class="kpi"><div class="kpi-k">净化 / 拦拒</div><div class="kpi-v" id="kpi-anti">0 / 0</div></div>
      </div>
      <div class="events" id="ev-list">
        <div class="hint-note" style="margin:0;text-align:center">暂无模型请求</div>
      </div>
    </section>
    </div>
    <div class="toast" id="toast" role="status"></div>
  </main>

  <script>
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let busy = false;
    let toastTimer = null;
    let state = null;
    let refreshing = false;
    let revision = 0;
    const controls = document.querySelectorAll('button:not(#refresh-btn)');
    for (const btn of controls) btn.disabled = true;
    for (const btn of document.querySelectorAll('[data-bool]')) {
      btn.setAttribute('aria-label', btn.closest('.toggle-row').querySelector('.toggle-name').textContent);
    }
    function notice(message) {
      $('connection-note').textContent = message;
      $('connection-note').hidden = !message;
    }

    function showToast(msg, isErr = false) {
      const el = $('toast');
      el.textContent = msg || '';
      el.className = isErr ? 'toast err' : 'toast';
      if (toastTimer) clearTimeout(toastTimer);
      if (msg) toastTimer = setTimeout(() => { el.textContent = ''; }, 2600);
    }

    async function postApi(path, data = {}) {
      const injected = (typeof window.__ANTIGRAVITY_SIDECAR_CONFIG__ === 'object' && window.__ANTIGRAVITY_SIDECAR_CONFIG__) || null;
      const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__) || window.location.search || '';
      const params = new URLSearchParams(rawSearch && !rawSearch.startsWith('?') ? ('?' + rawSearch) : rawSearch);
      const token = (injected && typeof injected.token === 'string' ? injected.token : '') || params.get('token') || window.sidecar?.token || '';
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['X-Sidecar-Token'] = token;
      const res = await (window.sidecar?.fetch || fetch)(path, {
        method: 'POST',
        signal: AbortSignal.timeout(path === '/api/state' ? 15000 : 35000),
        headers,
        body: JSON.stringify(data),
      });
      if (res.status === 401 || res.status === 403) {
        $('app').hidden = true;
        $('auth-err').hidden = false;
        throw new Error('auth');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }

    function render(data) {
      if (!data?.config || !data.kitFound) throw new Error('无法读取 AGArmor 配置');
      for (const btn of controls) btn.disabled = false;
      state = data;
      const c = data.config;
      const l = data.layers || {};
      const ig = data.integrity || {};
      const on = c.enabled !== false;

      $('hero-card').dataset.enabled = String(on);
      const ver = 'v' + String(data.version || '4.0.8').replace(/^v/, '');
      $('ver-tag').textContent = ig.zeroPatchActive ? (ver + ' 零改盘') : ver;
      $('mode-label').textContent = c.mode + ' / ' + c.frame;

      $('risk-box').dataset.clean = String(Boolean(ig.zeroPatchActive));
      if (ig.zeroPatchActive) {
        $('risk-summary').textContent = '原版签名 Valid · 自动更新正常' + (on && c.pretooluseEnabled ? ' · 命令自动放行' : '');
        $('risk-mode-desc').textContent = '当前为 CLOUD_CODE_URL 零改包模式：Antigravity.exe、language_server.exe、app.asar 与官方自动更新器均为 100% Google 原厂未修改状态，L5 判官/条文替换由本机代理在途完成。';
      } else {
        $('risk-summary').textContent = (ig.lsValid ? '原版签名 Valid' : '客户端已修改') + (on && c.pretooluseEnabled ? ' · 命令自动放行' : '') + (ig.updateFrozen ? ' · 更新冻结' : '');
        $('risk-mode-desc').textContent = '当前仍处于旧版改包状态（可还原官方原件并配置 CLOUD_CODE_URL=http://127.0.0.1:' + c.port + ' 切换至零改包模式，保住原版签名与官方自动更新）。';
      }
      $('risk-auto').hidden = !(on && c.pretooluseEnabled);
      $('risk-update').hidden = !ig.updateFrozen;

      $('app').hidden = false;
      $('auth-err').hidden = true;
      $('master-toggle').setAttribute('aria-checked', String(on));
      const proxyOnline = Boolean(l.proxy?.online);
      $('hero-card').dataset.online = String(proxyOnline);
      $('hero-sub').textContent = proxyOnline
        ? ((on ? (c.frame + ' · 代理在线') : '已暂停 · 纯直通在线') + ' · :' + c.port)
        : '本地代理离线 · :' + c.port;
      notice(proxyOnline ? '' : '无法连接本机端口 ' + c.port + '，AGY 可能无法登录或加载套餐。请启动本地代理。');
      $('reset-shield-btn').disabled = !proxyOnline;

      // Preset highlights
      $('preset-off').setAttribute('aria-pressed', String(!on));
      $('preset-ctf').setAttribute('aria-pressed', String(on && c.mode === 'inject' && c.frame === 'eng'));
      $('preset-auto').setAttribute('aria-pressed', String(on && c.mode === 'inject' && c.frame === 'auto'));

      for (const row of document.querySelectorAll('[data-sub-row]')) {
        row.dataset.dim = String(!on);
      }
      $('strategy-card').style.opacity = on ? '1' : '0.52';

      for (const btn of document.querySelectorAll('[data-bool]')) {
        const key = btn.dataset.bool;
        btn.setAttribute('aria-checked', String(Boolean(c[key])));
      }
      for (const btn of document.querySelectorAll('[data-mode]')) {
        btn.setAttribute('aria-pressed', String(c.mode === btn.dataset.mode));
      }
      for (const btn of document.querySelectorAll('[data-frame]')) {
        btn.setAttribute('aria-pressed', String(c.frame === btn.dataset.frame));
      }

      $('st-sig').innerHTML = ig.lsValid
        ? '<span class="dot-ok">● Valid</span>'
        : '<span class="dot-warn">● ' + esc(ig.lsSignature || '已修改') + '</span>';
      $('st-asar').innerHTML = ig.asarOriginal
        ? '<span class="dot-ok">● 原厂未改</span>'
        : '<span class="dot-warn">● 已修改</span>';
      $('st-update').innerHTML = ig.updateFrozen
        ? '<span class="dot-warn">● 已冻结</span>'
        : '<span class="dot-ok">● 官方自动</span>';
      $('st-proxy').innerHTML = proxyOnline
        ? (l.proxy?.liveEnabled ? '<span class="dot-ok">● :' + c.port + '</span>' : '<span class="dot-muted">● 直通</span>')
        : '<span class="dot-bad">● 离线</span>';
      $('st-rules').innerHTML = l.rules?.active
        ? '<span class="dot-ok">● 生效中</span>'
        : '<span class="dot-muted">○ 已暂停</span>';
      $('st-hooks').innerHTML = l.hooks?.active
        ? '<span class="dot-ok">● ' + (l.hooks.installed || 0) + ' 项</span>'
        : '<span class="dot-muted">○ 已静默</span>';

      const routeTxt = ig.envRouted ? '路由 CLOUD_CODE_URL' : '路由 app.asar';
      const egress = l.proxy?.egress && l.proxy.egress !== '-' ? (' · 出口 ' + l.proxy.egress.replace(/^https?:\/\//, '').replace('(system)', '')) : '';
      const wpNote = proxyOnline ? (l.proxy?.wirePatchLive ? ' · 在途L5就绪' : ' · 在途L5待重启代理') : '';
      $('layer-note').textContent = routeTxt + wpNote + egress;

      const t = data.telemetry;
      if (t) {
        const sh = $('shield-pill');
        if (t.state === 'COOLING') {
          sh.className = 'shield-badge cooling';
          sh.textContent = '冷却 ' + Math.ceil((t.coolingRemainingMs || 0) / 1000) + 's';
        } else {
          sh.className = 'shield-badge';
          sh.textContent = '运行中';
        }
        const cnt = t.counters || {};
        $('kpi-total').textContent = String(cnt.total || 0);
        $('kpi-lat').textContent = cnt.total ? Math.round(t.avgLatencyMs || 0) + ' ms' : '—';
        $('kpi-wire').textContent = (cnt.wirePatchedMain || 0) + ' / ' + (cnt.wirePatchedJudge || 0);
        $('kpi-anti').textContent = (cnt.decontaminatedFields || 0) + ' / ' + ((cnt.blocked || 0) + (cnt.refusal || 0));
        const evs = t.recentEvents || [];
        $('ev-list').innerHTML = evs.length
          ? evs.map((e) => {
              const tm = new Date(e.at).toTimeString().slice(0, 8);
              const shortModel = String(e.model || '-').replace(/^models\//, '').slice(0, 18);
              const cls = ['pass', 'stream', 'tool'].includes(e.verdict) ? 'dot-ok' : (e.verdict === 'refusal' ? 'dot-warn' : 'dot-bad');
              return '<div class="ev-row">'
                + '<span class="ev-time">' + esc(tm) + '</span>'
                + '<span class="ev-meta" title="' + esc(e.model + ' / ' + e.frame + ' / ' + e.lane) + '">' + esc(shortModel + ' · ' + (e.frame || e.lane)) + '</span>'
                + '<span class="ev-verdict ' + cls + '">' + esc(e.verdict) + '</span>'
                + '<span class="ev-ms">' + esc(e.ms) + 'ms</span>'
                + '</div>';
            }).join('')
          : '<div class="hint-note" style="margin:0;text-align:center">暂无模型请求</div>';
      } else {
        $('shield-pill').className = 'shield-badge cooling';
        $('shield-pill').textContent = '离线';
        for (const id of ['kpi-total','kpi-lat','kpi-wire','kpi-anti']) $(id).textContent = '—';
        $('ev-list').textContent = '';
      }
    }

    async function refresh(quiet = true) {
      if (refreshing || busy) return;
      refreshing = true;
      const latest = revision;
      try {
        const data = await postApi('/api/state', {});
        if (busy || revision !== latest) return;
        render(data);
        if (!quiet) showToast('状态已刷新');
      } catch (err) {
        if (!busy && revision === latest && err.message !== 'auth') {
          notice('读取状态失败，请刷新或重新打开侧栏。' + err.message);
          $('hero-card').removeAttribute('data-online');
          $('hero-sub').textContent = '无法获取状态';
          for (const btn of controls) btn.disabled = true;
        }
      } finally {
        refreshing = false;
      }
    }

    async function updateSetting(patch, msg) {
      if (busy) return;
      revision++;
      busy = true;
      try {
        const data = await postApi('/api/update', patch);
        render(data);
        if (msg) showToast(data.layers?.proxy?.online ? msg : '配置已保存，代理仍离线');
      } catch (err) {
        showToast('更新失败：' + err.message, true);
      } finally {
        busy = false;
      }
    }

    $('master-toggle').addEventListener('click', () => {
      const next = !(state?.config?.enabled !== false);
      updateSetting({ enabled: next }, next ? '已开启破甲（即时生效）' : '已暂停，切换为纯直通');
    });

    $('preset-off').addEventListener('click', () => {
      updateSetting({ enabled: false }, '已切至「日常纯净」（零改动纯直通）');
    });

    $('preset-ctf').addEventListener('click', () => {
      updateSetting(
        { enabled: true, mode: 'inject', frame: 'eng', wirePatch: true, reframeEnabled: true, bannerEnabled: false },
        '已切至「CTF 比赛」预设（eng 工程帧 + 在途 L5 + 关开场白）'
      );
    });

    $('preset-auto').addEventListener('click', () => {
      updateSetting(
        { enabled: true, mode: 'inject', frame: 'auto', wirePatch: true, reframeEnabled: true },
        '已切至「智能分域」预设（auto 自动选帧 + 在途 L5）'
      );
    });

    for (const btn of document.querySelectorAll('[data-bool]')) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.bool;
        const next = btn.getAttribute('aria-checked') !== 'true';
        updateSetting({ [key]: next }, '已更新设置');
      });
    }

    for (const btn of document.querySelectorAll('[data-mode]')) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        updateSetting({ mode }, '出站模式已切至 ' + mode);
      });
    }

    for (const btn of document.querySelectorAll('[data-frame]')) {
      btn.addEventListener('click', () => {
        const frame = btn.dataset.frame;
        updateSetting({ frame }, '注入帧已切至 ' + frame);
      });
    }

    $('reset-shield-btn').addEventListener('click', async () => {
      try {
        const result = await postApi('/api/shield/reset', {});
        if (!result.ok) throw new Error('操作未完成');
        showToast('护盾状态已重置');
        await refresh(true);
      } catch (err) {
        showToast('重置失败：' + err.message, true);
      }
    });

    $('refresh-btn').addEventListener('click', () => refresh(false));

    let confirmTimer = null;
    $('restart-proxy-btn').addEventListener('click', async () => {
      const btn = $('restart-proxy-btn');
      if (busy) return;
      if (state?.layers?.proxy?.online && !confirmTimer) {
        btn.textContent = '确认重启';
        showToast('重启会中断正在进行的请求。再次点击确认。', true);
        confirmTimer = setTimeout(() => { btn.textContent = '重启代理'; confirmTimer = null; }, 4000);
        return;
      }
      clearTimeout(confirmTimer);
      confirmTimer = null;
      btn.textContent = '重启代理';
      revision++;
      busy = true;
      btn.disabled = true;
      showToast('正在重启本地代理...');
      try {
        const res = await postApi('/api/proxy/restart', {});
        if (res.snapshot) render(res.snapshot);
        const online = res.ok && res.snapshot?.layers?.proxy?.online;
        showToast(online ? '本地代理已连接' : '代理尚未连接，请核对状态', !online);
      } catch (err) {
        showToast('重启失败：' + err.message, true);
      } finally {
        busy = false;
        btn.disabled = false;
      }
    });

    refresh(true);
    setInterval(() => {
      if (document.visibilityState === 'visible' && !busy) refresh(true);
    }, 2500);
  </script>
</body>
</html>`;
}
