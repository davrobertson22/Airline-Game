// Subsidiaries, package 4c: each airline's own awareness and the brand
// confusion of running several passenger brands (models/brands.js).
// Design: Project doc claude/subsidiaries-design.md §5, §7.3.
//
//   node --import ./tools/_register-loader.mjs tools/brand-reach-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const { defaultClassPrices, referencePrice } = await import('../src/utils/simulation.js');
const { awarenessDemandMultiplier } = await import('../src/data/overhead.js');
const B = await import('../src/models/brands.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 6).join('\n      ')}`); failed++; }
}
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

const mk = (brands, routes = [], fleet = []) => ({ brands: B.reconcileBrands(brands), routes, fleet });
const MAIN = { id: 'main', kind: 'pax', origin: 'start' };
const route = (id, o, d, extra = {}) => ({ id, origin: o, destination: d, aircraftId: `ac-${id}`, ...extra });
const mainMult = awarenessDemandMultiplier(60);

test('one airline: no effect at all', () => {
  const ctx = B.groupBrandContext(mk([MAIN], [route('r1', 'JFK', 'BOS')]));
  assert.equal(B.brandReachFactor(ctx, [route('r1', 'JFK', 'BOS')], mainMult, awarenessDemandMultiplier), 1);
});

test('a second passenger brand costs each airline 2% reach; 6% more where both sell a pair', () => {
  const sub = { id: 'sub1', kind: 'pax', awareness: 60 };
  const routes = [route('r1', 'JFK', 'BOS'), route('r2', 'JFK', 'ORD'), route('r3', 'BOS', 'JFK', { brandId: 'sub1' })];
  const ctx = B.groupBrandContext(mk([MAIN, sub], routes));
  close(B.brandReachFactor(ctx, [routes[1]], mainMult, awarenessDemandMultiplier), 0.98, 'own pair');
  close(B.brandReachFactor(ctx, [routes[0]], mainMult, awarenessDemandMultiplier), 0.98 * 0.96, 'shared pair');
});

test('a cargo airline confuses no passenger', () => {
  const ctx = B.groupBrandContext(mk([MAIN, { id: 'sub1', kind: 'cargo', awareness: 10 }], [route('r1', 'JFK', 'BOS')]));
  close(B.brandReachFactor(ctx, [route('r1', 'JFK', 'BOS')], mainMult, awarenessDemandMultiplier), 1, 'cargo sister');
});

test('a new subsidiary is less known than the starting airline', () => {
  const sub = { id: 'sub1', kind: 'pax', awareness: B.NEW_BRAND_AWARENESS };
  const r = route('r1', 'JFK', 'MIA', { brandId: 'sub1' });
  const ctx = B.groupBrandContext(mk([MAIN, sub], [r]));
  const f = B.brandReachFactor(ctx, [r], mainMult, awarenessDemandMultiplier);
  assert.ok(f < 0.98, `factor ${f}`);
  close(f, 0.98 * awarenessDemandMultiplier(B.NEW_BRAND_AWARENESS) / mainMult, 'awareness ratio');
});

test('a subsidiary\'s awareness climbs a point a week, up to the group\'s', () => {
  const brands = [MAIN, { id: 'sub1', kind: 'pax', awareness: 10 }, { id: 'sub2', kind: 'pax', awareness: 59.5 }];
  const next = B.advanceBrandAwareness(brands, 60);
  assert.equal(next[0], brands[0]);
  assert.equal(next[1].awareness, 11);
  assert.equal(next[2].awareness, 60);
  assert.equal(B.advanceBrandAwareness(next, 60)[2].awareness, 60);
});

// ── In the weekly tick ──────────────────────────────────────────────────────
function seedRandom(seed) {
  let x = seed >>> 0;
  Math.random = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}
function airline(subAwareness) {
  seedRandom(7);
  let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Reach Air', hub: 'JFK', enableObjectives: false });
  s = { ...s, cash: 5e9, crewPipeline: false };
  for (let i = 0; i < 4; i++) s = gameReducer(s, { type: 'ADD_GATE', airportCode: 'JFK' });
  for (const d of ['BOS', 'ORD']) {
    s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: 'b737800' });
    const ac = s.fleet[s.fleet.length - 1].id;
    s = gameReducer(s, { type: 'ADD_GATE', airportCode: d });
    s = gameReducer(s, { type: 'ADD_ROUTE', aircraftId: ac, origin: 'JFK', destination: d, weeklyFrequency: 14 });
    s = { ...s, routePricing: { ...s.routePricing, [['JFK', d].sort().join('-')]: defaultClassPrices(Math.round(referencePrice('JFK', d) * 2.2)) } };
  }
  s = { ...s, awareness: 60 };
  if (subAwareness != null) {
    const ord = s.routes.find(r => r.destination === 'ORD');
    s = {
      ...s,
      brands: B.reconcileBrands([{ id: 'main', kind: 'mixed', origin: 'start' }, { id: 'sub1', kind: 'pax', origin: 'founded', awareness: subAwareness, homeCountry: 'US', name: 'Reach Express' }]),
      unlockedSlots: 2,
      fleet: s.fleet.map(a => a.id === ord.aircraftId ? { ...a, brandId: 'sub1' } : a),
      routes: s.routes.map(r => r.id === ord.id ? { ...r, brandId: 'sub1' } : r),
    };
  }
  return s;
}
const paxOn = (s, dest) => s.lastReport.routeResults.find(r => r.routeId === s.routes.find(x => x.destination === dest).id).passengers;

airline(); seedRandom(1); // warm caches (first run in a process can differ)
const one = (() => { const s = airline(); seedRandom(99); return gameReducer(s, { type: 'ADVANCE_WEEK' }); })();
const two = (() => { const s = airline(10); seedRandom(99); return gameReducer(s, { type: 'ADVANCE_WEEK' }); })();

if (process.env.DBG) { const f=(s)=>s.lastReport.routeResults.map(r=>[r.passengers,r.loadFactor,Math.round(r.revenue),r.demand??r.weeklyDemand]); console.log(JSON.stringify(f(one)),JSON.stringify(f(two)), two.routes.map(r=>r.brandId)); }

test('the tick: a little-known subsidiary\'s route carries fewer passengers', () => {
  assert.ok(paxOn(two, 'ORD') < paxOn(one, 'ORD'), `${paxOn(two, 'ORD')} vs ${paxOn(one, 'ORD')}`);
});

test('the tick: the starting airline\'s routes lose only the confusion share, not more', () => {
  const a = paxOn(two, 'BOS'), b = paxOn(one, 'BOS');
  assert.ok(a <= b, `${a} vs ${b}`);
  assert.ok(a >= b * 0.95, `no more than a few percent: ${a} vs ${b}`);
});

test('the tick: the subsidiary\'s awareness climbs', () => {
  assert.equal(two.brands.find(b => b.id === 'sub1').awareness, 11);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
