/* Hand-drawn <canvas> charts (devicePixelRatio aware). No external libraries. */
(function (global) {
  const COLORS = {
    green: '#00d35a',
    red: '#ff453a',
    orange: '#ff9f0a',
    blue: '#0a84ff',
    yellow: '#ffd60a',
    cyan: '#64d2ff',
    text: '#ffffff',
    text2: 'rgba(235,235,245,0.6)',
    text3: 'rgba(235,235,245,0.3)',
    sep: 'rgba(84,84,88,0.55)',
    card2: '#2c2c2e'
  };

  function setupCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(10, Math.round(rect.width || canvas.clientWidth || 358));
    const h = Math.max(10, Math.round(rect.height || canvas.clientHeight || 200));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function filterRange(points, range) {
    if (!points || !points.length) return [];
    if (range === 'ALL' || range === 'LIVE') return points;
    const now = points[points.length - 1].t;
    const spans = { '1H': 3600, '4H': 14400, '1D': 86400, '1W': 604800 };
    const span = spans[range] || 86400;
    const out = points.filter(p => p.t >= now - span);
    return out.length >= 2 ? out : points.slice(-2);
  }

  function drawHomeChart(canvas, chartData, range) {
    const { ctx, w, h } = setupCanvas(canvas);
    const pts = filterRange((chartData && chartData.points) || [], range || 'LIVE');
    const marks = (chartData && chartData.marks) || [];
    const startVal = (chartData && chartData.start != null)
      ? Number(chartData.start)
      : (pts.length ? Number(pts[0].v) : 200);

    const padL = 16, padR = 16, padT = 38, padB = 18;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Empty state: fewer than 2 points and no trade marks
    if (pts.length < 2 && marks.length === 0) {
      const midY = Math.round(h * 0.52);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = COLORS.sep;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(w - padR, midY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = COLORS.text2;
      ctx.font = '500 13px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for the first trade', w / 2, midY - 12);
      return;
    }

    const vals = pts.map(p => Number(p.v)).concat([startVal]);
    let minV = Math.min(...vals);
    let maxV = Math.max(...vals);
    if (maxV - minV < 1e-6) {
      minV = startVal * 0.96;
      maxV = startVal * 1.04;
    } else {
      const padV = (maxV - minV) * 0.16;
      minV -= padV;
      maxV += padV;
    }

    const tMin = pts[0].t;
    const tMax = Math.max(pts[pts.length - 1].t, tMin + 1);
    const xOf = t => padL + ((t - tMin) / (tMax - tMin)) * plotW;
    const yOf = v => padT + (1 - (v - minV) / (maxV - minV)) * plotH;

    // Dashed start line
    const sy = yOf(startVal);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = COLORS.sep;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, sy);
    ctx.lineTo(w - padR, sy);
    ctx.stroke();
    ctx.restore();

    // Line & gradient fill
    const lastV = Number(pts[pts.length - 1].v);
    const lineColor = lastV >= startVal ? COLORS.green : COLORS.red;

    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(p.t), y = yOf(Number(p.v));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });

    // Gradient under line
    const grad = ctx.createLinearGradient(0, padT, 0, h - padB);
    grad.addColorStop(0, lastV >= startVal ? 'rgba(0,211,90,0.22)' : 'rgba(255,69,58,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.lineTo(xOf(pts[pts.length - 1].t), h - padB);
    ctx.lineTo(xOf(pts[0].t), h - padB);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(p.t), y = yOf(Number(p.v));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Live end dot
    const ex = xOf(pts[pts.length - 1].t);
    const ey = yOf(lastV);
    ctx.beginPath();
    ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = lineColor;
    ctx.fill();

    // Non-overlapping trade marks above the line
    const placed = []; // { x1, x2, row }
    ctx.font = '600 11px ui-monospace, "SF Mono", Menlo, monospace';
    const visibleMarks = marks.filter(m => m.t >= tMin && m.t <= tMax).slice(-12);
    for (const m of visibleMarks) {
      const mx = xOf(m.t);
      // interpolate y on line
      let mv = lastV;
      for (let i = 0; i < pts.length; i++) {
        if (pts[i].t >= m.t) { mv = Number(pts[i].v); break; }
      }
      const my = yOf(mv);
      let txt = m.label || '';
      let color = COLORS.blue;
      if (m.kind === 'sold') {
        color = COLORS.green;
        txt = (m.value || m.label || '').split('·')[0].trim();
      } else if (m.kind === 'stopped') {
        color = COLORS.red;
        txt = (m.subtitle || '').replace('Risk · ', '') + ' · ' + (m.value || '');
      }
      const tw = ctx.measureText(txt).width + 10;
      const half = tw / 2;
      const cx = Math.max(padL + half, Math.min(w - padR - half, mx));
      let row = 0;
      while (placed.some(b => b.row === row && !(cx + half + 4 < b.x1 || cx - half - 4 > b.x2))) {
        row++;
      }
      placed.push({ x1: cx - half, x2: cx + half, row });
      const pillY = Math.max(6, Math.min(my - 22, padT - 4) - row * 20);

      // stem
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, my - 4);
      ctx.lineTo(mx, pillY + 14);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // pill
      ctx.fillStyle = 'rgba(28,28,30,0.92)';
      roundRect(ctx, cx - half, pillY, tw, 17, 8);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, cx, pillY + 8.5);
    }
  }

  function drawCandlesChart(canvas, candles, exitLine, stopPct) {
    const { ctx, w, h } = setupCanvas(canvas);
    const padL = 12, padR = 56, padT = 14, padB = 22;
    const volH = 38;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB - volH - 8;

    if (!candles || !candles.length) {
      ctx.fillStyle = COLORS.text2;
      ctx.font = '500 13px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No 1-min candles yet', w / 2, h / 2);
      return;
    }

    const highs = candles.map(c => Number(c.h));
    const lows = candles.map(c => Number(c.l));
    if (exitLine != null && exitLine > 0) {
      highs.push(Number(exitLine));
      lows.push(Number(exitLine));
    }
    let minP = Math.min(...lows);
    let maxP = Math.max(...highs);
    if (maxP - minP < 1e-12) {
      minP *= 0.96;
      maxP *= 1.04;
    } else {
      const pad = (maxP - minP) * 0.1;
      minP -= pad;
      maxP += pad;
    }
    const maxV = Math.max(1, ...candles.map(c => Number(c.v || 0)));
    const yOf = p => padT + (1 - (p - minP) / (maxP - minP)) * plotH;

    // Horizontal grid lines
    ctx.strokeStyle = 'rgba(84,84,88,0.28)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i <= 3; i++) {
      const gy = padT + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
      const pv = maxP - ((maxP - minP) * i) / 3;
      ctx.fillStyle = COLORS.text3;
      ctx.font = '500 10px ui-monospace, "SF Mono", Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(fmtShortPrice(pv), w - padR + 6, gy + 3);
    }

    const step = plotW / Math.max(candles.length, 10);
    const bodyW = Math.max(3, Math.min(12, step * 0.65));

    candles.forEach((c, i) => {
      const cx = padL + (i + 0.5) * step;
      const o = Number(c.o), cl = Number(c.c), hi = Number(c.h), lo = Number(c.l);
      const up = cl >= o;
      const col = up ? COLORS.green : COLORS.red;

      // Wick
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(hi));
      ctx.lineTo(cx, yOf(lo));
      ctx.stroke();

      // Body
      const top = Math.min(yOf(o), yOf(cl));
      const bot = Math.max(yOf(o), yOf(cl));
      ctx.fillStyle = col;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, Math.max(1.8, bot - top));

      // Volume bar
      const vh = (Number(c.v || 0) / maxV) * volH;
      ctx.fillStyle = up ? 'rgba(0,211,90,0.32)' : 'rgba(255,69,58,0.32)';
      ctx.fillRect(cx - bodyW / 2, h - padB - vh, bodyW, vh);
    });

    // Orange dashed Risk trailing stop line
    if (exitLine != null && exitLine > 0) {
      const ey = yOf(Number(exitLine));
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = COLORS.orange;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(padL, ey);
      ctx.lineTo(w - padR, ey);
      ctx.stroke();
      ctx.restore();

      // Label
      const label = 'Risk trailing stop';
      ctx.font = '600 10px ui-monospace, "SF Mono", Menlo, monospace';
      const lw = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(255,159,10,0.18)';
      roundRect(ctx, padL + 4, Math.max(padT, ey - 18), lw, 16, 6);
      ctx.fill();
      ctx.fillStyle = COLORS.orange;
      ctx.textAlign = 'left';
      ctx.fillText(label, padL + 9, Math.max(padT + 11, ey - 7));

      // Right price tag
      ctx.fillStyle = COLORS.orange;
      ctx.fillText(fmtShortPrice(Number(exitLine)), w - padR + 6, ey + 3);
    }
  }

  function drawScoreRing(canvas, score) {
    const { ctx, w, h } = setupCanvas(canvas);
    const cx = w / 2, cy = h / 2;
    const r = Math.min(w, h) / 2 - 9;
    const s = score == null ? null : Math.max(0, Math.min(100, Number(score)));

    // Track
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = COLORS.card2;
    ctx.lineWidth = 9;
    ctx.stroke();

    if (s != null) {
      const col = s >= 70 ? COLORS.green : (s >= 45 ? COLORS.yellow : COLORS.red);
      const start = -Math.PI / 2;
      const end = start + (Math.PI * 2 * s) / 100;
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, end);
      ctx.strokeStyle = col;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    ctx.fillStyle = COLORS.text;
    ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s == null ? '—' : String(Math.round(s)), cx, cy);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fmtShortPrice(p) {
    if (!Number.isFinite(p)) return '—';
    if (p >= 1) return '$' + p.toFixed(2);
    if (p >= 0.01) return '$' + p.toFixed(4);
    if (p >= 0.0001) return '$' + p.toFixed(6);
    return '$' + p.toExponential(2);
  }

  global.DeskCharts = { drawHomeChart, drawCandlesChart, drawScoreRing, fmtShortPrice };
})(window);
