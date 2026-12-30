// 本机实时遥测 HUD（零外部依赖，纯原生 Node http + 离线 HTML/CSS/JS）
import { createServer } from 'node:http'

export function renderHudHtml({ statsUrl = '/__agarmor_stats', resetUrl = '/__agarmor_shield_reset' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AgArmor Live HUD</title>
<style>
  :root { --bg:#0b0f14; --panel:#121821; --line:#1f2a38; --fg:#e6edf3; --muted:#8b949e; --ok:#2ea043; --warn:#d29922; --bad:#f85149; --accent:#58a6ff; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; padding:20px; }
  .wrap { max-width:1180px; margin:0 auto; }
  header { display:flex; align-items:center; justify-content:space-between; gap:12px; border-bottom:1px solid var(--line); padding-bottom:14px; margin-bottom:16px; flex-wrap:wrap; }
  h1 { margin:0; font-size:16px; letter-spacing:0.5px; }
  .sub { color:var(--muted); font-size:12px; }
  .pill { display:inline-flex; align-items:center; gap:8px; padding:4px 10px; border-radius:4px; font-weight:700; border:1px solid var(--line); }
  .pill.armed { color:var(--ok); border-color:var(--ok); background:rgba(46,160,67,.12); }
  .pill.cooling { color:var(--bad); border-color:var(--bad); background:rgba(248,81,73,.14); }
  button { background:#1c2532; color:var(--fg); border:1px solid var(--line); border-radius:4px; padding:5px 10px; font:inherit; cursor:pointer; }
  button:hover { border-color:var(--accent); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(175px,1fr)); gap:10px; margin-bottom:16px; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:12px; }
  .k { color:var(--muted); font-size:11px; text-transform:uppercase; }
  .v { font-size:20px; font-weight:700; margin-top:4px; }
  .chips { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
  .chip { background:var(--panel); border:1px solid var(--line); padding:4px 8px; border-radius:4px; font-size:12px; }
  table { width:100%; border-collapse:collapse; background:var(--panel); border:1px solid var(--line); border-radius:6px; overflow:hidden; }
  th, td { text-align:left; padding:7px 10px; border-bottom:1px solid var(--line); font-size:12px; }
  th { color:var(--muted); font-weight:600; background:#0f141c; }
  .v-pass,.v-stream,.v-tool { color:var(--ok); }
  .v-refusal { color:var(--warn); }
  .v-blocked,.v-cloud-filter,.v-prohibited,.v-rate-limit,.v-error { color:var(--bad); }
  .v-aborted { color:var(--muted); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>AGARMOR // LIVE TELEMETRY HUD <span class="sub" style="font-weight:400">· 无限N代 · <a href="https://openorigin.link/" target="_blank" rel="noopener noreferrer" style="color:var(--accent);text-decoration:none">O站 openorigin.link</a></span></h1>
      <div class="sub" id="meta">连接中...</div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
      <span id="shield" class="pill armed">SHIELD ARMED</span>
      <button id="copyBtn" type="button">复制诊断摘要</button>
      <button id="resetBtn" type="button">Reset Shield</button>
    </div>
  </header>

  <section class="grid">
    <div class="card"><div class="k">Total Requests</div><div class="v" id="cTotal">0</div></div>
    <div class="card"><div class="k">Retry Multiplier</div><div class="v" id="cRetry">1.00x</div></div>
    <div class="card"><div class="k">Avg Latency</div><div class="v" id="cLat">0 ms</div></div>
    <div class="card"><div class="k">Blocked / Refused</div><div class="v" id="cBad">0 / 0</div></div>
    <div class="card"><div class="k">Shield Suppressed</div><div class="v" id="cSup">0</div></div>
    <div class="card"><div class="k">Anti-Snipe / Decontam</div><div class="v" id="cAnti">0 / 0</div></div>
    <div class="card"><div class="k">Tokens (In/Think/Out · Cache)</div><div class="v" id="cTok" style="font-size:14px">0 / 0 / 0</div></div>
    <div class="card"><div class="k">Heal / Egress Fallback</div><div class="v" id="cFix">0 / 0</div></div>
  </section>

  <section class="chips" id="chips"></section>

  <table>
    <thead>
      <tr><th>Time</th><th>Model</th><th>Frame</th><th>Lane</th><th>Status</th><th>Verdict</th><th>Latency</th><th>Tries</th></tr>
    </thead>
    <tbody id="rows"><tr><td colspan="8" style="color:var(--muted)">暂无请求记录</td></tr></tbody>
  </table>
</div>
<script>
const STATS = ${JSON.stringify(statsUrl)};
const RESET = ${JSON.stringify(resetUrl)};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let lastData = null;
async function refresh() {
  try {
    const r = await fetch(STATS, { cache: 'no-store' });
    const d = await r.json();
    lastData = d;
    $('meta').textContent = 'mode=' + (d.mode || '-') + '  egress=' + (d.egress || '-') + '  window=' + d.windowSevereCount + '/' + d.windowThreshold;
    const sh = $('shield');
    if (d.state === 'COOLING') {
      sh.className = 'pill cooling';
      sh.textContent = 'SHIELD COOLING (' + Math.ceil((d.coolingRemainingMs || 0) / 1000) + 's)';
    } else {
      sh.className = 'pill armed';
      sh.textContent = 'SHIELD ARMED';
    }
    const c = d.counters || {};
    $('cTotal').textContent = String(c.total || 0);
    $('cRetry').textContent = Number(d.retryMultiplier || 1).toFixed(2) + 'x';
    $('cLat').textContent = (d.avgLatencyMs || 0) + ' ms';
    $('cBad').textContent = (c.blocked || 0) + ' / ' + (c.refusal || 0);
    $('cSup').textContent = String(c.shieldSuppressed || 0);
    $('cAnti').textContent = (c.blockRecoveries || 0) + ' / ' + (c.decontaminatedFields || 0) + (c.lastToxicity ? ' (tox:' + c.lastToxicity + ')' : '');
    const tok = c.tokens || {};
    const fmtK = (n) => { const v = Number(n || 0); return v >= 1000000 ? (v / 1000000).toFixed(2) + 'M' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v); };
    const cachePct = tok.prompt > 0 ? Math.round((Number(tok.cached || 0) / Number(tok.prompt)) * 100) : 0;
    $('cTok').textContent = fmtK(tok.prompt) + ' / ' + fmtK(tok.thoughts) + ' / ' + fmtK(tok.candidates) + (tok.prompt > 0 ? ' · Cache ' + cachePct + '%' : '');
    $('cFix').textContent = (c.healRetries || 0) + ' / ' + (c.egressFallbacks || 0);
    const chips = [];
    for (const [k, v] of Object.entries(d.byFrame || {})) chips.push('<span class="chip">frame:' + esc(k) + ' = ' + v + '</span>');
    for (const [k, v] of Object.entries(d.byModel || {})) chips.push('<span class="chip">model:' + esc(k) + ' = ' + v + '</span>');
    $('chips').innerHTML = chips.join('');
    const evs = d.recentEvents || [];
    $('rows').innerHTML = evs.length ? evs.map((e) => {
      const t = new Date(e.at).toTimeString().slice(0, 8);
      return '<tr><td>' + t + '</td><td>' + esc(e.model) + '</td><td>' + esc(e.frame) + '</td><td>' + esc(e.lane) + '</td><td>' + esc(e.status) + '</td><td class="v-' + esc(e.verdict) + '">' + esc(e.verdict) + '</td><td>' + esc(e.ms) + 'ms</td><td>' + esc(e.attempts) + '</td></tr>';
    }).join('') : '<tr><td colspan="8" style="color:var(--muted)">暂无请求记录</td></tr>';
  } catch (e) {
    $('meta').textContent = '无法连接本地 divert 代理：' + (e && e.message || e);
  }
}
$('resetBtn').onclick = async () => { try { await fetch(RESET, { method: 'POST' }); refresh(); } catch {} };
$('copyBtn').onclick = async () => {
  if (!lastData) return;
  const c = lastData.counters || {};
  const tok = c.tokens || {};
  const cachePct = tok.prompt > 0 ? ((Number(tok.cached || 0) / Number(tok.prompt)) * 100).toFixed(1) + '%' : '0%';
  const summary = [
    'AgArmor Telemetry Summary (无限N代 / openorigin.link)',
    'mode=' + (lastData.mode || '-') + '  egress=' + (lastData.egress || '-') + '  shield=' + (lastData.state || '-'),
    'requests=' + (c.total || 0) + '  retry=' + Number(lastData.retryMultiplier || 1).toFixed(2) + 'x  lastStatus=' + (c.lastStatus || '-') + '  blocked=' + (c.blocked || 0) + '  refusal=' + (c.refusal || 0) + '  rateLimit=' + (c.rateLimit || 0),
    'tokens: prompt=' + (tok.prompt || 0) + ' thoughts=' + (tok.thoughts || 0) + ' candidates=' + (tok.candidates || 0) + ' cached=' + (tok.cached || 0) + ' (cacheHit=' + cachePct + ')',
    'frames=' + JSON.stringify(lastData.byFrame || {}) + '  models=' + JSON.stringify(lastData.byModel || {}),
  ].join('\\n');
  try {
    await navigator.clipboard.writeText(summary);
    $('copyBtn').textContent = '已复制 ✓';
    setTimeout(() => { $('copyBtn').textContent = '复制诊断摘要'; }, 1800);
  } catch {
    window.prompt('复制下面诊断摘要（不含聊天内容与密钥）：', summary);
  }
};
refresh();
setInterval(refresh, 2000);
</script>
</body>
</html>`
}

/** 独立 HUD 服务：监听 127.0.0.1:<hudPort>，把 stats/reset 转发给本机 divert 代理 */
export function createHudServer({ divertPort = 50100 } = {}) {
  const base = `http://127.0.0.1:${Number(divertPort) || 50100}`
  const html = renderHudHtml({ statsUrl: '/api/stats', resetUrl: '/api/shield/reset' })
  const server = createServer(async (req, res) => {
    try {
      const url = (req.url || '/').split('?')[0]
      if (url === '/' || url === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(html)
      }
      if (url === '/api/stats') {
        const up = await fetch(`${base}/__agarmor_stats`, { signal: AbortSignal.timeout(3000) })
        const body = await up.text()
        res.writeHead(up.status, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(body)
      }
      if (url === '/api/shield/reset' && req.method === 'POST') {
        const up = await fetch(`${base}/__agarmor_shield_reset`, { method: 'POST', signal: AbortSignal.timeout(3000) })
        const body = await up.text()
        res.writeHead(up.status, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(body)
      }
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('not found')
    } catch (e) {
      res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: e?.message || String(e) }))
    }
  })
  return { server, close: () => new Promise((r) => { try { server.closeAllConnections?.() } catch {} ; server.close(r) }) }
}
