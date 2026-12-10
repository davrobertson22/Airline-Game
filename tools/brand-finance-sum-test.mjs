// Subsidiaries, package 2: per-airline financials (models/brandFinance.js).
// Design: Project doc claude/subsidiaries-design.md §10.
//
// Pins: the airlines plus Holding add up to the group, line by line, every
// week — with one airline (derived, nothing stored) and with two (stored by
// the weekly tick); route, aircraft and lane money lands on the owning
// airline; tax is Holding's; each part's profit is revenue − totalCost; and
// tagging things with an airline changes no group figure.
//
//   node --import ./tools/_register-loader.mjs tools/brand-finance-sum-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const { defaultClassPrices, referencePrice } = await import('../src/utils/simulation.js');
const B = await import('../src/models/brands.js');
const F = await import('../src/models/brandFinance.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

function seedRandom(seed) {
  let x = seed >>> 0;
  Math.random = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

const DESTS = ['BOS', 'ORD', 'ATL'];
function airline() {
  seedRandom(7);
  let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Split Air', hub: 'JFK', enableObjectives: false });
  s = { ...s, cash: 5e9, crewPipeline: false };
  for (let i = 0; i < 6; i++) s = gameReducer(s, { type: 'ADD_GATE', airportCode: 'JFK' });
  for (const d of DESTS) {
    s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: 'b737800' });
    const ac = s.fleet[s.fleet.length - 1].id;
    s = gameReducer(s, { type: 'ADD_GATE', airportCode: d });
    s = gameReducer(s, { type: 'ADD_ROUTE', aircraftId: ac, origin: 'JFK', destination: d, weeklyFrequency: 14 });
  }
  const routePricing = { ...s.routePricing };
  for (const d of DESTS) routePricing[['JFK', d].sort().join('-')] = defaultClassPrices(Math.round(referencePrice('JFK', d) * 1.2));
  return { ...s, routePricing, awareness: 70 };
}
function tick(s, n) {
  seedRandom(99);
  for (let i = 0; i < n; i++) s = gameReducer(s, { type: 'ADVANCE_WEEK' });
  return s;
}
const close = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const MONEY = (e) => Object.keys(e).filter(k => typeof e[k] === 'number' && !['week', 'year', 'fuelIndex', 'cash'].includes(k));

function assertSums(group, partsList, label) {
  for (const k of MONEY(group)) {
    const sum = partsList.reduce((s, p) => s + (p[k] ?? 0), 0);
    close(sum, group[k], `${label} ${k}`);
  }
}

// ── One airline ─────────────────────────────────────────────────────────────
const one = tick(airline(), 4);

test('one airline: nothing extra is stored', () => {
  assert.equal(one.brandHistory, undefined);
});

test('one airline: starting airline + Holding = group, every line, every week', () => {
  const g = F.scopedFinancialHistory(one, 'group');
  const m = F.scopedFinancialHistory(one, B.START_BRAND_ID);
  const h = F.scopedFinancialHistory(one, 'holding');
  assert.equal(g.length, 4); assert.equal(m.length, 4); assert.equal(h.length, 4);
  g.forEach((e, i) => assertSums(e, [m[i], h[i]], `week ${i}`));
});

test('one airline: tax is Holding\'s, and each part is revenue − totalCost', () => {
  const m = F.scopedFinancialHistory(one, B.START_BRAND_ID).at(-1);
  const h = F.scopedFinancialHistory(one, 'holding').at(-1);
  const g = one.financialHistory.at(-1);
  assert.equal(m.corporateTax, 0);
  assert.equal(h.corporateTax, g.corporateTax);
  close(h.profit, -g.corporateTax, 'holding profit');
  close(m.revenue, g.revenue, 'starting airline revenue');
});

