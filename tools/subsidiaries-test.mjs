// Subsidiaries, package 4 (engine): slots, founding, per-airline aircraft
// kinds, hub designation by airline, aircraft transfers, structure costs.
// Design: Project doc claude/subsidiaries-design.md §4–§7.
//
//   node --import ./tools/_register-loader.mjs tools/subsidiaries-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState, reconcileState } = await import('../src/store/GameContext.jsx');
const { hubUpgradeChecklist } = await import('../src/models/demand.js');
const { AIRPORTS } = await import('../src/data/airports.js');
const B = await import('../src/models/brands.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 6).join('\n      ')}`); failed++; }
}

const PAX = 'b737800', FRT = 'b757200pf';
const base = () => gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Group Air', hub: 'FRA', enableObjectives: false, airlineKind: 'pax' });
const rich = (s, cash = 2e9) => ({ ...s, cash });
const found = (s, req) => gameReducer(s, { type: 'FOUND_SUBSIDIARY', name: 'Group Cargo', kind: 'cargo', homeCountry: 'US', ...req });
const lastToast = (s) => (s.pendingToasts ?? []).at(-1);

// ── Slots ───────────────────────────────────────────────────────────────────
test('a new game has one slot; $1B net cash at a week\'s end unlocks the second', () => {
  let s = base();
  assert.equal(B.unlockedSlots(s), 1);
  s = gameReducer(rich(s, 1.2e9), { type: 'ADVANCE_WEEK' });
  assert.equal(s.unlockedSlots, 2);
  assert.ok(s.pendingToasts.some(t => /second airline/.test(t.title)));
});

test('loans count against net cash', () => {
  let s = rich(base(), 1.2e9);
  s = { ...s, loans: [{ id: 'l1', principal: 5e8, interestRate: 0, termWeeks: 520, weeklyPayment: 5e8 / 520, weeksRemaining: 520, totalInterestPaid: 0 }] };
  s = gameReducer(s, { type: 'ADVANCE_WEEK' });
  assert.equal(B.unlockedSlots(s), 1);
});

test('a slot, once unlocked, stays when cash falls (and survives a reload)', () => {
  let s = gameReducer(rich(base(), 1.2e9), { type: 'ADVANCE_WEEK' });
  s = gameReducer({ ...s, cash: 1e6 }, { type: 'ADVANCE_WEEK' });
  assert.equal(B.unlockedSlots(s), 2);
  assert.equal(reconcileState(JSON.parse(JSON.stringify(s))).unlockedSlots, 2);
});

test('the ladder: $1B, $10B, $100B', () => {
  assert.equal(B.slotsForNetCash(9.9e8), 1);
  assert.equal(B.slotsForNetCash(1e9), 2);
  assert.equal(B.slotsForNetCash(1e10), 3);
  assert.equal(B.slotsForNetCash(1e11), 4);
  assert.equal(B.slotsForNetCash(1e15), 4);
});

// ── Founding ────────────────────────────────────────────────────────────────
const unlocked = () => ({ ...rich(base()), unlockedSlots: 2 });

test('founding is refused before the slot unlocks', () => {
  const s = found(rich(base()), {});
  assert.equal(s.brands.length, 1);
  assert.match(lastToast(s).message, /\$1B net cash/);
});

test('founding a cargo airline in another country', () => {
  const s0 = unlocked();
  const s = found(s0, {});
  assert.equal(s.brands.length, 2);
  const sub = s.brands[1];
  assert.equal(sub.kind, 'cargo');
  assert.equal(sub.homeCountry, 'US');
  assert.equal(sub.awareness, B.NEW_BRAND_AWARENESS);
  assert.equal(s0.cash - s.cash, B.foundingCost(2, 'US', AIRPORTS));
  assert.ok(B.foundingCost(2, 'US', AIRPORTS) > B.foundingCost(2, 'IS', AIRPORTS), 'big markets cost more');
});

test('founding refusals: name taken, no kind, no country, no slot left', () => {
  const s0 = unlocked();
  assert.equal(found(s0, { name: 'Group Air' }).brands.length, 1);
  assert.equal(found(s0, { kind: 'mixed' }).brands.length, 1);
  assert.equal(found(s0, { homeCountry: 'ZZ' }).brands.length, 1);
  const one = found(s0, {});
  assert.equal(found(one, { name: 'Third Air' }).brands.length, 2, 'slot 3 not unlocked');
});

test('founding is free in kind: a pax group can add a pax airline at home', () => {
  const s = found(unlocked(), { name: 'Group Express', kind: 'pax', homeCountry: 'DE', positioning: 'low-cost' });
  assert.equal(s.brands[1].kind, 'pax');
  assert.equal(s.brands[1].positioning, 'low-cost');
});

// ── Aircraft by airline ─────────────────────────────────────────────────────
const withCargoSub = () => found(unlocked(), {});

