// Subsidiaries, package 1: the brand data model (models/brands.js).
// Design: Project doc claude/subsidiaries-design.md.
//
// Pins: every new game and every loaded save has exactly one airline, the
// starting airline, first and 'mixed'; untagged aircraft, routes and hubs
// belong to it; malformed brand lists are repaired; and adding the model
// changes nothing — a save loaded with or without `brands` ticks to the
// same numbers.
//
//   node --import ./tools/_register-loader.mjs tools/brands-migration-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState, reconcileState } = await import('../src/store/GameContext.jsx');
const B = await import('../src/models/brands.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

const started = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Brand Air', hub: 'SYD', enableObjectives: false });

test('a new game has one airline: the starting airline, mixed', () => {
  assert.deepEqual(started.brands, [{ id: B.START_BRAND_ID, kind: 'mixed', origin: 'start' }]);
});

test('the starting airline reads through to the top-level airline fields', () => {
  const v = B.brandView(started);
  assert.equal(v.name, 'Brand Air');
  assert.equal(v.homeCountry, 'AU');
  assert.equal(v.id, B.START_BRAND_ID);
});

test('rebranding is seen by the starting airline without touching brands', () => {
  const s = { ...started, airlineName: 'Renamed Air' };
  assert.equal(B.brandView(s).name, 'Renamed Air');
});

test('a save from before brands loads with the starting airline', () => {
  const old = JSON.parse(JSON.stringify(started));
  delete old.brands;
  const loaded = reconcileState(old);
  assert.deepEqual(loaded.brands, [{ id: B.START_BRAND_ID, kind: 'mixed', origin: 'start' }]);
});

test('untagged aircraft, routes and hubs belong to the starting airline', () => {
  assert.equal(B.brandIdOf({ id: 'x' }), B.START_BRAND_ID);
  assert.equal(B.brandIdOf(null), B.START_BRAND_ID);
  assert.equal(B.brandIdOf({ brandId: 'sub1' }), 'sub1');
  assert.equal(B.hubDesignatedBy(started.hubs.SYD), B.START_BRAND_ID);
  assert.equal(B.filterByBrand(started.fleet, B.START_BRAND_ID).length, started.fleet.length);
  assert.equal(B.filterByBrand(started.fleet, 'all').length, started.fleet.length);
});

test('malformed brand lists are repaired', () => {
  const r = B.reconcileBrands([
    null, { id: 'sub1', kind: 'cargo', origin: 'founded' },
    { id: 'sub1', kind: 'pax' },            // duplicate
    { id: 'bad', kind: 'mixed' },           // only the starting airline may be mixed
    { id: 'bad2', kind: 'spaceline' },      // unknown kind
    { id: 'sub2', kind: 'pax' }, { id: 'sub3', kind: 'pax' }, { id: 'sub4', kind: 'pax' },
  ]);
  assert.equal(r[0].id, B.START_BRAND_ID);
  assert.deepEqual(r.map(b => b.id), [B.START_BRAND_ID, 'sub1', 'sub2', 'sub3']);
  assert.equal(r.length, B.MAX_BRANDS);
  assert.equal(B.reconcileBrands('nonsense')[0].kind, 'mixed');
});

test('a starting airline stored as pax or cargo keeps its kind', () => {
  assert.equal(B.reconcileBrands([{ id: B.START_BRAND_ID, kind: 'cargo' }])[0].kind, 'cargo');
});

test('own-group check', () => {
  assert.ok(B.isOwnBrand(started, B.START_BRAND_ID));
  assert.ok(B.isOwnBrand(started, undefined));
  assert.ok(!B.isOwnBrand(started, 'stranger'));
});

test('the model changes nothing: with or without brands, 8 weeks tick the same', () => {
  let withB = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Same Air', hub: 'LHR', enableObjectives: false, sandbox: true, startCash: 5e8, sandboxInstantDelivery: true });
  let without = JSON.parse(JSON.stringify(withB));
  delete without.brands;
  withB = reconcileState(JSON.parse(JSON.stringify(withB)));
  without = reconcileState(without);
  for (let i = 0; i < 8; i++) {
    withB = gameReducer(withB, { type: 'ADVANCE_WEEK' });
    without = gameReducer(without, { type: 'ADVANCE_WEEK' });
  }
  assert.equal(withB.cash, without.cash);
  assert.deepEqual(withB.financialHistory.map(h => h.profit), without.financialHistory.map(h => h.profit));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
