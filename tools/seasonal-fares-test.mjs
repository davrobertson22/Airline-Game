// Seasonal fares — peak and off-peak fares (models/seasonalFares.js,
// docs/seasonal-fares-design.md).
//
// Pins: nothing set is byte-identical; months are banded from the pair's own
// seasonal curve; the fare moves by the setting and stops at the class cap;
// a pair's override beats the airline's; the tick and the preview move
// together; the reducer stores, cleans and clears; smart rivals raise
// peak fares inside their band and other worlds' rivals do not.
//
//   node --import ./tools/_register-loader.mjs tools/seasonal-fares-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.window ??= {
  localStorage: globalThis.localStorage,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
};

const { getAircraftType } = await import('../src/data/aircraft.js');
const SF = await import('../src/models/seasonalFares.js');
const SIM = await import('../src/utils/simulation.js');
const { getSeasonalProfile, buildCompetitorOffer, buildRouteMarket, rivalSeasonalFareMultiple } = await import('../src/models/demand.js');
const { fareBand } = await import('../src/models/rivalBrain.js');
const { projectRouteAddition } = await import('../src/models/pairShare.js');
const { gameReducer } = await import('../src/store/GameContext.jsx');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
  finally { SF.setSeasonalFares(null); }
}

const jet = getAircraftType('a320neo');
const FARE = Math.round(SIM.referencePrice('SYD', 'MEL'));
const mkAc = (id) => ({ id, typeId: jet.id, name: id, tailNumber: `VH-${id}`, status: 'assigned',
  ownershipType: 'owned', ageWeeks: 40, config: { economy: jet.seats } });
const route = { id: 'rMEL', origin: 'SYD', destination: 'MEL', stops: ['SYD', 'MEL'], aircraftId: 'a',
  weeklyFrequency: 14, weeksOpen: 40, hub: 'SYD', ticketPrice: FARE, classPrices: { economy: FARE } };
const airline = (month, over = {}) => ({
  fleet: [mkAc('a')], routes: [route], cargoRoutes: [], charters: [],
  routePricing: { 'MEL-SYD': { economy: FARE } }, gates: { SYD: 40, MEL: 10 },
  hubs: { SYD: { tier: 2, tierSince: 0 } }, hub: 'SYD', competitors: [], encroachments: {},
  gameDate: { month }, absWeek: 40, week: 40, year: 1, cash: 1e9, ...over,
});
const bands = SF.seasonBands(getSeasonalProfile('SYD', 'MEL'));
const PEAK = bands.indexOf('peak');
const OFF = bands.indexOf('offPeak');
const tickRev = (st) => SIM.weeklyTick(st).routeResults.find(x => x.routeId === 'rMEL').revenue;
const projRev = (st) => projectRouteAddition(st, { origin: 'SYD', destination: 'MEL', aircraft: st.fleet[0],
  weeklyFrequency: 14, ticketPrice: FARE, classPrices: { economy: FARE }, replacesRouteId: 'rMEL' }).mature.revenue;

console.log('seasonal fares');

test('the fixture pair has peak and off-peak months', () => {
  assert.ok(PEAK > 0 && OFF > 0, bands.join(','));
});

test('bands come from the pair\'s own curve', () => {
  assert.equal(SF.seasonBand(1.10), 'peak');
  assert.equal(SF.seasonBand(1.09), 'shoulder');
  assert.equal(SF.seasonBand(0.90), 'offPeak');
  assert.equal(SF.seasonBand(1), 'shoulder');
});

test('nothing set: the multiplier is 1 and the route is the same object', () => {
  assert.equal(SIM.seasonalFareMultiplier('SYD', 'MEL', PEAK), 1);
  assert.equal(SIM.seasonalRoute(route, PEAK), route);
  assert.equal(SF.cleanSeasonalFares({ peakPct: 0, offPeakPct: 0 }), null);
});

test('nothing set: the tick is byte-identical', () => {
  const a = JSON.stringify(SIM.weeklyTick(airline(PEAK)).routeResults);
  const b = JSON.stringify(SIM.weeklyTick(airline(PEAK, { seasonalFares: undefined })).routeResults);
  assert.equal(a, b);
});

test('settings are stepped and clamped', () => {
  assert.deepEqual(SF.cleanSeasonalFares({ peakPct: 33, offPeakPct: -99 }), { peakPct: 35, offPeakPct: -40 });
  assert.deepEqual(SF.cleanSeasonalFares({ peakPct: -10, offPeakPct: 10 }), null);
  assert.deepEqual(SF.cleanSeasonalFares({ byPair: { 'MEL-SYD': { peakPct: 0, offPeakPct: 0 }, junk: {} } }),
    { byPair: { 'MEL-SYD': { peakPct: 0, offPeakPct: 0 } } });
});

