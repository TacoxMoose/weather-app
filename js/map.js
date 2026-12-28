(() => {
  const { esc } = WX.ui, $ = id => document.getElementById(id);
  const IEM = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/', IEM_BY = 'Radar and rainfall: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>';
  const LAYERS = {
    nexrad: { name: 'US radar loop', legend: 'dbz' },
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
  let map, frames = [], cur = 0, timer = null, active = 'nexrad', shown = [], me, alertLayer, stationLayer, token = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const tile = (url, max, by) => L.tileLayer(url, { opacity: 0, maxNativeZoom: max || 18, maxZoom: 13, attribution: by, zIndex: 5 });
  const clear = () => { stop(); shown.forEach(l => map.removeLayer(l)); shown = []; frames = []; };

  function setFrame(i) {
    if (!frames.length) return;
    cur = (i + frames.length) % frames.length;
    // The first frame shown loads at once; the rest load as the loop reaches them.
    frames.forEach((f, k) => { if (k === cur && !map.hasLayer(f.layer)) { f.layer.addTo(map); shown.push(f.layer); } f.layer.setOpacity(k === cur ? .75 : 0); });
    $('frame').value = cur;
    const m = Math.round((Date.now() - frames[cur].t) / 60e3);
    $('frameLabel').textContent = m < 3 ? 'Latest' : `${m} min ago`;
  }
  function stop() { clearInterval(timer); timer = null; $('playBtn').textContent = 'Play'; }
  function play() {
    frames.forEach(f => { if (!map.hasLayer(f.layer)) { f.layer.addTo(map); shown.push(f.layer); } });
    let hold = 0;
    timer = setInterval(() => { if (cur === frames.length - 1 && hold++ < 3) return; hold = 0; setFrame(cur + 1); }, still.matches ? 1200 : 450);
    $('playBtn').textContent = 'Pause';
  }

  async function select(id, resume) {
    const mine = ++token, L0 = LAYERS[id];
    active = id;
    clear();
    document.querySelectorAll('#layers button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === id));
    $('legend').innerHTML = LEGEND[L0.legend] || (id === 'sat' ? 'Cloud cover from the GOES-East satellite.' : 'Radar-based estimate. Brighter colours mean more rain.');
    $('play').hidden = !!L0.tile;
    $('play').style.display = L0.tile ? 'none' : '';
    if (L0.tile) {
      const l = tile(L0.tile, L0.max, L0.by || IEM_BY);
      watch(l, L0.name); l.setOpacity(.75); l.addTo(map); shown.push(l);
      return;
    }
    let next;
    if (id === 'nexrad') {
      const now = Date.now();
      next = Array.from({ length: 12 }, (_, k) => {
        const m = 55 - k * 5;
        return { t: now - m * 60e3, layer: tile(`${IEM}nexrad-n0q-900913${m ? `-m${String(m).padStart(2, '0')}m` : ''}/{z}/{x}/{y}.png?t=${Math.floor(now / 300e3)}`, 0, IEM_BY) };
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
    $('frame').max = frames.length - 1;
    watch(frames.at(-1).layer, L0.name);
    setFrame(frames.length - 1);
    if (resume) play();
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
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const base = () => `https://{s}.basemaps.cartocdn.com/${dark.matches ? 'dark_all' : 'light_all'}/{z}/{x}/{y}{r}.png`;
    const b = L.tileLayer(base(), { subdomains: 'abcd', maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>' }).addTo(map);
    dark.addEventListener('change', () => b.setUrl(base()));
    alertLayer = L.layerGroup().addTo(map); stationLayer = L.layerGroup().addTo(map);
    me = L.circleMarker([place.lat, place.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#d6127e', fillOpacity: 1 }).addTo(map);
    map.on('click', e => onPick(+e.latlng.lat.toFixed(4), +e.latlng.wrap().lng.toFixed(4)));
    $('layers').innerHTML = Object.entries(LAYERS).map(([k, l]) => `<button type="button" data-k="${k}">${l.name}</button>`).join('');
    $('layers').onclick = e => { const k = e.target.dataset.k; if (k) select(k); };
    $('playBtn').onclick = () => timer ? stop() : frames.length && play();
    $('frame').oninput = e => { stop(); setFrame(+e.target.value); };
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
  WX.map = { init, move, setAlerts, setStations, refresh: () => map && select(active, !!timer) };
})();
