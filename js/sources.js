// One adapter per provider. Each turns its reply into the same shape:
// Map(hour start in ms -> {temp F, feels, humidity, dew, precip in, snow in, pop %, cloud %, pressure inHg, wind mph, gust mph})
(() => {
  const { HOUR, SOURCES, ok, cToF, mmToIn, kmhToMph, msToMph, paToInHg, miles } = WX;
  const hour = t => Math.floor(t / HOUR) * HOUR;

  async function getJSON(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(r.status === 429 ? 'Free daily or hourly limit reached, try later' : `HTTP ${r.status}`);
    return r.json();
  }

  function put(map, t, fields) {
    const h = map.get(t) || {};
    for (const k in fields) if (ok(fields[k])) h[k] = fields[k];
    map.set(t, h);
  }

  // --- Open-Meteo: five national models in one request
  const OM = {
    temp: 'temperature_2m', feels: 'apparent_temperature', humidity: 'relative_humidity_2m', dew: 'dew_point_2m',
    precip: 'precipitation', snow: 'snowfall', pop: 'precipitation_probability', cloud: 'cloud_cover',
    pressure: 'pressure_msl', wind: 'wind_speed_10m', gust: 'wind_gusts_10m',
  };
  // Open-Meteo stamps these with the END of the hour they cover; the others use the start.
  const ENDS = new Set(['precip', 'snow', 'pop', 'gust']);
  const IMPERIAL = 'temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timeformat=unixtime&timezone=America%2FNew_York';

  function parseModels(j) {
    const out = {};
    for (const s of SOURCES.filter(s => s.model)) {
      const map = new Map();
      for (const [key, name] of Object.entries(OM)) {
        const vals = j.hourly[`${name}_${s.model}`];
        if (!vals) continue;
        j.hourly.time.forEach((sec, i) => {
          if (!ok(vals[i])) return;
          const v = key === 'pressure' ? vals[i] * 0.02953 : vals[i];
          put(map, sec * 1000 - (ENDS.has(key) ? HOUR : 0), { [key]: v });
        });
      }
      if (map.size) out[s.id] = map;
    }
    return out;
  }
  const models = async (lat, lon) => parseModels(await getJSON(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${Object.values(OM)}&models=${SOURCES.filter(s => s.model).map(s => s.model)}&forecast_days=8&${IMPERIAL}`));

  const extras = async (lat, lon) => getJSON(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=sunrise,sunset,uv_index_max,precipitation_sum&hourly=cape&past_days=7&forecast_days=7&${IMPERIAL}`);

  const air = async (lat, lon) => getJSON(
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5,ozone&timezone=America%2FNew_York`);

  // --- MET Norway
  function parseMet(j) {
    const map = new Map();
    for (const p of j.properties.timeseries) {
      const d = p.data.instant.details, next = p.data.next_1_hours;
      if (!next) continue; // six-hour steps from here on
      put(map, Date.parse(p.time), {
        temp: cToF(d.air_temperature), humidity: d.relative_humidity, cloud: d.cloud_area_fraction,
        pressure: ok(d.air_pressure_at_sea_level) ? d.air_pressure_at_sea_level * 0.02953 : null,
        wind: msToMph(d.wind_speed), precip: mmToIn(next.details?.precipitation_amount),
      });
    }
    return map;
  }
  const met = async (lat, lon) => parseMet(await getJSON(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`));

  // --- National Weather Service
  const NWS = 'https://api.weather.gov';
  const isoHours = s => { const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(s) || []; return (+m[1] || 0) * 24 + (+m[2] || 0); };

  // Grid amounts cover several hours ("2026-12-28T12:00:00+00:00/PT6H"); spread them evenly.
  function spread(map, layer, key) {
    for (const { validTime, value } of layer?.values || []) {
      const [start, dur] = validTime.split('/'), n = Math.max(1, isoHours(dur));
      for (let i = 0; i < n; i++) put(map, hour(Date.parse(start)) + i * HOUR, { [key]: mmToIn(value) === null ? null : mmToIn(value) / n });
    }
  }
  function hold(map, layer, key, conv = v => v) {
    for (const { validTime, value } of layer?.values || []) {
      const [start, dur] = validTime.split('/'), n = Math.max(1, isoHours(dur));
      for (let i = 0; i < n; i++) put(map, hour(Date.parse(start)) + i * HOUR, { [key]: ok(value) ? conv(value) : null });
    }
  }
  function parseNws(hourly, grid) {
    const map = new Map();
    for (const p of hourly.properties.periods) {
      const w = /(\d+)(?:\s*to\s*(\d+))?/.exec(p.windSpeed || '');
      put(map, hour(Date.parse(p.startTime)), {
        temp: p.temperatureUnit === 'C' ? cToF(p.temperature) : p.temperature, pop: p.probabilityOfPrecipitation?.value,
        humidity: p.relativeHumidity?.value, dew: cToF(p.dewpoint?.value), wind: w ? +(w[2] || w[1]) : null,
      });
    }
    if (grid) {
      const g = grid.properties;
      spread(map, g.quantitativePrecipitation, 'precip');
      spread(map, g.snowfallAmount, 'snow');
      hold(map, g.skyCover, 'cloud');
      hold(map, g.windGust, 'gust', kmhToMph);
      hold(map, g.apparentTemperature, 'feels', cToF);
    }
    return map;
  }

  async function nws(lat, lon) {
    const p = (await getJSON(`${NWS}/points/${lat},${lon}`)).properties;
    const soft = u => getJSON(u).catch(() => null);
    const [hourly, grid, text] = await Promise.all([getJSON(p.forecastHourly), soft(p.forecastGridData), soft(p.forecast)]);
    return { map: parseNws(hourly, grid), periods: text?.properties.periods || [] };
  }

  function parseObs(j, st, now = Date.now()) {
    const o = j.properties, t = Date.parse(o.timestamp), temp = cToF(o.temperature?.value);
    return {
      ...st, t, temp, fresh: temp !== null && now - t < 2 * HOUR, text: o.textDescription || '',
      feels: cToF(o.windChill?.value ?? o.heatIndex?.value) ?? temp, dew: cToF(o.dewpoint?.value), humidity: o.relativeHumidity?.value,
      wind: kmhToMph(o.windSpeed?.value), gust: kmhToMph(o.windGust?.value), dir: o.windDirection?.value,
      pressure: paToInHg(o.seaLevelPressure?.value ?? o.barometricPressure?.value),
      visibility: ok(o.visibility?.value) ? o.visibility.value / 1609.344 : null, rain1h: mmToIn(o.precipitationLastHour?.value),
    };
  }
  async function stations(lat, lon) {
    const p = (await getJSON(`${NWS}/points/${lat},${lon}`)).properties;
    const list = (await getJSON(p.observationStations)).features.map(f => {
      const [x, y] = f.geometry.coordinates;
      return { id: f.properties.stationIdentifier, name: f.properties.name, lat: y, lon: x, miles: miles(lat, lon, y, x) };
    }).sort((a, b) => a.miles - b.miles).slice(0, 8);
    const got = await Promise.allSettled(list.map(async s => parseObs(await getJSON(`${NWS}/stations/${s.id}/observations/latest`), s)));
    const obs = got.filter(r => r.status === 'fulfilled').map(r => r.value).filter(o => o.fresh);
    if (!obs.length) throw new Error('No station has reported in the last two hours');
    return obs;
  }

  const alertsHere = async (lat, lon) => (await getJSON(`${NWS}/alerts/active?point=${lat},${lon}`)).features;
  const alertsRegion = async () => (await getJSON(`${NWS}/alerts/active?area=DC,MD,VA`)).features;
  const rainviewer = () => getJSON('https://api.rainviewer.com/public/weather-maps.json');

  // The last image of a run is published last, so its run is known to be complete.
  async function hrrr() {
    const j = await getJSON('https://mesonet.agron.iastate.edu/data/gis/images/4326/hrrr/refd_1080.json'), t = Date.parse(j.model_init_utc);
    if (!ok(t)) throw new Error('unexpected reply');
    return { t, stamp: new Date(t).toISOString().replace(/\D/g, '').slice(0, 12) };
  }

  WX.src = { hrrr, models, extras, air, met, nws, stations, alertsHere, alertsRegion, rainviewer, parseModels, parseMet, parseNws, parseObs };
})();
