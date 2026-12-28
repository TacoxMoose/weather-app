(() => {
  const { esc } = WX.ui, $ = id => document.getElementById(id);
  const IEM = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/', IEM_BY = 'Radar and rainfall: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>';
  const LAYERS = {
    nexrad: { name: 'Radar, past and future', legend: 'dbz' },
    rainviewer: { name: 'RainViewer loop', legend: 'rv' },
    p1: { name: 'Rain, last hour', tile: `${IEM}q2-n1p-900913/{z}/{x}/{y}.png` },
    p24: { name: 'Rain, 24 hours', tile: `${IEM}q2-p24h-900913/{z}/{x}/{y}.png` },
    p48: { name: 'Rain, 48 hours', tile: `${IEM}q2-p48h-900913/{z}/{x}/{y}.png` },
    sat: { name: 'Satellite', tile: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_GeoColor/default/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png', max: 7, by: 'Satellite: NASA GIBS / NOAA GOES-East' },
  };
  const LEGEND = {
    dbz: 'Light<span class="ramp" style="background:linear-gradient(90deg,#04e9e7,#0300f4,#02fd02,#008e00,#fdf802,#fd9500,#fd0000,#bc0000)"></span>Heavy',
    rv: 'Light<span class="ramp" style="background:linear-gradient(90deg,#88ddee,#0077aa,#005588,#ffee00,#ff7700,#cc0000)"></span>Heavy. Coarser when zoomed in.',
  };
  let map, frames = [], cur = 0, timer = null, active = 'nexrad', now = 0, shown = [], me, alertLayer, stationLayer, token = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const tile = (url, max, by) => L.tileLayer(url, { opacity: 0, maxNativeZoom: max || 18, maxZoom: 13, attribution: by, zIndex: 5 });
  const clear = () => { stop(); shown.forEach(l => map.removeLayer(l)); shown = []; frames = []; $('badge').hidden = true; $('split').innerHTML = ''; };

  const clock = new Intl.DateTimeFormat('en-US', { timeZone: WX.TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const add = f => { if (!map.hasLayer(f.layer)) { f.layer.on('load', () => { f.ready = true; }); f.layer.addTo(map); shown.push(f.layer); } };

  function setFrame(i) {
    if (!frames.length) return;
    cur = (i + frames.length) % frames.length;
    add(frames[cur]); // frames load only when they're needed
    frames.forEach((f, k) => f.layer.setOpacity(k === cur ? .75 : 0));
    const f = frames[cur], m = Math.round((Date.now() - f.t) / 60e3);
    $('frame').value = cur;
    $('frameLabel').textContent = f.future ? clock.format(f.t) : m < 3 ? 'Latest' : `${m} min ago`;
    $('frame').setAttribute('aria-valuetext', (f.future ? 'Forecast, ' : 'Observed, ') + $('frameLabel').textContent);
    $('badge').hidden = !f.future;
    if (f.future) $('badge').textContent = `Forecast for ${clock.format(f.t)}. Not real radar.`;
  }
  function stop() { clearInterval(timer); timer = null; $('playBtn').textContent = 'Play'; }
  function play() {
    let since = Date.now();
    const pace = still.matches ? 1200 : 450;
    timer = setInterval(() => {
      for (let k = 1; k <= 3; k++) add(frames[(cur + k) % frames.length]);
      const next = frames[(cur + 1) % frames.length], waited = Date.now() - since;
      // Pause at the present and at the end; otherwise wait for the next image, but never get stuck on it.
      if (waited < (cur === now || cur === frames.length - 1 ? 1400 : pace) || (!next.ready && waited < 4000)) return;
      since = Date.now();
      setFrame(cur + 1);
    }, 150);
    $('playBtn').textContent = 'Pause';
  }

  // Minutes ahead of the present to show: every half hour to 6 hours, then hourly.
  async function addFuture(mine) {
    const hours = +$('ahead').value;
    if (!hours) return;
    try {
      const run = await WX.src.hrrr();
      if (mine !== token) return;
      const next = WX.futureSteps(run, Date.now(), hours).map(({ t, minute }) => ({
        t, future: true,
        layer: tile(`${IEM}hrrr::REFD-F${String(minute).padStart(4, '0')}-${run.stamp}/{z}/{x}/{y}.png`, 0, 'Forecast radar: NOAA HRRR, through <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>'),
      }));
      if (!next.length) throw new Error('the latest model run is too old');
      frames.push(...next);
      $('frame').max = frames.length - 1;
      split();
      $('legend').innerHTML += `. Forecast from NOAA’s HRRR model, ${clock.format(run.t)} run. Good for the general pattern, not exact spots or times.`;
    } catch (e) {
      if (mine === token) $('legend').append(`. Future radar didn't load (${e.message}).`);
    }
  }
  function split() {
    const past = now / (frames.length - 1 || 1) * 100;
    $('split').innerHTML = frames.length - 1 > now ? `<span style="width:${past}%">Observed</span><span>Forecast</span>` : '';
  }

  async function select(id, resume, keep) {
    const mine = ++token, L0 = LAYERS[id];
    active = id;
    clear();
    document.querySelectorAll('#layers button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === id));
    $('legend').innerHTML = LEGEND[L0.legend] || (id === 'sat' ? 'Cloud cover from the GOES-East satellite.' : 'Radar-based estimate. Blue is the least, then green and yellow, with orange and red the most.');
    $('play').style.display = L0.tile ? 'none' : '';
    $('aheadWrap').hidden = id !== 'nexrad';
    if (L0.tile) {
      const l = tile(L0.tile, L0.max, L0.by || IEM_BY);
      watch(l, L0.name); l.setOpacity(.75); l.addTo(map); shown.push(l);
      return;
    }
    let next;
    if (id === 'nexrad') {
      const at = Date.now();
      next = Array.from({ length: 12 }, (_, k) => {
        const m = 55 - k * 5;
        return { t: at - m * 60e3, layer: tile(`${IEM}nexrad-n0q-900913${m ? `-m${String(m).padStart(2, '0')}m` : ''}/{z}/{x}/{y}.png?t=${Math.floor(at / 300e3)}`, 0, IEM_BY) };
      });
    } else {
      try {
        const j = await WX.src.rainviewer();
        next = j.radar.past.map(f => ({ t: f.time * 1000, layer: tile(`${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, 7, 'Radar: <a href="https://www.rainviewer.com/">RainViewer</a>') }));
      } catch (e) {
        if (mine === token) $('legend').textContent = `RainViewer didn't load (${e.message}). Try the US radar loop.`;
        return;
      }
    }
    if (mine !== token) return; // another layer was picked while this one loaded
    frames = next;
    now = frames.length - 1;
    $('frame').max = now;
    watch(frames.at(-1).layer, L0.name);
    setFrame(now);
    if (id === 'nexrad') await addFuture(mine);
    if (mine !== token) return;
    if (keep) setFrame(frames.reduce((b, f, k) => Math.abs(f.t - keep) < Math.abs(frames[b].t - keep) ? k : b, now));
    if (resume && !timer) play();
  }

  // Say so when a layer's images fail, so a blank map isn't mistaken for dry weather.
  function watch(layer, name) {
    let bad = 0, good = 0;
    layer.on('tileload', () => good++);
    layer.on('tileerror', () => { if (++bad === 3 && !good) $('legend').textContent = `${name} isn't loading right now. A blank map here does not mean dry weather.`; });
  }

  function init(place, onPick) {
    if (!globalThis.L) { $('map').textContent = 'The map library did not load.'; return; }
    map = L.map('map', { minZoom: 5, maxZoom: 13 }).setView([place.lat, place.lon], 8);
    // USGS public map: no key. The map stops at the zoom these tiles reach.
    L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { className: 'base', maxZoom: 13, attribution: 'Map: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a>' }).addTo(map);
    alertLayer = L.layerGroup().addTo(map); stationLayer = L.layerGroup().addTo(map);
    me = L.circleMarker([place.lat, place.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#d6127e', fillOpacity: 1 }).addTo(map);
    map.on('click', e => onPick(+e.latlng.lat.toFixed(4), +e.latlng.wrap().lng.toFixed(4)));
    $('layers').innerHTML = Object.entries(LAYERS).map(([k, l]) => `<button type="button" data-k="${k}">${l.name}</button>`).join('');
    $('layers').onclick = e => { const k = e.target.dataset.k; if (k) select(k); };
    $('playBtn').onclick = () => timer ? stop() : frames.length && play();
    $('frame').oninput = e => { stop(); setFrame(+e.target.value); };
    $('ahead').onchange = () => select('nexrad', !!timer);
    $('showAlerts').onchange = e => e.target.checked ? alertLayer.addTo(map) : map.removeLayer(alertLayer);
    $('showStations').onchange = e => e.target.checked ? stationLayer.addTo(map) : map.removeLayer(stationLayer);
    select('nexrad');
  }

  const move = p => { if (!map) return; me.setLatLng([p.lat, p.lon]); if (!map.getBounds().pad(-.1).contains([p.lat, p.lon])) map.setView([p.lat, p.lon]); };
  function setAlerts(list) {
    if (!map) return;
    alertLayer.clearLayers();
    L.geoJSON(list.filter(f => f.geometry), {
      style: f => ({ color: /Extreme|Severe/.test(f.properties.severity) ? '#dc3c3d' : '#f2a600', weight: 2, fillOpacity: .08 }),
      onEachFeature: (f, l) => l.bindTooltip(esc(f.properties.event), { sticky: true }),
    }).addTo(alertLayer);
  }
  function setStations(list) {
    if (!map) return;
    stationLayer.clearLayers();
    for (const s of list) L.marker([s.lat, s.lon], { icon: L.divIcon({ className: 'pin', html: `${Math.round(s.temp)}°`, iconSize: [40, 24] }), alt: `${s.name} ${Math.round(s.temp)} degrees` }).bindTooltip(esc(s.name)).addTo(stationLayer);
  }
  WX.map = { init, move, setAlerts, setStations, refresh: () => map && select(active, !!timer, frames[cur]?.future ? frames[cur].t : null) };
})();