test('peak, off-peak and shoulder fares; the class cap still holds', () => {
  SF.setSeasonalFares({ seasonalFares: { peakPct: 20, offPeakPct: -20 } });
  assert.equal(SIM.seasonalRoute(route, PEAK).classPrices.economy, Math.round(FARE * 1.2));
  assert.equal(SIM.seasonalRoute(route, OFF).classPrices.economy, Math.round(FARE * 0.8));
  const shoulder = bands.indexOf('shoulder');
  if (shoulder > 0) assert.equal(SIM.seasonalRoute(route, shoulder), route);
  const capped = { ...route, classPrices: { economy: SIM.maxClassPrice(FARE, 'economy') } };
  SF.setSeasonalFares({ seasonalFares: { peakPct: 40 } });
  assert.equal(SIM.seasonalRoute(capped, PEAK).classPrices.economy, SIM.maxClassPrice(FARE, 'economy'));
});

test('pricing a route twice for the same month does not compound', () => {
  SF.setSeasonalFares({ seasonalFares: { peakPct: 20 } });
  const once = SIM.seasonalRoute(route, PEAK);
  assert.equal(SIM.seasonalRoute(once, PEAK), once);
});

test('a pair\'s own setting beats the airline\'s', () => {
  const cfg = { peakPct: 20, byPair: { 'MEL-SYD': { peakPct: 0, offPeakPct: -10 } } };
  assert.equal(SIM.seasonalFareMultiplier('SYD', 'MEL', PEAK, cfg), 1);
  assert.equal(SIM.seasonalFareMultiplier('SYD', 'MEL', OFF, cfg), 0.9);
});

test('the tick charges the month\'s fare, and the preview agrees', () => {
  const set = { seasonalFares: { peakPct: 20, offPeakPct: -20 } };
  for (const m of [PEAK, OFF]) {
    const t0 = tickRev(airline(m)), t1 = tickRev(airline(m, set));
    const p0 = projRev(airline(m)), p1 = projRev(airline(m, set));
    assert.ok(m === PEAK ? t1 > t0 : t1 < t0, `tick month ${m}: ${t0} → ${t1}`);
    assert.ok(Math.abs(t1 / t0 - p1 / p0) < 0.01, `month ${m}: tick ×${(t1 / t0).toFixed(3)} vs preview ×${(p1 / p0).toFixed(3)}`);
  }
});

test('SET_SEASONAL_FARES and SET_PAIR_SEASONAL_FARES store, clean and clear', () => {
  let st = airline(PEAK);
  st = gameReducer(st, { type: 'SET_SEASONAL_FARES', peakPct: 22, offPeakPct: -11 });
  assert.deepEqual(st.seasonalFares, { peakPct: 20, offPeakPct: -10 });
  st = gameReducer(st, { type: 'SET_PAIR_SEASONAL_FARES', routeIds: ['rMEL'], setting: { peakPct: 30, offPeakPct: 0 } });
  assert.deepEqual(st.seasonalFares.byPair, { 'MEL-SYD': { peakPct: 30, offPeakPct: 0 } });
  st = gameReducer(st, { type: 'SET_PAIR_SEASONAL_FARES', routeIds: ['rMEL'], setting: null });
  assert.equal(st.seasonalFares.byPair, undefined);
  st = gameReducer(st, { type: 'SET_SEASONAL_FARES', peakPct: 0, offPeakPct: 0 });
  assert.equal('seasonalFares' in st, false);
});

test('smart rivals raise fares in peak months, inside their band; other worlds\' rivals do not', () => {
  const rival = { id: 'x', tier: 'legacy', baseQualityScore: 60, homeHub: 'SYD',
    routes: { 'MEL-SYD': { frequency: 14, priceMultiplier: 1.04, seats: 180 } } };
  const offerAt = (m) => buildCompetitorOffer(rival, buildRouteMarket('SYD', 'MEL', { month: m })).economyPrice;
  const plainPeak = offerAt(PEAK);
  SF.setSeasonalFares({ smartRivalsWorld: true });
  const smartPeak = offerAt(PEAK), smartOff = offerAt(OFF);
  assert.ok(smartPeak > plainPeak);
  SF.setSeasonalFares(null);
  const plainOff = offerAt(OFF);
  SF.setSeasonalFares({ smartRivalsWorld: true });
  assert.equal(smartOff, plainOff);   // peak only: yield management handles soft months
  const band = fareBand(rival, 1);
  const pv = getSeasonalProfile('SYD', 'MEL')[PEAK];
  assert.ok(rivalSeasonalFareMultiple(rival, 1.04, pv) <= Math.max(1.04, band.ceiling) + 1e-9);
  SF.setSeasonalFares(null);
  assert.equal(offerAt(PEAK), plainPeak);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