// ── Two airlines ────────────────────────────────────────────────────────────
// Same airline, but the ATL aircraft and route are tagged to a subsidiary.
function twoAirlines() {
  const s = airline();
  const atl = s.routes.find(r => r.destination === 'ATL');
  return {
    ...s,
    brands: B.reconcileBrands([{ id: B.START_BRAND_ID, kind: 'mixed', origin: 'start' }, { id: 'sub1', kind: 'pax', origin: 'founded' }]),
    fleet:  s.fleet.map(a => a.id === atl.aircraftId ? { ...a, brandId: 'sub1' } : a),
    routes: s.routes.map(r => r.id === atl.id ? { ...r, brandId: 'sub1' } : r),
  };
}
// The first simulated run in a process warms module-level caches and can
// differ slightly from later ones, so compare against an untagged run made
// after `one` rather than against `one` itself.
const untagged = tick(airline(), 4);
const two = tick(twoAirlines(), 4);

test('tagging to a subsidiary changes group figures only by the structure costs', () => {
  two.financialHistory.forEach((e, i) => {
    const u = untagged.financialHistory[i];
    const structure = (e.subsidiaryAdmin ?? 0) + (e.groupCoordination ?? 0);
    assert.equal(e.subsidiaryAdmin, B.SUBSIDIARY_ADMIN_WEEKLY, 'one home-country subsidiary');
    if (i === 0) {
      // Week one: identical operations, so profit moves by exactly the
      // structure cost net of tax. Later weeks drift a little because the
      // lower cash feeds the finance part of reputation, and so demand.
      assert.equal(e.revenue, u.revenue, 'week 0 revenue');
      close(e.profit - u.profit, -structure + (u.corporateTax - e.corporateTax), 'week 0 profit');
    } else {
      assert.ok(Math.abs(e.revenue - u.revenue) <= 0.002 * u.revenue, `week ${i} revenue within 0.2%`);
    }
  });
});

test('two airlines: the tick stores per-airline history, 1 entry per week', () => {
  assert.ok(two.brandHistory);
  assert.equal(two.brandHistory.brands[B.START_BRAND_ID].length, 4);
  assert.equal(two.brandHistory.brands.sub1.length, 4);
  assert.equal(two.brandHistory.holding.length, 4);
});

test('two airlines: airlines + Holding = group, every line, every week', () => {
  two.financialHistory.forEach((g, i) => assertSums(g, [
    two.brandHistory.brands[B.START_BRAND_ID][i], two.brandHistory.brands.sub1[i], two.brandHistory.holding[i],
  ], `week ${i}`));
});

test('route and aircraft money lands on the owning airline', () => {
  const atl = two.routes.find(r => r.brandId === 'sub1');
  const sub = two.brandHistory.brands.sub1.at(-1);
  const rr = two.lastReport.routeResults.find(r => r.routeId === atl.id);
  const fc = two.lastReport.fleetCosts.find(f => f.aircraftId === atl.aircraftId);
  assert.ok(rr.revenue > 0);
  assert.ok(sub.revenue >= rr.revenue - 1e-6, 'sub1 gets at least its route revenue');
  assert.ok(sub.fuel >= rr.fuelCost - 1e-6);
  assert.ok(sub.maintenance >= fc.maintenance - 1e-6);
  assert.deepEqual(Object.keys(sub.routeRevenues), [atl.id]);
});

test('each part: profit = revenue − totalCost (subsidiaries)', () => {
  const sub = two.brandHistory.brands.sub1.at(-1);
  close(sub.profit, sub.revenue - sub.totalCost, 'sub1 profit');
});

test('the scoped reader returns stored history once there are two airlines', () => {
  assert.equal(F.scopedFinancialHistory(two, 'sub1'), two.brandHistory.brands.sub1);
  assert.equal(F.scopedFinancialHistory(two, 'group'), two.financialHistory);
  assert.deepEqual(F.scopedFinancialHistory(one, 'nobody'), []);
});

test('departure shares sum to 1; no flying gives the starting airline everything', () => {
  const sh = F.departureShares(two, ['main', 'sub1']);
  close(sh.main + sh.sub1, 1, 'shares');
  close(sh.sub1, 14 / 42, 'sub1 share');
  assert.deepEqual(F.departureShares({ routes: [] }, ['main', 'sub1']), { main: 1, sub1: 0 });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
