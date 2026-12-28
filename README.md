# DMV weather desk

Radar, rainfall, forecasts and alerts for DC, Maryland and Virginia in one page. It opens on Fairfax, needs no account or API key, and has no ads.

## Open it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

It is a static site with no build step, so GitHub Pages can host it as is.

## How sources are combined

| Source | Used for |
|---|---|
| National Weather Service | Official forecast, alerts, station measurements |
| Open-Meteo | US (HRRR/GFS), European, German, Canadian and UK models; air quality, UV, sun times, past rain |
| MET Norway | Short-range forecast |
| Iowa Environmental Mesonet | US radar loop, rainfall totals |
| NOAA HRRR model (through Iowa Mesonet) | Future radar, up to 18 hours ahead |
| RainViewer | Second radar loop |
| NASA GIBS | GOES-East satellite |
| USGS The National Map | Background map |

- The combined forecast is the **median**, so one outlier can't drag it. The lowest and highest source are always shown.
- MET Norway builds on the European model outside the Nordics, so those two share one vote.
- Current conditions come from real thermometers: the middle reading of the three nearest stations that reported in the last two hours.
- "Ground truth" compares each forecast with those readings at the moment they were taken.
- If a source fails, the page carries on with the rest and says which one is missing.

For safety decisions, use [weather.gov/lwx](https://www.weather.gov/lwx/).

## Code

- `js/core.js`: units, combining sources, daily totals
- `js/sources.js`: one adapter per provider
- `js/map.js`, `js/charts.js`, `js/app.js`: map, charts, page
- `vendor/leaflet`: Leaflet 1.9.4 (BSD-2-Clause)

Run the tests with `node --test`.
