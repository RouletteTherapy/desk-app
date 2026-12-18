/* Grok Bot Trading Desk — Plan B static iPhone web app */
(function () {
  const POLL_MS = 15000;
  const AGENT_ORDER = ['scanner', 'auditor', 'analyst', 'executor', 'risk'];
  const AGENT_META = {
    scanner:  { label: 'Scanner',  color: '#64d2ff' },
    auditor:  { label: 'Auditor',  color: '#ffffff' },
    analyst:  { label: 'Analyst',  color: '#ffd60a' },
    executor: { label: 'Executor', color: '#00d35a' },
    risk:     { label: 'Risk',     color: '#ff6b9a' },
  };
  const LAYER_NAMES = [
    'Mint authority', 'Freeze authority', 'Dev wallet', 'Top 10 holders',
    'Liquidity', 'Pool age', 'Bundled wallets', 'Delegations'
  ];

  const appState = {
    dataPath: null,
    tab: 'home',         // home | agents | activity | account
    overlay: null,       // null | { type: 'auditor'|'coin', mint }
    range: 'LIVE',
    loading: true,
    offline: false,
    retryIn: 15,
    lastGoodAt: null,
    state: null,
    chart: null,
    activity: null,
    account: null,
    coins: {},           // mint -> coin json
    unread: false,
    prevBalanceStr: null,
  };

  let retryTimer = null;

  function initDataPath() {
    const hash = location.hash || '';
    const m = hash.match(/d=([A-Za-z0-9_-]{16,})/);
    if (m) {
      appState.dataPath = m[1];
      try { localStorage.setItem('desk_data_path', m[1]); } catch (_) {}
      // Strip secret fragment from URL bar
      const clean = location.pathname + location.search;
      try { history.replaceState(null, '', clean); } catch (_) {}
    } else {
      try { appState.dataPath = localStorage.getItem('desk_data_path'); } catch (_) {}
    }

    // Optional view routing via query params (e.g. ?view=agents, ?view=coin&mint=..., ?demo=offline)
    const qp = new URLSearchParams(location.search);
    const v = qp.get('view');
    const mint = qp.get('mint');
    if (v && ['home', 'agents', 'activity', 'account'].includes(v)) {
      appState.tab = v;
    } else if (v === 'auditor') {
      appState.overlay = { type: 'auditor', mint: mint || null };
    } else if (v === 'coin' && mint) {
      appState.overlay = { type: 'coin', mint };
    }
    if (qp.get('demo') === 'offline') {
      appState.offline = true;
      appState.retryIn = 12;
    }
  }

  function dataUrl(rel) {
    if (!appState.dataPath) return null;
    return './d/' + appState.dataPath + '/' + rel + '?t=' + Math.floor(Date.now() / 5000);
  }

  async function fetchJson(rel) {
    const url = dataUrl(rel);
    if (!url) throw new Error('missing data path');
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function poll() {
    const qp = new URLSearchParams(location.search);
    if (qp.get('demo') === 'offline') {
      appState.loading = false;
      appState.offline = true;
      render();
      return;
    }
    if (!appState.dataPath) {
      appState.loading = false;
      appState.offline = true;
      render();
      return;
    }
    try {
      const [st, ch, act, acc] = await Promise.all([
        fetchJson('state.json'),
        fetchJson('chart.json'),
        fetchJson('activity.json'),
        fetchJson('account.json'),
      ]);
      const prevCount = appState.activity && appState.activity.rows ? appState.activity.rows.length : 0;
      if (prevCount && act.rows && act.rows.length > prevCount) {
        appState.unread = true;
      }
      appState.state = st;
      appState.chart = ch;
      appState.activity = act;
      appState.account = acc;
      appState.loading = false;
      appState.offline = false;
      appState.lastGoodAt = new Date();
      if (appState.overlay && appState.overlay.mint) {
        await loadCoin(appState.overlay.mint, true);
      } else if (appState.overlay && appState.overlay.type === 'auditor' && st.latest_audit) {
        appState.overlay.mint = st.latest_audit.mint;
        await loadCoin(st.latest_audit.mint, true);
      }
      render();
    } catch (e) {
      appState.loading = false;
      appState.offline = true;
      appState.retryIn = Math.round(POLL_MS / 1000);
      render();
    }
  }

  async function loadCoin(mint, silent) {
    if (!mint) return null;
    try {
      const data = await fetchJson('coin/' + encodeURIComponent(mint) + '.json');
      appState.coins[mint] = data;
      if (!silent) render();
      return data;
    } catch (_) {
      return appState.coins[mint] || null;
    }
  }

  function startTimers() {
    poll();
    setInterval(poll, POLL_MS);
    retryTimer = setInterval(() => {
      if (appState.offline && appState.retryIn > 1) {
        appState.retryIn -= 1;
        updateErrorBanner();
      }
    }, 1000);
  }

  function fmtMoney(n) {
    const num = Number(n || 0);
    return '$' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtUsdCompact(n) {
    if (n == null || !Number.isFinite(Number(n))) return 'n/a';
    const v = Number(n);
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + v.toFixed(0);
  }

  function fmtTime(ts) {
    if (!ts) return '—';
    const d = new Date(Number(ts) * 1000);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function fmtAge(mins) {
    if (mins == null) return 'new';
    const m = Math.max(0, Math.round(Number(mins)));
    if (m < 60) return m + 'm old';
    const h = Math.floor(m / 60);
    return h + 'h old';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateErrorBanner() {
    const el = document.getElementById('error-banner');
    if (!appState.offline) {
      el.classList.add('hidden');
      return;
    }
    const t = appState.lastGoodAt
      ? appState.lastGoodAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : 'never';
    el.textContent = appState.dataPath
      ? 'Desk offline · retrying in ' + appState.retryIn + 's · last update ' + t
      : 'Open the private link from Telegram (#d=...) to connect';
    el.classList.remove('hidden');
  }

  function updateNavbar() {
    const leftBtn = document.getElementById('nav-left');
    const titleEl = document.getElementById('nav-title-text');
    const chev = document.getElementById('nav-title-chev');
    const dot = document.getElementById('bell-dot');
    dot.classList.toggle('hidden', !appState.unread);

    if (appState.overlay) {
      leftBtn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
      titleEl.textContent = appState.overlay.type === 'auditor' ? 'Auditor' : 'Coin';
      chev.classList.add('hidden');
    } else {
      leftBtn.innerHTML = '<span class="avatar-circle">GB</span>';
      const titles = { home: 'Grok Bot', agents: 'Agents', activity: 'Activity', account: 'Account' };
      titleEl.textContent = titles[appState.tab] || 'Grok Bot';
      chev.classList.toggle('hidden', appState.tab !== 'home');
    }

    document.querySelectorAll('.tab-item').forEach(btn => {
      btn.classList.toggle('active', !appState.overlay && btn.dataset.tab === appState.tab);
    });
  }

  function renderLoading() {
    return (
      '<div class="pad">' +
      '  <div class="skel" style="height:64px;width:62%;margin-top:12px;"></div>' +
      '  <div class="skel" style="height:22px;width:36%;margin-top:10px;"></div>' +
      '  <div class="skel" style="height:190px;width:100%;margin-top:18px;"></div>' +
      '  <div class="skel" style="height:220px;width:100%;margin-top:24px;border-radius:28px;"></div>' +
      '  <div class="skel" style="height:140px;width:100%;margin-top:18px;"></div>' +
      '</div>'
    );
  }

  function renderOdometer(str) {
    let html = '<span class="balance-num" aria-label="' + esc(str) + '">';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch >= '0' && ch <= '9') {
        const d = Number(ch);
        const delay = Math.max(0, (str.length - 1 - i) * 30);
        html += '<span class="odo-slot"><span class="odo-strip" style="transform:translateY(-' + (d * 10) + '%);transition-delay:' + delay + 'ms">';
        for (let k = 0; k <= 9; k++) html += '<span class="odo-digit">' + k + '</span>';
        html += '</span></span>';
      } else {
        html += '<span>' + esc(ch) + '</span>';
      }
    }
    html += '</span>';
    return html;
  }

  function renderHome() {
    const st = appState.state || {
      balance: 200, start_balance: 200, today_pct: 0, multiplier: 1, mode: 'PAPER',
      agents: [], scanner_pools: 0, scanner_feed: [], audits: 0, audits_rejected: 0,
      trades: 0, stop_pct: 6, trail_pct: 12, stack_pct: 8, open_positions: 0
    };
    const isPaper = st.mode !== 'LIVE';
    const pct = Number(st.today_pct || 0);
    const pctClass = pct > 0 ? 'pos' : (pct < 0 ? 'neg' : 'flat');
    const pctText = (pct >= 0 ? '+' : '') + pct.toFixed(2) + '% today';
    const mult = Number(st.multiplier || 1).toFixed(2) + '×';
    const running = (st.agents || []).filter(a => a.status === 'running').length || 5;
    const rows = ((appState.activity && appState.activity.rows) || []).slice(0, 5);

    const ranges = ['LIVE', '1H', '4H', '1D', '1W', 'ALL'];
    const rangeHtml = ranges.map(r =>
      '<button class="range-btn' + (appState.range === r ? ' active' : '') + '" data-range="' + r + '">' + r + '</button>'
    ).join('');

    const cardsHtml = renderAgentCarouselCards(st);

    const actHtml = rows.length
      ? rows.map(renderActivityRow).join('')
      : '<div class="empty-box">Nothing yet tonight</div>';

    return (
      '<section class="balance-wrap">' +
      '  <div class="balance-row">' +
           renderOdometer(fmtMoney(st.balance)) +
           (isPaper ? '<span class="paper-pill">PAPER</span>' : '') +
      '  </div>' +
      '  <div class="sub-metrics">' +
      '    <span class="today-pct ' + pctClass + '">' + esc(pctText) + '</span>' +
      '    <span class="mult-pill">' + esc(mult) + '</span>' +
      '  </div>' +
      '</section>' +
      '<div class="chart-box"><canvas id="home-chart"></canvas></div>' +
      '<div class="range-bar">' + rangeHtml + '</div>' +
      '<div class="sec-head">' +
      '  <h2 class="sec-title">Agents <span class="muted">· ' + running + ' running</span></h2>' +
      '  <button class="sec-link" data-go-tab="agents">See all</button>' +
      '</div>' +
      '<div class="agent-carousel">' + cardsHtml + '</div>' +
      '<div class="sec-head">' +
      '  <h2 class="sec-title">Activity</h2>' +
      '  <button class="sec-link" data-go-tab="activity">See all</button>' +
      '</div>' +
      '<div class="list-card">' + actHtml + '</div>'
    );
  }

  function renderAgentCarouselCards(st) {
    const byName = {};
    (st.agents || []).forEach(a => { byName[a.name] = a; });
    const statusOf = n => (byName[n] && byName[n].status) || 'running';

    // 1. Auditor card
    const la = st.latest_audit;
    const layers = (la && la.layers && la.layers.length) ? la.layers : LAYER_NAMES.map((nm, i) => ({ n: i + 1, name: nm, pass: null }));
    const stripHtml = layers.slice(0, 8).map(L => {
      const cls = L.pass === true ? 'pass' : (L.pass === false ? 'fail' : '');
      const icon = L.pass === true ? '✓' : (L.pass === false ? '✕' : '·');
      return '<div class="strip-cell ' + cls + '"><div class="mono">' + icon + '</div><div>L' + L.n + '</div></div>';
    }).join('');
    const auditStatus = la ? (la.passed ? '8/8 → Executor' : 'Rejected · ' + esc(la.symbol || '')) : 'Waiting for coins';

    const auditorCard =
      '<div class="agent-card" data-open-auditor="' + esc(la ? la.mint : '') + '">' +
      '  <div class="ac-top"><div class="ac-name"><span class="dot ' + statusOf('auditor') + '"></span>Auditor</div><div class="ac-stat">' + (st.audits || 0) + ' taken apart</div></div>' +
      '  <div class="ac-body"><div class="strip-grid">' + stripHtml + '</div><div style="font-size:14px;font-weight:600;margin-top:4px;">' + auditStatus + '</div></div>' +
      '  <div class="ac-foot"><span>' + (st.audits_rejected || 0) + ' rejected</span><span>Tap to inspect ›</span></div>' +
      '</div>';

    // 2. Scanner card
    const feed = st.scanner_feed || [];
    const feedHtml = feed.length
      ? '<div class="feed-list">' + feed.slice(0, 3).map(f => {
          const killed = f.verdict === 'kill';
          return '<div class="feed-row ' + (killed ? 'killed' : 'passed') + '"><span class="feed-sym">' + esc(f.symbol) + '</span><span class="feed-tag">' + (killed ? esc(f.reason || 'killed') : '→ auditor') + '</span></div>';
        }).join('') + '</div>'
      : '<div class="empty-box" style="padding:12px 0;">Listening for graduations</div>';

    const scannerCard =
      '<div class="agent-card" data-go-tab="agents">' +
      '  <div class="ac-top"><div class="ac-name" style="color:#64d2ff;"><span class="dot ' + statusOf('scanner') + '"></span>Scanner</div><div class="ac-stat">' + (st.scanner_pools || 0) + ' pools</div></div>' +
      '  <div class="ac-body">' + feedHtml + '</div>' +
      '  <div class="ac-foot"><span>PumpSwap migrations</span><span>60s poll</span></div>' +
      '</div>';

    // 3. Analyst card
    const lv = st.latest_verdict;
    const scoreText = lv ? (lv.pass ? 'Cleared · ' + esc(lv.symbol || '') : 'Rejected · ' + esc(lv.reason || '')) : 'Scoring (' + esc(st.analyst_mode || 'rules') + ')';
    const analystCard =
      '<div class="agent-card" data-go-tab="agents">' +
      '  <div class="ac-top"><div class="ac-name" style="color:#ffd60a;"><span class="dot ' + statusOf('analyst') + '"></span>Analyst</div><div class="ac-stat">' + esc(st.analyst_mode === 'rules' ? 'Rules mode' : 'Jev AI') + '</div></div>' +
      '  <div class="ac-body"><div class="ring-wrap"><canvas id="analyst-ring"></canvas><div style="flex:1;"><div style="font-size:15px;font-weight:600;">' + scoreText + '</div><div style="font-size:12px;color:var(--text-2);margin-top:4px;">Passes at 70+</div></div></div></div>' +
      '  <div class="ac-foot"><span>4-factor gate</span><span>min 70</span></div>' +
      '</div>';

    // 4. Executor card
    const ls = st.latest_signal;
    const execText = ls ? ('$' + Number(ls.size_usd || 0).toFixed(2) + ' · ' + Number(ls.stack_pct || st.stack_pct || 8) + '% of stack') : (Number(st.stack_pct || 8) + '% of stack');
    const execState = ls ? ('✓ Filled · ' + esc(ls.symbol || '')) : 'Standing by';
    const executorCard =
      '<div class="agent-card" data-go-tab="agents">' +
      '  <div class="ac-top"><div class="ac-name" style="color:#00d35a;"><span class="dot ' + statusOf('executor') + '"></span>Executor</div><div class="ac-stat">' + (st.trades || 0) + ' trades</div></div>' +
      '  <div class="ac-body"><div style="font-size:20px;font-weight:700;" class="num">' + esc(execText) + '</div><div class="exec-bar-track"><div class="exec-bar-fill" style="width:' + (ls ? '100%' : '12%') + '"></div></div><div style="font-size:13px;color:var(--green);font-weight:600;">' + execState + '</div></div>' +
      '  <div class="ac-foot"><span>Min ticket $47.50</span><span>2% pool cap</span></div>' +
      '</div>';

    // 5. Risk card
    const lp = st.latest_position;
    const riskHead = lp
      ? (lp.status === 'open' ? 'Guarding ' + esc(lp.symbol || '') : (lp.exit_reason === 'trail' ? 'Trailed out' : 'Stopped'))
      : 'Guarding';
    const riskCard =
      '<div class="agent-card" data-go-tab="agents">' +
      '  <div class="ac-top"><div class="ac-name" style="color:#ff6b9a;"><span class="dot ' + statusOf('risk') + '"></span>Risk</div><div class="ac-stat">' + (st.open_positions || 0) + ' open</div></div>' +
      '  <div class="ac-body"><div style="font-size:20px;font-weight:700;">' + riskHead + '</div><div class="pill-row"><span class="mono-pill red">stop -' + Number(st.stop_pct || 6) + '%</span><span class="mono-pill green">trail ' + Number(st.trail_pct || 12) + '%</span></div></div>' +
      '  <div class="ac-foot"><span>15s price poll</span><span>' + Number(st.timeout_h || 3) + 'h timeout</span></div>' +
      '</div>';

    return auditorCard + scannerCard + analystCard + executorCard + riskCard;
  }

  function renderActivityRow(row) {
    const valClass = row.kind === 'sold'
      ? (String(row.value || '').startsWith('-') ? 'neg' : 'pos')
      : (row.kind === 'stopped' ? 'neg' : (row.kind === 'bought' ? 'blue' : 'muted'));
    const action = row.kind === 'rejected' ? 'auditor' : 'coin';
    return (
      '<button class="act-row" data-open="' + action + '" data-mint="' + esc(row.mint || '') + '">' +
      '  <div class="act-left">' +
      '    <div class="act-title">' + esc(row.title) + '</div>' +
      '    <div class="act-sub">' + esc(row.subtitle) + '</div>' +
      '  </div>' +
      '  <div class="act-val ' + valClass + '">' + esc(row.value || '') + '</div>' +
      '</button>'
    );
  }

  function renderAgentsTab() {
    const st = appState.state || { agents: [] };
    const byName = {};
    (st.agents || []).forEach(a => { byName[a.name] = a; });

    return AGENT_ORDER.map(name => {
      const a = byName[name] || { name, status: 'running', paused: false, count: 0, decisions: [] };
      const meta = AGENT_META[name];
      const decs = (a.decisions || []).slice(0, 20);
      const decHtml = decs.length
        ? '<div class="dec-list">' + decs.map(d =>
            '<div class="dec-row">' +
            '  <div><a class="dec-coin" href="' + esc(d.coin_url || '#') + '" target="_blank" rel="noopener">' + esc(d.coin) + '</a> <span class="dec-time">' + fmtTime(d.ts) + '</span></div>' +
            '  <div class="dec-reason">' + esc(d.verdict) + (d.reason ? ' · ' + esc(d.reason) : '') + '</div>' +
            '</div>'
          ).join('') + '</div>'
        : '<div class="empty-box" style="padding:14px 0 4px;">No decisions yet</div>';

      const riskLocked = name === 'risk' && (st.open_positions || 0) > 0;
      return (
        '<section class="agent-full">' +
        '  <div class="af-head">' +
        '    <div>' +
        '      <div class="af-title"><span class="dot ' + esc(a.status) + '"></span><span style="color:' + meta.color + ';">' + meta.label + '</span></div>' +
        '      <div class="af-meta">Today: ' + (a.count || 0) + ' · ' + (a.paused ? 'Paused' : 'Running') + (riskLocked ? ' · locked while open' : '') + '</div>' +
        '    </div>' +
        '    <div class="af-actions">' +
        '      <span class="switch-pill">' + (a.paused ? 'Paused' : 'Active') + '</span>' +
        '      <button class="sec-link" data-go-tab="account">Settings</button>' +
        '    </div>' +
        '  </div>' +
             decHtml +
        '</section>'
      );
    }).join('');
  }

  function renderActivityTab() {
    const rows = (appState.activity && appState.activity.rows) || [];
    if (!rows.length) {
      return '<div class="list-card"><div class="empty-box">Nothing yet tonight</div></div>';
    }
    return '<div class="list-card">' + rows.map(renderActivityRow).join('') + '</div>';
  }

  function renderAuditorScreen() {
    const mint = appState.overlay && appState.overlay.mint;
    const coin = mint ? appState.coins[mint] : null;
    const fallback = appState.state && appState.state.latest_audit;
    const src = (coin && coin.layers && coin.layers.length) ? coin : fallback;

    if (!src || !src.layers || !src.layers.length) {
      return '<div class="list-card"><div class="empty-box">No coin taken apart yet</div></div>';
    }

    const layers = src.layers;
    const failedLayer = layers.find(L => L.pass === false);
    const passedAll = !failedLayer && layers.length === 8 && layers.every(L => L.pass === true);
    const sym = src.symbol || src.name || (src.mint ? src.mint.slice(0, 6) : 'Coin');

    const discsHtml = layers.map(L => {
      const cls = L.pass === true ? 'pass' : (L.pass === false ? 'fail' : '');
      const mark = L.pass === true ? '✓' : (L.pass === false ? '✕' : '—');
      return '<div class="disc ' + cls + '"><span>' + L.n + '. ' + esc(L.name) + '</span><span>' + mark + '</span></div>';
    }).join('');

    const rowsHtml = layers.map(L => {
      const cls = L.pass === true ? 'pass' : (L.pass === false ? 'fail' : 'skip');
      return (
        '<div class="layer-row">' +
        '  <span class="layer-name">' + L.n + '. ' + esc(L.name) + '</span>' +
        '  <span class="layer-val ' + cls + '">' + esc(L.value) + '</span>' +
        '</div>'
      );
    }).join('');

    const banner = passedAll
      ? '<div class="auditor-banner pass">Cleared · 8/8 parts</div><div class="auditor-sub">Sent to Analyst &amp; Executor</div>'
      : '<div class="auditor-banner fail">Rejected · ' + esc(failedLayer ? failedLayer.value : 'failed') + '</div><div class="auditor-sub">Grok Bot won\u2019t buy ' + esc(sym) + '</div>';

    const enabled = appState.state ? appState.state.auditor_enabled !== false : true;
    const coinUrl = src.coin_url || (appState.state && appState.state.signup_url) || 'https://fomo.family';

    return (
      '<div class="auditor-hero">' +
      '  <div style="font-size:18px;font-weight:700;">' + esc(src.name || sym) + ' <span style="color:var(--text-2);font-weight:500;">' + esc(sym) + '</span></div>' +
      '  <div class="disc-stack">' + discsHtml + '</div>' +
         banner +
      '</div>' +
      '<div class="list-card">' + rowsHtml + '</div>' +
      '<div class="list-card" style="margin-top:14px;">' +
      '  <div class="kv-row"><span>Take apart before buying</span><span class="kv-val ' + (enabled ? 'green' : '') + '">' + (enabled ? 'On' : 'Off') + '</span></div>' +
      '</div>' +
      '<div class="cta-wrap"><a class="cta-btn" href="' + esc(coinUrl) + '" target="_blank" rel="noopener">Open on FOMO</a></div>'
    );
  }

  function renderCoinScreen() {
    const mint = appState.overlay && appState.overlay.mint;
    const c = mint ? appState.coins[mint] : null;
    const isPaper = !appState.state || appState.state.mode !== 'LIVE';

    if (!c) {
      return renderLoading();
    }

    const layers = c.layers || [];
    const passedN = layers.filter(L => L.pass === true).length;
    const shieldClass = passedN === 8 ? '' : ' warn';
    const pos = c.position && c.position.status === 'open' ? c.position : null;
    const price = c.price != null ? Number(c.price) : null;
    let deltaHtml = '';
    if (pos && price != null && Number(pos.entry_price) > 0) {
      const pct = ((price / Number(pos.entry_price)) - 1) * 100;
      deltaHtml = '<div class="coin-delta ' + (pct >= 0 ? 'pos' : 'neg') + '">' + (pct >= 0 ? '▲ ' : '▼ ') + Math.abs(pct).toFixed(2) + '% since entry</div>';
    }

    let exitCardHtml = '';
    if (pos) {
      const opened = Number(pos.opened_at || 0);
      const timeoutSec = Number(c.timeout_h || 3) * 3600;
      const leftMin = Math.max(0, Math.round((opened + timeoutSec - Date.now() / 1000) / 60));
      const leftStr = leftMin >= 60 ? Math.floor(leftMin / 60) + 'h ' + (leftMin % 60) + 'm' : leftMin + 'm';
      exitCardHtml =
        '<div class="exit-card">' +
        '  <div class="exit-title">Your position · ' + fmtMoney(pos.size_usd) + ' in · Executor</div>' +
        '  <div class="exit-row"><span style="color:var(--text-2);">Stop line (-' + Number(c.stop_pct || 6) + '%)</span><span>' + DeskCharts.fmtShortPrice(Number(pos.stop_price)) + '</span></div>' +
        '  <div class="exit-row"><span style="color:var(--text-2);">Trail line (' + Number(c.trail_pct || 12) + '% off peak)</span><span style="color:var(--orange);">' + (pos.trail_active ? DeskCharts.fmtShortPrice(Number(c.exit_line)) : 'Arms at +20%') + '</span></div>' +
        '  <div class="exit-row"><span style="color:var(--text-2);">Time left to timeout</span><span>' + leftStr + '</span></div>' +
        '</div>';
    }

    return (
      '<section class="coin-head">' +
      '  <div class="coin-title-row">' +
      '    <h1 class="coin-name">' + esc(c.name || c.symbol || mint.slice(0, 6)) + '</h1>' +
           (isPaper ? '<span class="paper-pill">PAPER</span>' : '') +
      '    <span class="shield-chip' + shieldClass + '">' + passedN + '/8</span>' +
      '  </div>' +
      '  <div class="coin-meta">' + esc(c.symbol || '?') + ' · Solana · ' + fmtAge(c.age_min) + '</div>' +
      '  <div class="coin-price">' + (price != null ? DeskCharts.fmtShortPrice(price) : '—') + '</div>' +
         deltaHtml +
      '</section>' +
      '<div class="candle-box"><canvas id="coin-candles"></canvas></div>' +
      '<div class="stats-grid">' +
      '  <div class="stat-tile"><div class="stat-k">Market cap</div><div class="stat-v">' + fmtUsdCompact(c.mcap) + '</div></div>' +
      '  <div class="stat-tile"><div class="stat-k">Liquidity</div><div class="stat-v">' + fmtUsdCompact(c.liquidity_usd) + '</div></div>' +
      '  <div class="stat-tile"><div class="stat-k">24h volume</div><div class="stat-v">' + fmtUsdCompact(c.volume_24h) + '</div></div>' +
      '  <div class="stat-tile"><div class="stat-k">Holders</div><div class="stat-v">' + (c.holders != null ? Number(c.holders).toLocaleString() : 'n/a') + '</div></div>' +
      '</div>' +
      exitCardHtml +
      '<div class="cta-wrap"><a class="cta-btn ' + (pos ? 'sell' : '') + '" href="' + esc(c.coin_url) + '" target="_blank" rel="noopener">' + (pos ? 'Sell on FOMO' : 'Buy on FOMO') + '</a></div>'
    );
  }

  function renderAccountTab() {
    const acc = appState.account || {};
    const st = appState.state || {};
    const mode = acc.mode || st.mode || 'PAPER';
    const handle = acc.fomo_handle || st.fomo_handle || '@RouletteTherapy';
    const profileUrl = acc.profile_url || st.profile_url || 'https://fomo.family';
    const signupUrl = acc.signup_url || st.signup_url || 'https://fomo.family';
    const settings = acc.settings || {};

    const groups = ['scanner', 'auditor', 'analyst', 'executor', 'risk', 'desk'];
    const settingsHtml = groups.map(g => {
      const keys = Object.keys(settings).filter(k => k.startsWith(g + '.'));
      if (!keys.length) return '';
      const rows = keys.map(k =>
        '<div class="kv-row"><span>' + esc(k.slice(g.length + 1)) + '</span><span class="kv-val mono">' + esc(settings[k]) + '</span></div>'
      ).join('');
      return '<div class="group-label">' + g[0].toUpperCase() + g.slice(1) + '</div><div class="list-card">' + rows + '</div>';
    }).join('');

    return (
      '<div class="info-note">Plan B static hosting: settings, mode switches, and pause/resume are read-only here. Send commands to @RouletteDeskBot on Telegram (e.g. <code>set stop to -8%</code>, <code>pause Scanner</code>, <code>status</code>).</div>' +
      '<div class="list-card">' +
      '  <div class="kv-row"><span>Mode</span><span class="kv-val">' + (mode === 'PAPER' ? '<span class="paper-pill">PAPER</span>' : '<span class="mono-pill green">LIVE</span>') + '</span></div>' +
      '  <div class="kv-row"><span>Stack</span><span class="kv-val">' + fmtMoney(mode === 'PAPER' ? (acc.paper_start_stack || 200) : (acc.stack || 200)) + '</span></div>' +
      '  <a class="kv-row tappable" href="' + esc(profileUrl) + '" target="_blank" rel="noopener"><span>Your FOMO profile</span><span class="kv-val accent">' + esc(handle) + ' ›</span></a>' +
      '  <button class="kv-row tappable" id="btn-invite" data-url="' + esc(signupUrl) + '"><span>Invite a friend</span><span class="kv-val accent">Share ›</span></button>' +
      '</div>' +
      '<div class="group-label">Notifications</div>' +
      '<div class="list-card">' +
      '  <div class="kv-row"><span>Telegram</span><span class="kv-val green">Connected · @RouletteDeskBot</span></div>' +
      '  <div class="kv-row"><span>Web Push</span><span class="kv-val">Telegram only (Plan B)</span></div>' +
      '</div>' +
      settingsHtml
    );
  }

  function render() {
    updateNavbar();
    updateErrorBanner();
    const root = document.getElementById('view-root');

    if (appState.loading) {
      root.innerHTML = renderLoading();
      return;
    }

    if (appState.overlay) {
      root.innerHTML = appState.overlay.type === 'auditor' ? renderAuditorScreen() : renderCoinScreen();
    } else if (appState.tab === 'home') {
      root.innerHTML = renderHome();
    } else if (appState.tab === 'agents') {
      root.innerHTML = renderAgentsTab();
    } else if (appState.tab === 'activity') {
      root.innerHTML = renderActivityTab();
    } else {
      root.innerHTML = renderAccountTab();
    }

    // Draw canvases after DOM update
    requestAnimationFrame(() => {
      const hc = document.getElementById('home-chart');
      if (hc) DeskCharts.drawHomeChart(hc, appState.chart, appState.range);

      const ring = document.getElementById('analyst-ring');
      if (ring) {
        const sc = appState.state && appState.state.latest_verdict ? appState.state.latest_verdict.score : null;
        DeskCharts.drawScoreRing(ring, sc);
      }

      const cc = document.getElementById('coin-candles');
      if (cc && appState.overlay && appState.overlay.mint) {
        const c = appState.coins[appState.overlay.mint];
        if (c) DeskCharts.drawCandlesChart(cc, c.candles || [], c.exit_line, c.stop_pct);
      }
    });
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(t._tid);
    t._tid = setTimeout(() => t.classList.add('hidden'), 2400);
  }

  function openSearch() {
    const m = document.getElementById('search-modal');
    const inp = document.getElementById('search-input');
    m.classList.remove('hidden');
    inp.value = '';
    renderSearchResults('');
    setTimeout(() => inp.focus(), 50);
  }

  function renderSearchResults(q) {
    const box = document.getElementById('search-results');
    const query = (q || '').trim().toLowerCase();
    const seen = new Map();
    const rows = (appState.activity && appState.activity.rows) || [];
    rows.forEach(r => {
      if (r.mint && !seen.has(r.mint)) {
        seen.set(r.mint, { mint: r.mint, title: r.title, sub: r.subtitle, kind: r.kind });
      }
    });
    const matches = Array.from(seen.values()).filter(item =>
      !query ||
      item.mint.toLowerCase().includes(query) ||
      item.title.toLowerCase().includes(query) ||
      item.sub.toLowerCase().includes(query)
    );
    if (!matches.length) {
      box.innerHTML = '<div class="empty-box">No matching coins</div>';
      return;
    }
    box.innerHTML = matches.slice(0, 15).map(m =>
      '<button class="act-row" data-search-mint="' + esc(m.mint) + '">' +
      '  <div class="act-left"><div class="act-title">' + esc(m.title) + '</div><div class="act-sub mono">' + esc(m.mint.slice(0, 16)) + '…</div></div>' +
      '  <div class="act-val muted">Open ›</div>' +
      '</button>'
    ).join('');
  }

  function bindEvents() {
    document.getElementById('tabbar').addEventListener('click', e => {
      const btn = e.target.closest('.tab-item');
      if (!btn) return;
      appState.overlay = null;
      appState.tab = btn.dataset.tab;
      render();
      window.scrollTo(0, 0);
    });

    document.getElementById('nav-left').addEventListener('click', () => {
      if (appState.overlay) {
        appState.overlay = null;
        render();
      } else {
        appState.tab = 'account';
        render();
      }
    });

    document.getElementById('nav-title').addEventListener('click', () => {
      if (!appState.overlay && appState.tab === 'home') {
        appState.tab = 'account';
        render();
      }
    });

    document.getElementById('btn-search').addEventListener('click', openSearch);
    document.getElementById('search-close').addEventListener('click', () => {
      document.getElementById('search-modal').classList.add('hidden');
    });
    document.getElementById('search-input').addEventListener('input', e => renderSearchResults(e.target.value));
    document.getElementById('search-results').addEventListener('click', async e => {
      const row = e.target.closest('[data-search-mint]');
      if (!row) return;
      document.getElementById('search-modal').classList.add('hidden');
      const mint = row.dataset.searchMint;
      appState.overlay = { type: 'coin', mint };
      render();
      await loadCoin(mint);
    });

    document.getElementById('btn-bell').addEventListener('click', () => {
      appState.unread = false;
      appState.overlay = null;
      appState.tab = 'activity';
      render();
    });

    document.getElementById('view-root').addEventListener('click', async e => {
      const rBtn = e.target.closest('[data-range]');
      if (rBtn) {
        appState.range = rBtn.dataset.range;
        render();
        return;
      }
      const tabBtn = e.target.closest('[data-go-tab]');
      if (tabBtn) {
        appState.overlay = null;
        appState.tab = tabBtn.dataset.goTab;
        render();
        window.scrollTo(0, 0);
        return;
      }
      const audBtn = e.target.closest('[data-open-auditor]');
      if (audBtn) {
        const mint = audBtn.dataset.openAuditor || (appState.state && appState.state.latest_audit && appState.state.latest_audit.mint) || null;
        appState.overlay = { type: 'auditor', mint };
        render();
        if (mint) await loadCoin(mint);
        return;
      }
      const actBtn = e.target.closest('[data-open]');
      if (actBtn) {
        const mint = actBtn.dataset.mint;
        const type = actBtn.dataset.open;
        appState.overlay = { type, mint };
        render();
        if (mint) await loadCoin(mint);
        return;
      }
      const invBtn = e.target.closest('#btn-invite');
      if (invBtn) {
        const url = invBtn.dataset.url;
        if (navigator.share) {
          try {
            await navigator.share({ title: 'Join FOMO', url });
            return;
          } catch (_) {}
        }
        try {
          await navigator.clipboard.writeText(url);
          showToast('Link copied');
        } catch (_) {
          showToast(url);
        }
      }
    });

    window.addEventListener('resize', () => render());
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  initDataPath();
  bindEvents();
  render();
  startTimers();
})();
