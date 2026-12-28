(() => {
  const { HOUR, TZ, SOURCES, ok, combine, at, interp, dayKey, daily, agreement, condition, nextWet, median, src, map } = WX;
  const { esc, draw, icon, NAMES } = WX.ui, $ = id => document.getElementById(id);
  const PLACES = [
    ['Fairfax, VA', 38.8462, -77.3064], ['Washington, DC', 38.9072, -77.0369], ['Arlington, VA', 38.8816, -77.0910], ['Alexandria, VA', 38.8048, -77.0469],
    ['Reston, VA', 38.9586, -77.3570], ['Leesburg, VA', 39.1157, -77.5636], ['Manassas, VA', 38.7509, -77.4753], ['Fredericksburg, VA', 38.3032, -77.4605],
    ['Richmond, VA', 37.5407, -77.4360], ['Virginia Beach, VA', 36.8529, -75.9780], ['Bethesda, MD', 38.9847, -77.0947], ['Rockville, MD', 39.0840, -77.1528],
    ['Silver Spring, MD', 38.9907, -77.0261], ['Baltimore, MD', 39.2904, -76.6122], ['Annapolis, MD', 38.9784, -76.4922], ['Frederick, MD', 39.4143, -77.4105], ['Ocean City, MD', 38.3365, -75.0849],
  ].map(([name, lat, lon]) => ({ name, lat, lon }));
  const METRICS = {
    temp: { name: 'Temperature', unit: '°', fmt: v => Math.round(v), type: 'line' },
    feels: { name: 'Feels like', unit: '°', fmt: v => Math.round(v), type: 'line' },
    precip: { name: 'Rain', unit: ' in', fmt: v => v.toFixed(2), type: 'bar', zero: true, minTop: .1, note: 'Rain and melted snow each hour' },
    pop: { name: 'Chance of rain', unit: '%', fmt: v => Math.round(v), type: 'line', zero: true, minTop: 100 },
    snow: { name: 'Snow', unit: ' in', fmt: v => v.toFixed(1), type: 'bar', zero: true, minTop: .5, note: 'New snow each hour' },
    wind: { name: 'Wind', unit: ' mph', fmt: v => Math.round(v), type: 'line', zero: true },
    gust: { name: 'Gusts', unit: ' mph', fmt: v => Math.round(v), type: 'line', zero: true },
    humidity: { name: 'Humidity', unit: '%', fmt: v => Math.round(v), type: 'line', zero: true, minTop: 100 },
    cloud: { name: 'Cloud cover', unit: '%', fmt: v => Math.round(v), type: 'line', zero: true, minTop: 100 },
    pressure: { name: 'Pressure', unit: ' inHg', fmt: v => v.toFixed(2), type: 'line' },
  };
  const f = o => { const x = new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }); return t => x.format(new Date(t)); };
  const hm = f({ hour: 'numeric', minute: '2-digit' }), hr = f({ weekday: 'short', hour: 'numeric' }), hOnly = f({ hour: 'numeric' }), dow = f({ weekday: 'short' }), md = f({ month: 'short', day: 'numeric' }), hour24 = f({ hour: 'numeric', hourCycle: 'h23' });
  const deg = v => ok(v) ? `${Math.round(v)}°` : 'n/a', inch = v => ok(v) ? (v > 0 && v < .005 ? 'trace' : `${v.toFixed(2)} in`) : 'n/a';
  const nameOf = Object.fromEntries(SOURCES.map(s => [s.id, s.name]));
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

  let place = store.get('wx-place'), metric = 'temp', D = null, run = 0;
  if (!place || !ok(place.lat) || !ok(place.lon)) place = PLACES[0];

  async function load() {
    const mine = ++run, { lat, lon } = place;
    $('notice').hidden = true;
    $('updated').textContent = 'Updating';
    const jobs = { models: src.models(lat, lon), nws: src.nws(lat, lon), met: src.met(lat, lon), stations: src.stations(lat, lon), extras: src.extras(lat, lon), air: src.air(lat, lon), here: src.alertsHere(lat, lon), region: src.alertsRegion() };
    const d = { series: {}, err: {}, done: new Set(), at: Date.now() };
    let queued = false;
    const paint = () => { queued = false; if (mine === run) { D = d; render(); } };
    await Promise.all(Object.entries(jobs).map(async ([k, p]) => {
      try {
        const v = await p;
        if (k === 'models') Object.assign(d.series, v); else if (k === 'met') d.series.met = v; else if (k === 'nws') { d.series.nws = v.map; d.periods = v.periods; } else d[k] = v;
      } catch (e) { d.err[k] = e.name === 'TimeoutError' ? 'Timed out' : e.message === 'Failed to fetch' ? 'Could not connect' : e.message; }
      d.done.add(k);
      if (!queued) { queued = true; setTimeout(paint, 60); }
    }));
    d.at = Date.now();
    paint();
  }

  const thisHour = () => Math.floor(Date.now() / HOUR) * HOUR;
  const mix = (t, k) => combine(at(D.series, t, k));

  function render() {
    for (const part of [renderNow, renderAlerts, renderHours, renderDays, renderTruth, renderTiles, renderText, renderSources]) {
      try { part(); } catch (e) { console.error(part.name, e); } // one bad reply must not blank the page
    }
  }

  const ground = k => median((D.stations || []).slice(0, 3).map(s => s[k]));

  function renderNow() {
    const t = thisHour(), st = D.stations || [], v = k => mix(t, k)?.value;
    const measured = ground('temp'), modeled = combine(Object.fromEntries(Object.entries(D.series).map(([id, m]) => [id, interp(m, Date.now(), 'temp')])))?.value;
    const temp = measured ?? modeled, cond = condition({ precip: v('precip'), snow: v('snow'), cloud: v('cloud') });
    const sun = sunToday(), night = sun ? Date.now() < sun.rise || Date.now() > sun.set : +hour24(Date.now()) < 6 || +hour24(Date.now()) > 18;
    $('nowTemp').textContent = ok(temp) ? deg(temp) : '--';
    const feels = ground('feels') ?? v('feels');
    $('nowText').textContent = [st.find(s => s.text)?.text || NAMES[cond], ok(feels) && `feels like ${deg(feels)}`].filter(Boolean).join(', ') || (D.done.size > 7 ? 'No current conditions available' : 'Loading current conditions');
    $('nowIcon').innerHTML = icon(cond, night);
    $('nowSource').textContent = measured !== null ? `Measured: middle reading of ${st.slice(0, 3).map(s => s.name).join('; ')}.` : ok(modeled) ? 'Estimated from forecasts. No station reading is available.' : '';
    const wet = nextWet(D.series, t, 48), count = new Set(Object.keys(D.series).map(id => SOURCES.find(s => s.id === id).family)).size;
    let say = '';
    if (wet) {
      const kind = wet.snow ? 'Snow' : 'Rain';
      const odds = wet.wet / wet.of > .6 ? 'likely' : 'possible';
      say = wet.t === t ? `${kind} is ${odds} this hour` : `${kind} is ${odds} around ${hr(wet.t)}`;
      say += `, according to ${wet.wet} of ${wet.of} independent sources.`;
    } else if (count >= 2) say = 'No rain or snow expected in the next 48 hours by most sources.';
    $('headline').textContent = say;
    if (D.done.size === 8 && !Object.keys(D.series).length) { $('notice').textContent = 'No forecast source could be reached. Check your connection, then select Refresh.'; $('notice').hidden = false; }
  }

  function renderAlerts() {
    const el = $('alerts'), here = D.here || [], region = D.region || [], ids = new Set(here.map(a => a.properties.id));
    const others = region.filter(a => !ids.has(a.properties.id));
    const one = a => { const p = a.properties; return `<details class="alert ${/Extreme|Severe/.test(p.severity) ? 'sev' : ''}"><summary>${esc(p.event)}${p.ends || p.expires ? ` until ${esc(hr(Date.parse(p.ends || p.expires)))}` : ''}: ${esc(p.areaDesc.split(';').slice(0, 4).join(', '))}</summary><pre>${esc([p.headline, p.description, p.instruction].filter(Boolean).join('\n\n'))}</pre></details>`; };
    let h = here.map(one).join('');
    if (D.err.here) h += '<p class="alert">Alerts for this location could not be loaded. Check <a href="https://www.weather.gov/lwx/">weather.gov/lwx</a>.</p>';
    if (others.length) h += `<details><summary>${others.length} other alert${others.length > 1 ? 's' : ''} across DC, Maryland and Virginia</summary>${others.map(one).join('')}</details>`;
    if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = `<div>${h}</div>`; }
    el.hidden = !h;
    if (D.region) map.setAlerts(region); // last, so a drawing fault can't hide the warnings above
  }

  function renderHours() {
    const m = METRICS[metric], t0 = thisHour();
    const points = Array.from({ length: 48 }, (_, i) => {
      const t = t0 + i * HOUR, vals = at(D.series, t, metric), c = combine(vals), h = +hour24(t);
      return { t, vals, label: hr(t), tick: h % 6 === 0 ? (h ? hOnly(t) : dow(t)) : '', value: c?.value, min: c?.min, max: c?.max, rows: SOURCES.filter(s => ok(vals[s.id])).map(s => [s.name, m.fmt(vals[s.id]) + m.unit]) };
    });
    $('hourNote').textContent = m.type === 'line' ? 'The line is the combined forecast. The shaded area runs from the lowest source to the highest.' : `${m.note}, combined across sources. Point at a bar to see each source.`;
    document.querySelectorAll('#metrics button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === metric));
    draw($('hourChart'), points, { ...m, name: m.name });
    const used = SOURCES.filter(s => points.some(p => ok(p.vals[s.id])));
    $('hourTable').innerHTML = `<table><thead><tr><th>Time</th><th>Combined</th>${used.map(s => `<th>${s.name}</th>`).join('')}</tr></thead><tbody>${points.map(p => `<tr><td>${p.label}</td><td><b>${ok(p.value) ? m.fmt(p.value) + m.unit : 'n/a'}</b></td>${used.map(s => `<td>${ok(p.vals[s.id]) ? m.fmt(p.vals[s.id]) + m.unit : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function renderDays() {
    const by = Object.fromEntries(Object.entries(D.series).map(([id, m]) => [id, daily(m)]));
    const today = dayKey(Date.now()), start = thisHour();
    // The Weather Service's hourly feed starts now, so take today's high from its written forecast.
    const p0 = (D.periods || []).find(p => p.isDaytime && dayKey(Date.parse(p.startTime)) === today);
    if (p0 && by.nws?.[today] && by.nws[today].hi === null) by.nws[today].hi = p0.temperature;
    const keys = [...new Set(Array.from({ length: 170 }, (_, i) => dayKey(start + i * HOUR)))].slice(0, 7);
    const rows = keys.map(k => {
      const get = f => combine(Object.fromEntries(Object.entries(by).map(([id, d]) => [id, d[k]?.[f]])));
      return { k, t: Date.parse(`${k}T17:00:00Z`), hi: get('hi'), lo: get('lo'), precip: get('precip'), snow: get('snow'), pop: get('pop'), cloud: get('cloud'), wind: get('wind') };
    }).filter(r => r.hi);
    if (!rows.length) { $('days').innerHTML = `<p class="none">${D.done.size === 8 ? 'No daily forecast could be loaded.' : 'Loading the forecast'}</p>`; return; }
    const lo = Math.min(...rows.map(r => (r.lo || r.hi).value)), hi = Math.max(...rows.map(r => r.hi.value)), pct = v => (v - lo) / (hi - lo || 1) * 100;
    const open = new Set([...document.querySelectorAll('.day[open]')].map(d => d.dataset.k));
    $('days').innerHTML = rows.map(r => {
      const wet = r.precip && r.precip.value >= .02, snowy = r.snow && r.snow.value >= .2;
      const c = snowy ? 'snow' : wet ? 'rain' : condition({ cloud: r.cloud?.value });
      const src = SOURCES.filter(s => by[s.id]?.[r.k] && (ok(by[s.id][r.k].hi) || ok(by[s.id][r.k].precip)));
      return `<details class="day" data-k="${r.k}" ${open.has(r.k) ? 'open' : ''}><summary>
<span><b>${r.k === today ? 'Today' : dow(r.t)}</b><small>${md(r.t)}</small></span>${icon(c)}
<span class="hl"><span>${r.lo ? deg(r.lo.value) : ''}</span><span class="track"><i style="left:${pct((r.lo || r.hi).value)}%;right:${100 - pct(r.hi.value)}%"></i></span><b>${deg(r.hi.value)}</b></span>
<span>${r.pop ? `${Math.round(r.pop.value)}% chance` : 'Chance n/a'}<small>${snowy ? `${r.snow.value.toFixed(1)} in snow` : r.precip ? `${inch(r.precip.value)} rain` : ''}</small></span>
<span>${agreement(r.hi)}<small>${r.hi.n > 1 ? `Highs from ${deg(r.hi.min)} to ${deg(r.hi.max)}` : 'One source'}</small></span></summary>
<div class="scroll"><table><thead><tr><th>Source</th><th>High</th><th>Low</th><th>Chance</th><th>Rain</th><th>Snow</th><th>Top wind</th></tr></thead><tbody>${src.map(s => { const d = by[s.id][r.k]; return `<tr><td>${s.name}</td><td>${deg(d.hi)}</td><td>${deg(d.lo)}</td><td>${ok(d.pop) ? Math.round(d.pop) + '%' : 'n/a'}</td><td>${inch(d.precip)}</td><td>${ok(d.snow) ? d.snow.toFixed(1) + ' in' : 'n/a'}</td><td>${ok(d.wind) ? Math.round(d.wind) + ' mph' : 'n/a'}</td></tr>`; }).join('')}</tbody></table></div></details>`;
    }).join('');
  }

  const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], dir = d => ok(d) ? DIRS[Math.round(d / 45) % 8] + ' ' : '';
  function renderTruth() {
    const st = D.stations;
    if (st) map.setStations(st);
    $('stations').innerHTML = st ? `<table><thead><tr><th>Station</th><th>Temp</th><th>Wind</th><th>Rain, 1 h</th><th>Read at</th></tr></thead><tbody>${st.map(s => `<tr><td class="wrap">${esc(s.name)}<br><small>${s.miles.toFixed(0)} mi away</small></td><td><b>${deg(s.temp)}</b></td><td>${ok(s.wind) ? dir(s.dir) + Math.round(s.wind) + ' mph' : 'n/a'}</td><td>${ok(s.rain1h) ? inch(s.rain1h) : 'not reported'}</td><td>${hm(s.t)}</td></tr>`).join('')}</tbody></table>` : `<p class="none">${D.err.stations ? `Stations unavailable: ${esc(D.err.stations)}.` : 'Loading stations'}</p>`;
    const near = (st || []).slice(0, 3), rows = SOURCES.filter(s => D.series[s.id]).map(s => {
      // Compare each reading with the forecast for the minute it was taken.
      const diffs = near.map(o => { const v = interp(D.series[s.id], o.t, 'temp'); return ok(v) ? v - o.temp : null; });
      return { name: s.name, diff: median(diffs) };
    }).filter(r => r.diff !== null).sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff));
    const top = Math.max(4, ...rows.map(r => Math.abs(r.diff)));
    $('score').innerHTML = rows.length ? rows.map(r => `<div class="sc"><span>${r.name}</span><span class="ax"><i class="${r.diff < 0 ? 'n' : 'p'}" style="width:${Math.abs(r.diff) / top * 50}%"></i></span><span>${Math.abs(r.diff) < .5 ? 'match' : `${r.diff > 0 ? '+' : '−'}${Math.abs(r.diff).toFixed(1)}°`}</span></div>`).join('') + '<p class="fine">Closest first. Bars to the right mean the forecast is too warm, to the left too cold. This is one moment, not a long-term score.</p>' : '<p class="none">Needs both a station reading and a forecast.</p>';
  }

  function sunToday() {
    const d = D.extras?.daily; if (!d) return null;
    const i = d.time.findIndex(t => dayKey(t * 1000 + 12 * HOUR) === dayKey(Date.now()));
    return i < 0 ? null : { i, rise: d.sunrise[i] * 1000, set: d.sunset[i] * 1000, uv: d.uv_index_max[i] };
  }
  const band = (v, list) => list.find(([max]) => v <= max)[1];

  function renderTiles() {
    const t = thisHour(), v = k => ground(k) ?? mix(t, k)?.value, sun = sunToday(), a = D.air?.current, m = WX.moon(Date.now());
    const capeI = D.extras?.hourly.time.findIndex(x => x * 1000 === t), cape = capeI >= 0 ? Math.max(...D.extras.hourly.cape.slice(capeI, capeI + 24).filter(ok)) : null;
    const rain = combine(Object.fromEntries(Object.entries(D.series).map(([id, s]) => { let sum = 0, n = 0; for (let i = 0; i < 24; i++) { const p = s.get(t + i * HOUR)?.precip; if (ok(p)) { sum += p; n++; } } return [id, n >= 23 ? sum : null]; })));
    const T = [
      ['Rain, next 24 hours', rain && inch(rain.value), rain && `Sources range from ${inch(rain.min)} to ${inch(rain.max)}`],
      ['Wind', ok(v('wind')) && `${Math.round(v('wind'))} mph`, ok(v('gust')) && `Gusts to ${Math.round(v('gust'))} mph`],
      ['Humidity', ok(v('humidity')) && `${Math.round(v('humidity'))}%`, ok(v('dew')) && `Dew point ${deg(v('dew'))}`],
      ['Pressure', ok(v('pressure')) && `${v('pressure').toFixed(2)} inHg`, ''],
      ['Visibility', ok(ground('visibility')) && `${ground('visibility').toFixed(0)} mi`, 'Measured at stations'],
      ['Air quality', ok(a?.us_aqi) && `${Math.round(a.us_aqi)} AQI`, ok(a?.us_aqi) && `${band(a.us_aqi, [[50, 'Good'], [100, 'Moderate'], [150, 'Unhealthy for sensitive groups'], [200, 'Unhealthy'], [300, 'Very unhealthy'], [Infinity, 'Hazardous']])}, model estimate`],
      ['UV index, today’s peak', ok(sun?.uv) && Math.round(sun.uv), ok(sun?.uv) && band(Math.round(sun.uv), [[2, 'Low'], [5, 'Moderate'], [7, 'High'], [10, 'Very high'], [Infinity, 'Extreme']])],
      ['Storm energy, next 24 hours', ok(cape) && `${Math.round(cape)} J/kg`, ok(cape) && band(cape, [[299, 'Little fuel for thunderstorms'], [999, 'Weak storms possible'], [2499, 'Enough for strong storms'], [Infinity, 'Enough for severe storms']])],
      ['Sun', sun && hm(sun.rise), sun && `Sets at ${hm(sun.set)}`],
      ['Moon', m.name, `${m.lit}% lit`],
    ];
    $('tiles').innerHTML = T.map(([k, a, b]) => `<div><dt>${k}</dt><dd>${a || a === 0 ? esc(a) : 'n/a'}<small>${a || a === 0 ? esc(b || '') : ''}</small></dd></div>`).join('');
    const d = D.extras?.daily, today = dayKey(Date.now());
    if (d) draw($('pastRain'), d.time.map((x, i) => ({ x: x * 1000 + 12 * HOUR, value: d.precipitation_sum[i] })).filter(p => dayKey(p.x) < today).map(p => ({ ...p, label: `${dow(p.x)}, ${md(p.x)}`, tick: dow(p.x) })), { type: 'bar', unit: ' in', fmt: v => v.toFixed(2), zero: true, minTop: .1, name: 'Rain' });
    else $('pastRain').innerHTML = `<p class="none">${D.err.extras ? 'Past rainfall could not be loaded.' : 'Loading'}</p>`;
  }

  function renderText() {
    $('nwsText').innerHTML = D.periods?.length ? D.periods.slice(0, 5).map(p => `<p><b>${esc(p.name)}.</b> ${esc(p.detailedForecast)}</p>`).join('') : `<p class="none">${D.done.has('nws') ? 'The written forecast could not be loaded.' : 'Loading'}</p>`;
  }

  function renderSources() {
    const state = (key, good) => !D.done.has(key) ? 'Loading' : D.err[key] ? `Unavailable: ${D.err[key]}` : good;
    const n = id => D.series[id] ? 'Working' : 'No data returned';
    const rows = [
      ...SOURCES.filter(s => s.model).map(s => [s.name, 'Forecast model, through Open-Meteo', state('models', n(s.id))]),
      ['Weather Service', 'Official US forecast', state('nws', 'Working')], ['MET Norway', 'Forecast, first two to three days', state('met', 'Working')],
      ['Weather stations', 'Actual measurements, through the Weather Service', state('stations', `${D.stations?.length} reporting`)],
      ['Weather alerts', 'Official US watches and warnings', state('here', 'Working')],
      ['Air quality', 'Copernicus model, through Open-Meteo', state('air', 'Working')], ['Sun, UV, storm energy, past rain', 'Open-Meteo', state('extras', 'Working')],
    ];
    $('sources').innerHTML = `<table><thead><tr><th>Source</th><th>What it provides</th><th>Status</th></tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td class="wrap">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    $('updated').textContent = D.done.size === 8 ? `Updated ${hm(D.at)}. Refreshes every ten minutes while this page is open.` : 'Updating';
  }

  function options() {
    const i = PLACES.findIndex(p => p.name === place.name);
    $('place').innerHTML = PLACES.map((p, k) => `<option value="${k}" ${k === i ? 'selected' : ''}>${p.name}</option>`).join('') + (i < 0 ? `<option value="x" selected>${esc(place.name)}</option>` : '');
  }
  function go(p) { place = p; store.set('wx-place', p); options(); map.move(p); load(); }

  options();
  $('metrics').innerHTML = Object.entries(METRICS).map(([k, m]) => `<button type="button" data-k="${k}">${m.name}</button>`).join('');
  $('metrics').onclick = e => { if (e.target.dataset.k) { metric = e.target.dataset.k; if (D) renderHours(); } };
  $('place').onchange = e => { if (PLACES[e.target.value]) go(PLACES[e.target.value]); };
  $('refresh').onclick = () => { load(); map.refresh(); };
  $('locate').onclick = () => {
    const say = t => { $('notice').textContent = t; $('notice').hidden = false; };
    if (!navigator.geolocation) return say('This browser can’t share its location. Pick a place or click the map.');
    navigator.geolocation.getCurrentPosition(p => go({ name: 'My location', lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) }), () => say('Your location wasn’t available. Pick a place or click the map.'), { timeout: 10000 });
  };
  try { map.init(place, (lat, lon) => go({ name: `Map point ${lat.toFixed(2)}, ${lon.toFixed(2)}`, lat, lon })); } catch (e) { console.error(e); }
  let w = innerWidth;
  addEventListener('resize', () => { if (D && innerWidth !== w) { w = innerWidth; renderHours(); renderTiles(); } });
  const tick = () => { if (!document.hidden && D && Date.now() - D.at > 600e3) { load(); map.refresh(); } };
  setInterval(tick, 60e3);
  document.addEventListener('visibilitychange', tick);
  load();
})();
