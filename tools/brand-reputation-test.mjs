// Reputation per airline: each airline of a group is judged on its own cabins,
// fleet age and network (models/brands.js brandReputations), so a no-frills
// subsidiary neither drags the starting airline down nor rides on its name.
// Design: Project doc claude/subsidiaries-design.md §8.
//
//   node --import ./tools/_register-loader.mjs tools/brand-reputation-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const { defaultClassPrices, referencePrice } = await import('../src/utils/simulation.js');
const { calcReputation } = await import('../src/models/reputation.js');
const B = await import('../src/models/brands.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 6).join('\n      ')}`); failed++; }
}
function seedRandom(seed) {
  let x = seed >>> 0;
  Math.random = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

// Starting airline on JFK–BOS, a subsidiary on JFK–ORD; the subsidiary's cabin
// is `subQuality` seats and service.
function group(subQuality, withSub = true) {
  seedRandom(7);
  let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Rep Air', hub: 'JFK', enableObjectives: false });
  s = { ...s, cash: 5e9, crewPipeline: false, awareness: 60 };
  for (let i = 0; i < 4; i++) s = gameReducer(s, { type: 'ADD_GATE', airportCode: 'JFK' });
  for (const d of ['BOS', 'ORD']) {
    s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: 'b737800' });
    const ac = s.fleet[s.fleet.length - 1].id;
    s = gameReducer(s, { type: 'ADD_GATE', airportCode: d });
    s = gameReducer(s, { type: 'ADD_ROUTE', aircraftId: ac, origin: 'JFK', destination: d, weeklyFrequency: 14 });
    s = { ...s, routePricing: { ...s.routePricing, [['JFK', d].sort().join('-')]: defaultClassPrices(Math.round(referencePrice('JFK', d) * 2.8)) } };
  }
  const ordAc = s.routes.find(r => r.destination === 'ORD').aircraftId;
  s = { ...s, fleet: s.fleet.map(a => ({ ...a, config: { ...a.config,
    seatQuality: a.id === ordAc ? subQuality : 'premium', serviceQuality: a.id === ordAc ? subQuality : 'premium' } })) };
  if (withSub) {
    s = {
      ...s,
      brands: B.reconcileBrands([{ id: 'main', kind: 'mixed', origin: 'start' },
        { id: 'sub1', kind: 'pax', origin: 'founded', awareness: 60, homeCountry: 'US', name: 'Rep Express' }]),
      unlockedSlots: 2,
      fleet: s.fleet.map(a => a.id === ordAc ? { ...a, brandId: 'sub1' } : a),
    };
  }
  return s;
}
const week = (s) => { seedRandom(99); return gameReducer(s, { type: 'ADVANCE_WEEK' }); };
const paxOn = (s, dest) => s.lastReport.routeResults.find(r => r.routeId === s.routes.find(x => x.destination === dest).id).passengers;

test('one airline: no per-airline reputation', () => {
  assert.equal(B.brandReputations(group('basic', false), calcReputation), null);
});

test('a no-frills subsidiary scores below its full-service parent; the group sits between', () => {
  const s = group('basic');
  const reps = B.brandReputations(s, calcReputation);
  const main = reps.get('main').overall, sub = reps.get('sub1').overall, all = calcReputation(s).overall;
  assert.ok(sub < main, `sub ${sub} vs main ${main}`);
  assert.ok(sub <= all && all <= main, `group ${all} between ${sub} and ${main}`);
});

group('standard'); seedRandom(1); // warm caches (first run in a process can differ)
const basic = week(group('basic'));
const fine  = week(group('premium'));

test('the tick: the parent\'s route is not dragged down by its no-frills sister', () => {
  const a = paxOn(basic, 'BOS'), b = paxOn(fine, 'BOS');
  assert.ok(a >= b * 0.995, `parent with a no-frills sister ${a} vs with a premium one ${b}`);
});

test('the tick: the no-frills subsidiary sells on its own, lower, reputation', () => {
  const a = paxOn(basic, 'ORD'), b = paxOn(fine, 'ORD');
  assert.ok(a < b, `no-frills ${a} vs premium ${b}`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
