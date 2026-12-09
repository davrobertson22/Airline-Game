// Next week's projection without blocking the page (performance work, Dec 2026).
//
// Pins (utils/projectionStore.js): a cached projection is returned as is; the
// first projection of a game, or any with no worker, is worked out on the spot
// (exactly projectWeek); with a worker and a projection of the same game on
// hand, an edit returns that one at once and asks the worker, whose answer is
// cached under the new state and announced to subscribers; requests coalesce
// (one in flight, only the newest waiting); a worker failure falls back to the
// page for that state; a projection never stands in across games; the worker's
// projection of a hydrated state equals the page's; tailMaintenanceFn follows
// the projection when it changes.
//
//   node --import ./tools/_register-loader.mjs tools/projection-store-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState, hydrateState } = await import('../src/store/GameContext.jsx');
const { projectWeek, peekProjectWeek } = await import('../src/utils/financeProjection.js');
const PS = await import('../src/utils/projectionStore.js');
const { createTickWorkerCore } = await import('../src/utils/tickWorkerCore.js');
const { tailMaintenanceFn } = await import('../src/utils/tailCosts.js');

let passed = 0, failed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

let s0 = gameReducer(freshState(), { type:'START_GAME', airlineName:'Proj Air', hub:'SYD', sandbox:true, startCash:2e9, sandboxInstantDelivery:true });
for (const d of ['MEL', 'BNE', 'ADL', 'PER', 'CBR', 'OOL']) {
  s0 = gameReducer(s0, { type:'ORDER_AIRCRAFT', typeId:'a321neo', quantity:1, ownershipType:'buy' });
  s0 = { ...s0, gates: { ...s0.gates, SYD: 40, [d]: 3 } };
  s0 = gameReducer(s0, { type:'ADD_ROUTE', origin:'SYD', destination:d, aircraftId:s0.fleet[s0.fleet.length - 1].id, weeklyFrequency:7 });
}
s0 = gameReducer(s0, { type:'ADVANCE_WEEK' });
const H = (s) => hydrateState(s);
const J = (x) => JSON.stringify(x);

/** A fake runner whose projections are worked out by the real worker core, on demand. */
function fakeRunner({ fail = false } = {}) {
  const core = createTickWorkerCore(gameReducer, null, projectWeek);
  const pending = [];
  return {
    broken: false, posted: 0, pending,
    project(state) {
      this.posted++;
      return new Promise((resolve, reject) => pending.push(() => {
        if (fail) return reject(new Error('nope'));
        const r = core({ id: 1, kind: 'project', state: structuredClone(state) });
        r.ok ? resolve(structuredClone(r.proj)) : reject(new Error(r.error));
      }));
    },
    async flush() { while (pending.length) { pending.shift()(); await new Promise(r => setTimeout(r, 0)); } },
  };
}
const fresh = () => { PS.resetProjectionStoreForTests(); };

test('no worker: every projection is worked out on the spot, exactly projectWeek', () => {
  fresh(); PS.setProjectionRunnerForTests(() => null);
  const a = H({ ...s0 });
  const p = PS.projectionFor(a);
  assert.equal(p, peekProjectWeek(a));
  assert.equal(J(p), J(projectWeek(H({ ...s0 }))));
});

test('with a worker: the first projection of a game is still worked out on the spot', () => {
  fresh(); const r = fakeRunner(); PS.setProjectionRunnerForTests(() => r);
  const a = H({ ...s0 });
  const p = PS.projectionFor(a);
  assert.equal(r.posted, 0);
  assert.equal(p, peekProjectWeek(a));
});

