// Pure functions: units, combining sources, daily roll-ups. No DOM, no network.
(() => {
  const HOUR = 3600e3, TZ = 'America/New_York';

  // "family" groups sources that aren't independent; each family gets one vote.
  const SOURCES = [
    { id: 'nws', name: 'Weather Service', family: 'nws' },
    { id: 'gfs', name: 'US (HRRR/GFS)', family: 'gfs', model: 'gfs_seamless' },
    { id: 'ecmwf', name: 'European (ECMWF)', family: 'ecmwf', model: 'ecmwf_ifs025' },
    { id: 'icon', name: 'German (ICON)', family: 'icon', model: 'icon_seamless' },
    { id: 'gem', name: 'Canadian (GEM)', family: 'gem', model: 'gem_seamless' },
    { id: 'ukmo', name: 'UK Met Office', family: 'ukmo', model: 'ukmo_seamless' },
    { id: 'met', name: 'MET Norway', family: 'ecmwf' },
  ];
  const familyOf = Object.fromEntries(SOURCES.map(s => [s.id, s.family]));

  const ok = v => typeof v === 'number' && Number.isFinite(v);
  const cToF = c => ok(c) ? c * 9 / 5 + 32 : null;
  const mmToIn = v => ok(v) ? v / 25.4 : null;
  const kmhToMph = v => ok(v) ? v / 1.609344 : null;
  const msToMph = v => ok(v) ? v * 2.236936 : null;
  const paToInHg = v => ok(v) ? v / 3386.389 : null;

  const median = list => {
    const a = list.filter(ok).sort((x, y) => x - y), m = a.length >> 1;
    return a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : null;
  };

  // values: {sourceId: number|null} -> {value, min, max, n, families}
  function combine(values) {
    const fam = {}, all = [];
    for (const [id, v] of Object.entries(values)) {
      if (!ok(v)) continue;
      all.push(v);
      (fam[familyOf[id] || id] ||= []).push(v);
    }
    if (!all.length) return null;
    const votes = Object.values(fam).map(f => f.reduce((a, b) => a + b) / f.length);
    return { value: median(votes), min: Math.min(...all), max: Math.max(...all), n: all.length, votes };
  }

  // series: {sourceId: Map(hourMs -> {temp, precip, ...})}
  function at(series, t, key) {
    const out = {};
    for (const [id, map] of Object.entries(series)) {
      const v = map.get(t)?.[key];
      if (ok(v)) out[id] = v;
    }
    return out;
  }

  // Linear interpolation between the two hours around t.
  function interp(map, t, key) {
    const h = Math.floor(t / HOUR) * HOUR, a = map.get(h)?.[key], b = map.get(h + HOUR)?.[key];
    if (!ok(a)) return null;
    return ok(b) ? a + (b - a) * (t - h) / HOUR : a;
  }

  const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayKey = t => dayFmt.format(new Date(t));

  // Totals and extremes need (nearly) the whole day, otherwise a source that
  // starts at noon would report a false low or a short rain total.
  const FULL_DAY = 20;
  function daily(map) {
    const days = {};
    for (const [t, h] of map) {
      const d = days[dayKey(t)] ||= { temp: [], precip: [], snow: [], pop: [], cloud: [], wind: [] };
      for (const k in d) if (ok(h[k])) d[k].push(h[k]);
    }
    const out = {};
    for (const [k, d] of Object.entries(days)) {
      const full = a => a.length >= FULL_DAY, sum = a => a.reduce((x, y) => x + y, 0);
      out[k] = {
        hi: full(d.temp) ? Math.max(...d.temp) : null, lo: full(d.temp) ? Math.min(...d.temp) : null,
        precip: full(d.precip) ? sum(d.precip) : null, snow: full(d.snow) ? sum(d.snow) : null,
        pop: d.pop.length ? Math.max(...d.pop) : null,
        cloud: d.cloud.length ? sum(d.cloud) / d.cloud.length : null,
        wind: full(d.wind) ? Math.max(...d.wind) : null,
      };
    }
    return out;
  }

  function agreement(c) {
    if (!c || c.n < 3) return 'Too few sources to compare';
    const s = c.max - c.min;
    return s <= 5 ? 'Sources agree closely' : s <= 10 ? 'Some disagreement' : 'Wide disagreement';
  }

  const WET = 0.01; // inches in an hour
  function condition({ precip, snow, cloud }) {
    if (ok(snow) && snow >= 0.05) return 'snow';
    if (ok(precip) && precip >= WET) return 'rain';
    if (!ok(cloud)) return 'unknown';
    return cloud < 25 ? 'clear' : cloud < 70 ? 'partly' : 'cloudy';
  }

  // First hour in which at least half the independent sources have rain or snow.
  function nextWet(series, from, hours) {
    for (let i = 0; i < hours; i++) {
      const t = from + i * HOUR, c = combine(at(series, t, 'precip'));
      if (!c || c.votes.length < 2) continue;
      const wet = c.votes.filter(v => v >= WET).length;
      if (wet * 2 >= c.votes.length) {
        const snow = combine(at(series, t, 'snow'));
        return { t, wet, of: c.votes.length, snow: !!snow && snow.value >= 0.05 };
      }
    }
    return null;
  }

  function moon(t) {
    const syn = 29.530588853, age = (((t - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % syn + syn) % syn;
    const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
    return { name: names[Math.round(age / syn * 8) % 8], lit: Math.round((1 - Math.cos(2 * Math.PI * age / syn)) * 50) };
  }

  function miles(aLat, aLon, bLat, bLon) {
    const r = Math.PI / 180, x = (bLon - aLon) * r * Math.cos((aLat + bLat) / 2 * r), y = (bLat - aLat) * r;
    return Math.hypot(x, y) * 3958.8;
  }

  // Which forecast minutes of a model run lie ahead of now, up to `hours`.
  // HRRR images come every 15 minutes, to 18 hours after the run starts.
  function futureSteps(run, now, hours) {
    const out = [], Q = 15 * 60e3;
    for (let t = Math.ceil((now + Q) / (HOUR / 2)) * HOUR / 2; t <= now + hours * HOUR; t += t < now + 6 * HOUR || t % HOUR ? HOUR / 2 : HOUR) {
      const minute = (t - run.t) / 60e3;
      if (minute >= 0 && minute <= 1080) out.push({ t, minute });
    }
    return out;
  }

  globalThis.WX = { futureSteps, HOUR, TZ, SOURCES, WET, ok, cToF, mmToIn, kmhToMph, msToMph, paToInHg, median, combine, at, interp, dayKey, daily, agreement, condition, nextWet, moon, miles };
})();
