// Acquisitions kept as subsidiaries, and mergers (models/brands.js).
// Design: Project doc claude/subsidiaries-design.md §8.
//
//   node --import ./tools/_register-loader.mjs tools/brand-acquire-merge-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const { routePairKey } = await import('../src/utils/simulation.js');
const B = await import('../src/models/brands.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 6).join('\n      ')}`); failed++; }
}
{ let x = 4242; Math.random = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; }

function base(slots = 2) {
  let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Buyer Air', hub: 'JFK', enableObjectives: false });
  return { ...s, cash: 5e11, unlockedSlots: slots };
}
const paxRival = (s) => s.competitors.find(c => Object.keys(c.routes ?? {}).length > 0 && (c.fleet ?? []).length > 0);
const subId = (s) => s.brands.find(b => b.id !== 'main')?.id;
const brandOfRoute = (s, r) => B.routeBrandIdIn(s.fleet, r);

const s0 = base();
const rival = paxRival(s0);
const kept = gameReducer(s0, { type: 'ACQUIRE_COMPETITOR', competitorId: rival.id, asSubsidiary: true });

test('a rival kept as its own airline joins the group under its own name', () => {
  assert.equal(kept.brands.length, 2);
  const rec = kept.brands.find(b => b.id !== 'main');
  assert.equal(rec.name, rival.name);
  assert.equal(rec.origin, 'acquired');
  assert.equal(rec.kind, 'pax');
  assert.ok(rec.awareness >= B.NEW_BRAND_AWARENESS);
  assert.ok(!kept.competitors.some(c => c.id === rival.id), 'the rival is gone from the field');
});

test('its aircraft and routes fly for it, at its own fares', () => {
  const id = subId(kept);
  const inherited = kept.routes.filter(r => r.inherited);
  assert.ok(inherited.length > 0);
  assert.ok(inherited.every(r => !r.aircraftId || brandOfRoute(kept, r) === id));
  for (const r of inherited.filter(r => !r.stops)) {
    assert.ok(kept.brandPricing?.[id]?.[routePairKey(r.origin, r.destination)], `${r.origin}-${r.destination} priced for it`);
  }
});

test('its home base comes with it, as its own focus city', () => {
  if (!rival.homeHub || s0.hubs?.[rival.homeHub]) return;
  assert.equal(B.hubDesignatedBy(kept.hubs[rival.homeHub]), subId(kept));
});

test('without a free airline slot the deal does not go through', () => {
  const s = base(1);
  const after = gameReducer(s, { type: 'ACQUIRE_COMPETITOR', competitorId: paxRival(s).id, asSubsidiary: true });
  assert.equal(after.cash, s.cash);
  assert.equal(after.competitors.length, s.competitors.length);
  assert.match(after.pendingToasts.at(-1).message, /unlocks airline 2/);
});

test('a plain acquisition still folds into the starting airline', () => {
  const s = base();
  const after = gameReducer(s, { type: 'ACQUIRE_COMPETITOR', competitorId: paxRival(s).id });
  assert.equal(after.brands?.length ?? 1, 1);
  assert.ok(after.fleet.every(a => !a.brandId));
});

test('the starting airline cannot be merged away', () => {
  assert.match(B.mergeDenial(kept, 'main', subId(kept)), /not be absorbed/);
});

const id = subId(kept);
const terms = B.mergeTerms(kept, id);
const merged = gameReducer(kept, { type: 'MERGE_AIRLINE', fromBrandId: id, intoBrandId: 'main' });

test('a merger repaints the fleet for a fee and frees the slot', () => {
  assert.equal(merged.brands.length, 1);
  assert.ok(terms.tails > 0);
  assert.equal(merged.cash, kept.cash - terms.tails * B.MERGE_FEE_PER_AIRCRAFT);
  assert.ok(merged.fleet.every(a => !a.brandId));
  assert.equal(merged.unlockedSlots, 2, 'slot stays unlocked, now free');
  assert.equal(B.acquisitionSlotDenial(merged), null);
});

test('its fares carry over where the receiving airline did not fly; its hubs move across', () => {
  assert.equal(merged.brandPricing?.[id], undefined);
  const mainPairs = new Set(kept.routes.filter(r => brandOfRoute(kept, r) === 'main').map(r => routePairKey(r.origin, r.destination)));
  for (const [key, prices] of Object.entries(kept.brandPricing[id])) {
    if (mainPairs.has(key)) assert.deepEqual(merged.routePricing[key], kept.routePricing[key]);
    else assert.deepEqual(merged.routePricing[key], prices);
  }
  assert.ok(Object.values(merged.hubs ?? {}).every(h => B.hubDesignatedBy(h) === 'main'));
});

test('a week runs cleanly with a kept airline, and after the merger', () => {
  for (const s of [kept, merged]) {
    const after = gameReducer(s, { type: 'ADVANCE_WEEK' });
    assert.ok(after.lastReport, 'week reported');
    assert.ok(Number.isFinite(after.cash));
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
