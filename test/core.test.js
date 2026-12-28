// Run with: node --test
const test = require('node:test'), assert = require('node:assert/strict');
require('../js/core.js'); require('../js/sources.js');
const { HOUR, combine, daily, nextWet, moon, interp, dayKey, src } = WX;
const T0 = Date.parse('2026-12-28T05:00:00Z'); // midnight in Virginia

test('one wild source does not drag the combined value', () => {
  assert.equal(combine({ nws: 40, gfs: 41, icon: 42, gem: 70 }).value, 41.5);
});
test('ECMWF and MET Norway share one vote', () => {
  const c = combine({ ecmwf: 50, met: 52, gfs: 40, nws: 41 });
  assert.equal(c.votes.length, 3); assert.equal(c.value, 41); assert.equal(c.max, 52);
});
test('missing values are ignored, not treated as zero', () => {
  assert.equal(combine({ nws: null, gfs: undefined, icon: NaN }), null);
  assert.equal(combine({ nws: null, gfs: 0 }).value, 0);
});
test('a partial day gives no high, low or total', () => {
  const m = new Map(Array.from({ length: 10 }, (_, i) => [T0 + i * HOUR, { temp: 50, precip: .1 }]));
  const d = daily(m)['2026-12-28']; assert.equal(d.hi, null); assert.equal(d.precip, null);
});
test('days split at local midnight', () => {
  assert.equal(dayKey(T0 - 1), '2026-12-27'); assert.equal(dayKey(T0), '2026-12-28');
});
test('Open-Meteo rain moves to the hour it fell in; temperature does not', () => {
  const s = src.parseModels({ hourly: { time: [T0 / 1000, T0 / 1000 + 3600], temperature_2m_gfs_seamless: [30, 31], precipitation_gfs_seamless: [0, .2] } }).gfs;
  assert.equal(s.get(T0).precip, .2); assert.equal(s.get(T0).temp, 30); assert.equal(s.get(T0 + HOUR).temp, 31);
});
test('Weather Service six-hour rain is spread without changing the total', () => {
  const m = src.parseNws({ properties: { periods: [{ startTime: '2026-12-28T00:00:00-05:00', temperature: 40, temperatureUnit: 'F', windSpeed: '5 to 10 mph', probabilityOfPrecipitation: { value: null }, dewpoint: { value: 0 } }] } },
    { properties: { quantitativePrecipitation: { values: [{ validTime: '2026-12-28T06:00:00+00:00/PT6H', value: 25.4 }] } } });
  assert.ok(Math.abs([...m.values()].reduce((a, h) => a + (h.precip || 0), 0) - 1) < 1e-9);
  assert.equal(m.get(T0).wind, 10); assert.equal(m.get(T0).dew, 32); assert.equal(m.get(T0).pop, undefined);
});
test('MET Norway units convert, and six-hour steps are skipped', () => {
  const m = src.parseMet({ properties: { timeseries: [
    { time: '2026-12-28T05:00:00Z', data: { instant: { details: { air_temperature: 10, wind_speed: 10 } }, next_1_hours: { details: { precipitation_amount: 2.54 } } } },
    { time: '2026-12-30T06:00:00Z', data: { instant: { details: { air_temperature: 10 } }, next_6_hours: {} } }] } });
  assert.equal(m.size, 1); assert.equal(m.get(T0).temp, 50); assert.ok(Math.abs(m.get(T0).precip - .1) < 1e-9);
});
test('stale or empty station readings are not ground truth', () => {
  const o = (ts, v) => src.parseObs({ properties: { timestamp: ts, temperature: { value: v } } }, {}, T0);
  assert.equal(o('2026-12-28T04:30:00Z', 5).fresh, true); assert.equal(o('2026-12-27T20:00:00Z', 5).fresh, false); assert.equal(o('2026-12-28T04:30:00Z', null).fresh, false);
});
test('rain is announced only when half the independent sources agree', () => {
  const s = p => new Map([[T0, { precip: p }]]);
  assert.equal(nextWet({ nws: s(0), gfs: s(.1), icon: s(0) }, T0, 1), null);
  assert.equal(nextWet({ nws: s(.05), gfs: s(.1), icon: s(0) }, T0, 1).wet, 2);
});
test('future radar starts after now, stays in the run, and labels match the images', () => {
  const run = { t: T0 }, now = T0 + 2.2 * HOUR, six = WX.futureSteps(run, now, 6), all = WX.futureSteps(run, now, 18);
  assert.equal(six[0].t, T0 + 2.5 * HOUR); assert.equal(six[0].minute, 150);
  assert.ok(six.every(s => s.t > now && s.t <= now + 6 * HOUR && s.minute % 15 === 0));
  assert.equal(all.at(-1).minute, 1080);
  assert.deepEqual(WX.futureSteps({ t: now - 30 * HOUR }, now, 6), []);
});
test('interpolation and moon phase', () => {
  assert.equal(interp(new Map([[T0, { temp: 40 }], [T0 + HOUR, { temp: 50 }]]), T0 + HOUR / 2, 'temp'), 45);
  assert.equal(moon(Date.parse('2026-12-24T01:28:00Z')).name, 'Full moon');
});