test('an edit returns the week before at once, the worker\'s answer lands, is cached and announced', async () => {
  fresh(); const r = fakeRunner(); PS.setProjectionRunnerForTests(() => r);
  const a = H({ ...s0 });
  const pa = PS.projectionFor(a);
  const b = H(gameReducer(s0, { type:'UPDATE_TICKET_PRICE', routeId: s0.routes[0].id, ticketPrice: 999 }));
  let told = 0; const off = PS.subscribeProjectionForTests(() => told++);
  assert.equal(PS.projectionFor(b), pa, 'the week before, while the worker works');
  assert.equal(PS.projectionIsStale(b), true);
  assert.equal(r.posted, 1);
  await r.flush();
  off();
  assert.ok(told >= 1, 'subscribers told');
  const pb = PS.projectionFor(b);
  assert.notEqual(pb, pa);
  assert.equal(PS.projectionIsStale(b), false);
  assert.equal(J(pb), J(projectWeek(H(gameReducer(s0, { type:'UPDATE_TICKET_PRICE', routeId: s0.routes[0].id, ticketPrice: 999 })))), 'the page\'s answer');
});

test('requests coalesce: one in flight, only the newest waiting', async () => {
  fresh(); const r = fakeRunner(); PS.setProjectionRunnerForTests(() => r);
  PS.projectionFor(H({ ...s0 }));
  const states = [301, 302, 303, 304].map(p => H(gameReducer(s0, { type:'UPDATE_TICKET_PRICE', routeId: s0.routes[0].id, ticketPrice: p })));
  for (const st of states) PS.projectionFor(st);
  assert.equal(r.posted, 1, 'one in flight, posted ' + r.posted + ' stale ' + states.map(st => PS.projectionIsStale(st)).join(','));
  await r.flush();
  assert.equal(r.posted, 2, 'then only the newest');
  assert.ok(peekProjectWeek(states[3]) !== undefined, 'the newest is projected');
  assert.equal(peekProjectWeek(states[1]), undefined, 'the skipped ones are not');
});

test('a worker failure falls back to the page for that state', async () => {
  fresh(); const r = fakeRunner({ fail: true }); PS.setProjectionRunnerForTests(() => r);
  PS.projectionFor(H({ ...s0 }));
  const b = H(gameReducer(s0, { type:'ADD_GATE', airportCode:'MEL' }));
  PS.projectionFor(b);
  await r.flush();
  const pb = PS.projectionFor(b);
  assert.equal(pb, peekProjectWeek(b), 'worked out here and cached');
  assert.equal(J(pb), J(projectWeek(H(gameReducer(s0, { type:'ADD_GATE', airportCode:'MEL' })))));
});

test('a projection never stands in for another game', () => {
  fresh(); const r = fakeRunner(); PS.setProjectionRunnerForTests(() => r);
  PS.projectionFor(H({ ...s0 }));
  const other = H({ ...s0, airlineName: 'Someone Else' });
  const p = PS.projectionFor(other);
  assert.equal(r.posted, 0);
  assert.equal(p, peekProjectWeek(other));
});

test('the worker core projects a state as is (no second hydration)', () => {
  const core = createTickWorkerCore(gameReducer, null, projectWeek);
  const a = H({ ...s0 });
  const reply = core({ id: 3, kind: 'project', state: structuredClone(a) });
  assert.equal(reply.ok, true); assert.equal(reply.id, 3);
  assert.equal(J(structuredClone(reply.proj)), J(projectWeek(H({ ...s0 }))));
  assert.equal(createTickWorkerCore(gameReducer)({ id: 4, kind: 'project', state: a }).ok, false);
});

test('tailMaintenanceFn follows the projection when the worker\'s lands', async () => {
  fresh(); const r = fakeRunner(); PS.setProjectionRunnerForTests(() => r);
  PS.projectionFor(H({ ...s0 }));
  const b = H(gameReducer(s0, { type:'SET_MAINTENANCE_BUDGET', multiplier: 1.4 }));
  const ac = s0.fleet[0];
  const before = tailMaintenanceFn(b)(ac);
  await r.flush();
  const after = tailMaintenanceFn(b)(ac);
  const want = (projectWeek(H(gameReducer(s0, { type:'SET_MAINTENANCE_BUDGET', multiplier: 1.4 }))).report.fleetCosts ?? []).find(c => c.aircraftId === ac.id)?.maintenance;
  assert.equal(after, want, 'the new projection\'s bill');
  assert.ok(Number.isFinite(before));
});

for (const [name, fn] of queue) {
  try { await fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}
PS.setProjectionRunnerForTests(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
