(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  function ticks(lo, hi, n = 4) {
    const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(m => m * p).find(s => s >= raw);
    const out = [];
    for (let v = Math.floor(lo / step + 1e-9) * step; ; v += step) { out.push(+v.toFixed(6)); if (v >= hi - 1e-9) break; }
    return out;
  }

  // points: [{label, tick, value, min, max, rows:[[name,text]]}]
  function draw(el, points, { type, unit, fmt, zero, name, minTop = 0 }) {
    el.innerHTML = '';
    const have = points.filter(p => WX.ok(p.value));
    if (!have.length) { el.innerHTML = '<p class="none">No source returned this measure.</p>'; return; }
    const W = el.clientWidth, H = el.clientHeight, L = 46, R = 8, T = 14, B = 28;
    const lo = zero ? 0 : Math.min(...have.map(p => p.min ?? p.value)), hi = Math.max(minTop, ...have.map(p => type === 'bar' ? p.value : p.max ?? p.value));
    const tk = ticks(lo, hi === lo ? lo + 1 : hi), y0 = tk[0], y1 = tk.at(-1);
    const bw = (W - L - R) / points.length, x = i => L + bw * (i + .5), y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    let s = tk.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('');
    let lastX = -99;
    points.forEach((p, i) => { if (p.tick && x(i) - lastX > 62 && x(i) < W - 20) { lastX = x(i); s += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(p.tick)}</text>`; } });
    if (type === 'bar') {
      const w = Math.min(24, Math.max(2, bw - 2));
      points.forEach((p, i) => {
        if (!(p.value > 0)) return;
        const top = y(p.value), h = y(y0) - top, r = Math.min(4, w / 2, h);
        s += `<path fill="var(--series)" d="M${x(i) - w / 2} ${y(y0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`;
      });
    } else {
      const idx = points.map((p, i) => [p, i]).filter(([p]) => WX.ok(p.value));
      s += `<path fill="var(--series)" opacity=".18" d="M${idx.map(([p, i]) => `${x(i)} ${y(p.max)}`).join('L')}L${[...idx].reverse().map(([p, i]) => `${x(i)} ${y(p.min)}`).join('L')}z"/>`;
      s += `<path fill="none" stroke="var(--series)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="M${idx.map(([p, i]) => `${x(i)} ${y(p.value)}`).join('L')}"/>`;
    }
    s += `<line class="x" y1="${T}" y2="${H - B}" stroke="var(--soft)" visibility="hidden"/>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="${esc(name)}. Use the left and right arrow keys to read values.">${s}</svg><div class="tip" role="status" hidden></div>`;
    const svg = el.firstChild, tip = el.lastChild, cross = svg.querySelector('.x');
    let cur = 0;
    const show = i => {
      cur = Math.max(0, Math.min(points.length - 1, i));
      const p = points[cur];
      tip.innerHTML = `<strong>${esc(p.label)}</strong><div><b>${esc(name)}</b><b>${WX.ok(p.value) ? fmt(p.value) + unit : 'no data'}</b></div>` + (p.rows || []).map(([n, v]) => `<div><span>${esc(n)}</span><span>${esc(v)}</span></div>`).join('');
      tip.hidden = false;
      tip.style.left = `${Math.max(0, x(cur) + 222 > W ? x(cur) - 222 : x(cur) + 12)}px`;
      cross.setAttribute('x1', x(cur)); cross.setAttribute('x2', x(cur)); cross.setAttribute('visibility', 'visible');
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    svg.onpointermove = svg.onpointerdown = e => show(Math.floor((e.clientX - svg.getBoundingClientRect().left - L) / bw));
    svg.onpointerleave = e => { if (e.pointerType === 'mouse') hide(); };
    svg.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(tip.hidden ? 0 : cur + d); } else if (e.key === 'Escape') hide(); };
    svg.onblur = hide;
  }

  const sun = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffc933"/>`;
  const luna = '<path d="M40 12a21 21 0 1 0 14 34A19 19 0 0 1 40 12z" fill="#f3dd9a"/>';
  const cloud = (f = '#b9cbd9') => `<path d="M18 46a10 10 0 0 1 1-20 14 14 0 0 1 26 4 8 8 0 0 1 1 16z" fill="${f}"/>`;
  const ICON = {
    clear: n => n ? luna : sun(32, 32, 16),
    partly: n => (n ? `<g transform="translate(18 -4) scale(.7)">${luna}</g>` : sun(42, 22, 12)) + cloud(),
    cloudy: () => cloud(),
    rain: () => cloud('#9fb4c4') + '<path d="M22 50l-3 8M32 50l-3 8M42 50l-3 8" stroke="#4aa3f5" stroke-width="3" stroke-linecap="round"/>',
    snow: () => cloud('#9fb4c4') + '<g fill="#8fc6f7"><circle cx="21" cy="54" r="3"/><circle cx="32" cy="58" r="3"/><circle cx="43" cy="54" r="3"/></g>',
    unknown: () => '',
  };
  const NAMES = { clear: 'Clear', partly: 'Partly cloudy', cloudy: 'Cloudy', rain: 'Rain', snow: 'Snow', unknown: '' };
  WX.ui = { esc, draw, icon: (k, night) => `<svg viewBox="0 0 64 64" role="img" aria-label="${NAMES[k]}">${ICON[k](night)}</svg>`, NAMES };
})();
