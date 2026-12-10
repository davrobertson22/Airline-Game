// Network map ↔ Finance agreement.
//
// The Network tab's map + "ALL ROUTES" table used to run its OWN bare
// simulateRoute(route, aircraft, gameDate) — no labor, no fuel multiplier, no
// encroachment / human-rival challengers, no fleet utilisation, no satisfaction,
// no live events, and (cargo) no shared-lane demand pool. On a contested trunk
// route that means the map hands the player the ENTIRE demand pool: every busy
// route pins at a 100% load factor with an inflated profit, while Dashboard ▸ Top
// Routes and Finance ▸ By Route — which both read the canonical projectWeek pass
// — correctly show ~87%. Same airline, same week, three different numbers.
//
// This suite renders the REAL component (SSR, no mocks) and asserts every load
// factor and profit in its table matches the engine projection cell for cell.
//
//   node --import ./tools/_register-loader.mjs tools/route-map-consistency-test.mjs

import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { AIRCRAFT_TYPES } from '../src/data/aircraft.js';
import { getAirport } from '../src/data/airports.js';
import { referencePrice, routePairKey, formatMoney } from '../src/utils/simulation.js';

// Minimal browser shims for SSR (effects don't run; init reads localStorage).
const store = new Map();
globalThis.window = globalThis.window ?? {};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 4).join('\n      ')}`); failed++; }
}

const { GameProvider, freshState } = await import('../src/store/GameContext.jsx');
const { projectWeek } = await import('../src/utils/financeProjection.js');
const RouteMap = (await import('../src/components/RouteMap.jsx')).default;

// ── Fixture ───────────────────────────────────────────────────────────────────
// One hub, three spokes, a jet with enough range for all of them. Two of the
// three pairs already carry an AI encroacher big enough to take a real bite of
// the pool, so the engine's load factor lands well under 100% — which is exactly
// the number the old map could not see.

const jet = AIRCRAFT_TYPES
  .filter(t => !t.freighter && t.seats >= 140 && t.seats <= 240)
  .sort((a, b) => b.range - a.range)[0];
assert.ok(jet, 'fixture needs a narrowbody');

const FREQ = 56;   // enough capacity that a contested pool cannot fill it (and the SFO–ORD pool, the biggest, can't fill 32 a week's worth alone)
const HUB = 'SFO';
const SPOKES = ['ORD', 'JFK', 'DEN'].filter(c => getAirport(c));
assert.equal(SPOKES.length, 3, 'fixture airports exist in the engine data');
assert.ok(getAirport(HUB), 'hub exists');

const routes = SPOKES.map((dest, i) => ({
  id: `r${i}`,
  origin: HUB,
  destination: dest,
  aircraftId: `ac${i}`,
  weeklyFrequency: FREQ,
  weeksOpen: 40,
  hub: HUB,
  ticketPrice: Math.round(referencePrice(HUB, dest) * 1.4),
  cateringLevel: 'full',
}));

const fleet = SPOKES.map((_, i) => ({
  id: `ac${i}`,
  typeId: jet.id,
  name: `Test ${i}`,
  tailNumber: `N${i}TEST`,
  status: 'assigned',
  ageWeeks: 52,
  ownershipType: 'owned',
  config: { economy: jet.seats },
}));

// Encroachers on the first TWO pairs only — the third stays a monopoly, so the
// suite also proves the fix doesn't move uncontested routes.
const encroachments = {};
for (const dest of SPOKES.slice(0, 2)) {
  encroachments[routePairKey(HUB, dest)] = {
    competitorId: 'fixture-rival',   // not an id freshState can generate: a real carrier with this id and a network on the pair would make rivalOffersFor drop the encroacher as a duplicate
    name: 'Rival Air',
    tier: 'full',
    qualityScore: 72,
    priceMultiplier: 0.95,
    frequency: 21,
    freqCap: 21,
    seatsPerFlight: jet.seats,
    weeksActive: 12,
    idleWeeks: 0,
  };
}

const save = {
  ...freshState(),
  phase: 'playing', week: 20, year: 2, hub: HUB, cash: 20_000_000,
  // The fixture frequency is deliberately above the 140h weekly block-hour cap
  // — it wants capacity a contested pool cannot fill. Marking the save as
  // already through the one-off over-cap trim keeps loading it from rewriting
  // the frequencies under the suite; the subject here is the MAP agreeing with
  // the engine, not the migration.
  scheduleTrimVersion: 2,
  gates: { [HUB]: 12, ...Object.fromEntries(SPOKES.map(c => [c, 8])) },
  fleet,
  routes,
  encroachments,
  // An ESTABLISHED brand, so brand reach is exactly 1 and drops out.
  //
  // This suite is about the map agreeing with the engine, not about brand: the
  // uncontested spoke is the control, and it only works as one if the sole
  // difference between it and the contested pairs is the rival. freshState()
  // starts at awareness 5 (reach ~0.446), and now that brand reach is a real
  // demand term it shrinks the monopoly POOL — so at this fixture's 32x/week
  // the control route ran 61.2% full and stopped controlling for anything.
  // Pinning awareness removes the confound rather than relaxing the assertion.
  awareness: 65,
};
// freshState() seeds 25 RANDOMLY-generated AI carriers, and on some runs one of
// them happens to fly a fixture pair — halving the "monopoly" route's load
// factor and flaking this suite (~1 run in 3, measured). The fixture's whole
// point is that ONLY the hand-built encroacher contests these pools, so strip
// every AI route that touches a fixture pair. The carriers themselves stay: the
// hydration path treats an empty competitor list differently, and the point here
// is isolation, not emptiness.
//
// Ported from the Headwinds copy of this suite, which has had it since the
// route-map fix landed. This one did not, which is exactly the kind of drift
// that makes a shared engine's two test suites disagree about the same bug.
{
  const fixturePairs = new Set(SPOKES.map(d => routePairKey(HUB, d)));
  save.competitors = (save.competitors ?? []).map(c => ({
    ...c,
    routes: Object.fromEntries(
      Object.entries(c.routes ?? {}).filter(([pair]) => !fixturePairs.has(pair)),
    ),
  }));
}
// The provider hydrates a save through reconcileState, which turns rival
// one-stop itineraries on for every Tailwinds game; the projection below runs
// on the raw save, so give it the same flag or the two model different worlds.
save.rivalItineraries = true;
store.set('bbae_save_v2', JSON.stringify(save));

const render = (el) => renderToString(React.createElement(GameProvider, null, el));

// ── Engine truth ──────────────────────────────────────────────────────────────
const proj = projectWeek(save);
const rr = {};
for (const r of proj.report?.routeResults ?? []) rr[r.routeId] = r;
// The same week with no encroachers: each contested route is compared with
// ITSELF uncontested. Different pairs have different achievable ceilings
// (peak-hour spill), so comparing one route's load with another's was noise.
const projAlone = projectWeek({ ...save, encroachments: {} });
const rrAlone = {};
for (const r of projAlone.report?.routeResults ?? []) rrAlone[r.routeId] = r;

console.log('\n── 0. Fixture sanity ────────────────────────────────────');

test('the engine simulates every fixture route', () => {
  for (const r of routes) assert.ok(rr[r.id], `engine has a result for ${r.id}`);
});

test('contested routes are NOT at a 100% load factor', () => {
  for (const r of routes.slice(0, 2)) {
    assert.ok(rr[r.id].loadFactor < 0.99,
      `${r.origin}-${r.destination} contested LF should be under 99%, got ${(rr[r.id].loadFactor * 100).toFixed(1)}%`);
  }
});

test('the uncontested route DOES still fill (the fixture isolates the rival)', () => {
  // The control: each contested route carries fewer passengers than the same
  // route in the same week with the rival removed. (It used to be compared with
  // the uncontested spoke, but different pairs reach different ceilings, and at
  // the old fare and frequency some pools were big enough that the rival took
  // nothing at all, so the suite failed or passed on the dice: Dec 2026.)
  const solo = routes[2];
  const soloLF = rr[solo.id].loadFactor;
  assert.ok(soloLF > 0.25,
    `${solo.origin}-${solo.destination} is a monopoly and should still carry a real load, got ${(soloLF * 100).toFixed(1)}%`);
  for (const r of routes.slice(0, 2)) {
    assert.ok(rr[r.id].passengers < rrAlone[r.id].passengers,
      `${r.origin}-${r.destination}: the rival should take passengers ` +
      `(${rr[r.id].passengers} with it, ${rrAlone[r.id].passengers} without)`);
  }
});

console.log('\n── 1. The map table agrees with the engine ──────────────');

// The table renders one row per city pair: "<pct>%" for load and a formatted
// profit. Pull every load% the component printed, in row order.
function renderedLoadPercents() {
  // React SSR splits interpolated text with <!-- --> markers; strip them so the
  // cells read as plain "SFO → JFK" / "87%".
  const html = render(React.createElement(RouteMap)).replaceAll('<!-- -->', '');
  assert.ok(html.includes('ALL ROUTES') || html.includes('Load'), 'route table rendered');
  // One entry per data row: the "SFO → ORD" pair cell and that row's load
  // percentage (the only bare integer percent in the row).
  const rows = html.split('<tr').slice(1);
  const out = [];
  for (const row of rows) {
    const pair = row.match(/<strong>([A-Z]{3}) → ([A-Z]{3})<\/strong>/);
    const pct  = row.match(/>(\d{1,3})%</);
    if (pair && pct) out.push({ pair: [pair[1], pair[2]].sort().join('~'), pct: Number(pct[1]) });
  }
  return out;
}

test('every load factor in the map table matches the engine to the printed digit', () => {
  const shown = renderedLoadPercents();
  assert.ok(shown.length >= routes.length, `expected ${routes.length} data rows, saw ${shown.length}`);
  for (const r of routes) {
    const key = [r.origin, r.destination].sort().join('~');
    const row = shown.find(s => s.pair === key);
    assert.ok(row, `map table has a row for ${key}`);
    const expected = Math.round(rr[r.id].loadFactor * 100);
    assert.equal(row.pct, expected,
      `${key}: map shows ${row.pct}%, engine says ${expected}%`);
  }
});

test('no contested route is displayed at 100%', () => {
  const shown = renderedLoadPercents();
  for (const r of routes.slice(0, 2)) {
    const key = [r.origin, r.destination].sort().join('~');
    const row = shown.find(s => s.pair === key);
    assert.ok(row.pct < 100, `${key} rendered at ${row.pct}% — the map is ignoring the rival again`);
  }
});

test('and the uncontested route still outreads the contested ones on the map', () => {
  // The over-correction this guards against is the map applying the rival to
  // every route rather than the contested ones. Pinning it to a literal 100%
  // stopped being the way to check that the moment 100% stopped being reachable.
  const solo = routes[2];
  const shown = renderedLoadPercents();
  const soloPct = shown.find(s => s.pair === [solo.origin, solo.destination].sort().join('~')).pct;
  assert.ok(soloPct >= 25, `the monopoly rendered at ${soloPct}%`);
  for (const r of routes.slice(0, 2)) {
    const key = [r.origin, r.destination].sort().join('~');
    const alonePct = Math.round(rrAlone[r.id].loadFactor * 100);
    assert.ok(shown.find(s => s.pair === key).pct < alonePct,
      `${key} should read lower than it would without the rival (${alonePct}%)`);
  }
});

console.log('\n── 2. Profit agrees too (same root cause) ───────────────');

test('the map does not overstate profit on contested routes', () => {
  const html = render(React.createElement(RouteMap)).replaceAll('<!-- -->', '');
  // Each route's engine profit, formatted the way the table formats it, must
  // appear in the rendered output.
  for (const r of routes) {
    const want = formatMoney(rr[r.id].profit);
    assert.ok(html.includes(want),
      `${r.origin}-${r.destination}: expected the engine's ${want} in the table`);
  }
});

console.log(`\n${'─'.repeat(56)}`);
console.log(`  ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