test('each airline flies its own kind; new aircraft are tagged to their airline', () => {
  let s = withCargoSub();
  const sub = s.brands[1].id;
  s = gameReducer(s, { type: 'LEASE_AIRCRAFT', typeId: FRT, brandId: sub });
  s = gameReducer(s, { type: 'LEASE_AIRCRAFT', typeId: PAX, brandId: sub });
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: FRT });            // starting airline is pax
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: PAX });
  const frt = s.fleet.filter(a => a.typeId === FRT), pax = s.fleet.filter(a => a.typeId === PAX);
  assert.equal(frt.length, 1); assert.equal(B.brandIdOf(frt[0]), sub);
  assert.equal(pax.length, 1); assert.equal(B.brandIdOf(pax[0]), B.START_BRAND_ID);
  assert.equal(pax[0].brandId, undefined, 'starting airline\'s aircraft carry no tag');
});

test('ordered aircraft are delivered to the airline that ordered them', () => {
  let s = withCargoSub();
  const sub = s.brands[1].id;
  s = gameReducer(s, { type: 'ORDER_AIRCRAFT', typeId: FRT, brandId: sub, ownershipType: 'owned', quantity: 1 });
  assert.equal(s.pendingOrders.length, 1);
  assert.equal(s.pendingOrders[0].brandId, sub);
  s = { ...s, pendingOrders: s.pendingOrders.map(o => ({ ...o, deliverAbsWeek: 0 })) };
  s = gameReducer(s, { type: 'ADVANCE_WEEK' });
  const ac = s.fleet.find(a => a.typeId === FRT);
  assert.ok(ac, 'delivered');
  assert.equal(B.brandIdOf(ac), sub);
});

// ── Hubs ────────────────────────────────────────────────────────────────────
test('hub country is the designating airline\'s', () => {
  const s = withCargoSub();
  const snap = (brandId) => ({ routes: [], gates: {}, homeCountry: B.brandHomeCountry(s, brandId), hubs: {}, hubThroughput: {}, cash: 1e12, absWeek: 0 });
  const country = (brandId) => hubUpgradeChecklist(snap(brandId), 'ORD', 1).checks.find(i => i.id === 'country');
  assert.equal(country(B.START_BRAND_ID).met, false, 'German airline: no US hub');
  assert.equal(country(s.brands[1].id).met, true, 'US subsidiary: yes');
});

test('a hub remembers which airline designated it', () => {
  let s = withCargoSub();
  const sub = s.brands[1].id;
  s = { ...s, gates: { ...s.gates, ORD: 20 } };
  s = gameReducer(s, { type: 'DESIGNATE_FOCUS_CITY', airportCode: 'ORD', brandId: sub });
  assert.ok(s.hubs.ORD, 'focus city designated');
  assert.equal(B.hubDesignatedBy(s.hubs.ORD), sub);
  assert.equal(B.hubDesignatedBy(s.hubs.FRA), B.START_BRAND_ID);
});

// ── Transfers ───────────────────────────────────────────────────────────────
test('an idle aircraft moves to a sister airline of a compatible kind, for a fee and downtime', () => {
  let s = withCargoSub();
  const sub = s.brands[1].id;
  s = { ...s, brands: B.reconcileBrands([{ ...s.brands[0], kind: 'mixed' }, s.brands[1]]) };  // a mixed starting airline (old save)
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: FRT });
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: PAX });
  const frt = s.fleet.find(a => a.typeId === FRT), pax = s.fleet.find(a => a.typeId === PAX);
  const refused = gameReducer(s, { type: 'TRANSFER_AIRCRAFT', aircraftId: pax.id, toBrandId: sub });
  assert.equal(refused, s, 'cargo airline can\'t take a passenger aircraft');
  const cash0 = s.cash;
  s = gameReducer(s, { type: 'TRANSFER_AIRCRAFT', aircraftId: frt.id, toBrandId: sub });
  const moved = s.fleet.find(a => a.id === frt.id);
  assert.equal(B.brandIdOf(moved), sub);
  assert.equal(moved.status, 'transferring');
  assert.equal(moved.transferWeeksLeft, 3, 'Germany → US is cross-border');
  assert.ok(cash0 - s.cash >= 150_000);
  for (let i = 0; i < 3; i++) s = gameReducer(s, { type: 'ADVANCE_WEEK' });
  assert.equal(s.fleet.find(a => a.id === frt.id).status, 'idle');
});

// ── Structure costs ─────────────────────────────────────────────────────────
test('a cross-border subsidiary pays admin; the starting airline pays none', () => {
  const s = gameReducer(withCargoSub(), { type: 'ADVANCE_WEEK' });
  const e = s.financialHistory.at(-1);
  assert.equal(e.subsidiaryAdmin, Math.round(B.SUBSIDIARY_ADMIN_WEEKLY * B.CROSS_BORDER_ADMIN_MULT));
  const one = gameReducer(rich(base()), { type: 'ADVANCE_WEEK' });
  assert.equal(one.financialHistory.at(-1).subsidiaryAdmin, undefined);
  assert.equal(one.financialHistory.at(-1).groupCoordination, undefined);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
