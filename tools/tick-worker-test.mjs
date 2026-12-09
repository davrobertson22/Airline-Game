// The weekly tick off the main thread (performance work, 30 Nov 2026).
//
// Pins: the worker's answer — the same reducer run on a structured-clone copy,
// cloned back — is byte-identical to ticking in place; REQUEST_ADVANCE_WEEK
// marks the week pending and every action in the meantime is queued, then
// replayed on top of the result in order, giving exactly the state a
// synchronous tick followed by those actions gives; a stale or duplicate answer
// is ignored; a second request is dropped; a failure ticks here instead with
// the same result; a load or new game abandons the week in flight; a save never
// carries the pending fields; without a worker the request is a plain tick;
// the runner resolves, rejects, times out and recovers.
//
//   node --import ./tools/_register-loader.mjs tools/tick-worker-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const G = await import('../src/store/GameContext.jsx');
const { gameReducer, freshState, reconcileState, setAsyncTick, stripTick } = G;
const { createTickWorkerCore, createTickRunner } = await import('../src/utils/tickWorkerCore.js');
const { projectWeek, seedProjectWeek } = await import('../src/utils/financeProjection.js');
const { hydrateState } = G;

let passed = 0, failed = 0;
const pending = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') { pending.push(r.then(() => { console.log(`  ✓ ${name}`); passed++; }, (e) => { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; })); return; }
    console.log(`  ✓ ${name}`); passed++;
  } catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

// Seeded randomness and clock, so two runs of the same week can be compared.
const realRandom = Math.random, realNow = Date.now;
function seeded(seed, fn) {
  let x = seed, t = 1.8e12;
  Math.random = () => { x |= 0; x = x + 0x6D2B79F5 | 0; let q = Math.imul(x ^ x >>> 15, 1 | x); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
  Date.now = () => (t += 1000);
  try { return fn(); } finally { Math.random = realRandom; Date.now = realNow; }
}

// A small airline with a few weeks behind it.
const base = seeded(1, () => {
  let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Worker Air', hub:'SYD', sandbox:true, startCash:2e9, sandboxInstantDelivery:true });
  for (const d of ['MEL', 'BNE', 'ADL', 'PER', 'CBR', 'OOL', 'HBA', 'AKL', 'CNS', 'NAN', 'DRW', 'TSV']) {
    const k = s.fleet.length;
    s = gameReducer(s, { type:'ORDER_AIRCRAFT', typeId:'a321neo', quantity:1, ownershipType:'buy' });
    if (s.fleet.length === k) continue;
    s = { ...s, gates: { ...s.gates, SYD: 40, [d]: 3 } };
    s = gameReducer(s, { type:'ADD_ROUTE', origin:'SYD', destination:d, aircraftId:s.fleet[s.fleet.length - 1].id, weeklyFrequency:7 });
  }
  for (let w = 0; w < 4; w++) s = gameReducer(s, { type:'ADVANCE_WEEK' });
  return s;
});
// Rival plan ids come from a module counter that runs on between ticks (and per
// thread), so two runs of the same week name the same plans differently. They
// are only ever compared within one carrier's plans; everything else must match.
const J = (s) => JSON.stringify(s).replace(/"id":"([^"]+?)-p[0-9a-z]+"/g, '"id":"$1-p#"');
const sync = (seed) => seeded(seed, () => gameReducer(base, { type:'ADVANCE_WEEK' }));

test('the test airline flies routes', () => { assert.ok(base.routes.length >= 8); });

test('the worker\'s answer (cloned in, ticked, cloned out) is byte-identical to ticking in place', () => {
  for (const seed of [11, 12, 13]) {
    const handle = createTickWorkerCore(gameReducer);
    const reply = seeded(seed, () => handle({ id: 1, state: structuredClone(base) }));
    assert.equal(reply.ok, true, reply.error);
    assert.equal(J(structuredClone(reply.state)), J(sync(seed)), `seed ${seed}`);
  }
});

test('the worker\'s projection of the new week is the one the page would make', () => {
  const project = (n) => projectWeek(hydrateState(n));
  const handle = createTickWorkerCore(gameReducer, project);
  const reply = seeded(51, () => handle({ id: 1, state: structuredClone(base) }));
  assert.equal(reply.ok, true);
  assert.ok(reply.proj && reply.proj.report, 'a projection came back');
  const page = sync(51);
  assert.equal(J(structuredClone(reply.proj)), J(projectWeek(hydrateState(page))));
});

test('a projection that throws still returns the week, without a projection', () => {
  const handle = createTickWorkerCore(gameReducer, () => { throw new Error('no'); });
  const reply = seeded(52, () => handle({ id: 1, state: structuredClone(base) }));
  assert.equal(reply.ok, true); assert.equal(reply.proj, null);
  assert.equal(J(reply.state), J(sync(52)));
});

test('a seeded projection is what projectWeek returns for that state, and never replaces one', () => {
  const s1 = { ...base }, fake = { report: { routeResults: [] }, netCash: 42 };
  assert.equal(seedProjectWeek(s1, fake), true);
  assert.equal(projectWeek(s1), fake);
  assert.equal(seedProjectWeek(s1, { netCash: 7 }), false);
  assert.equal(projectWeek(s1).netCash, 42);
  assert.equal(seedProjectWeek(null, fake), false);
  assert.equal(seedProjectWeek({ ...base }, null), false);
});

test('clearing the pop-ups or closing the debrief keeps the projection the screens already have', () => {
  const s0 = { ...base, pendingToasts: [{ type: 'info', title: 'x', message: 'y' }], showDebrief: true };
  const p0 = projectWeek(hydrateState(s0));
  const s1 = gameReducer(s0, { type: 'CLEAR_TOASTS' });
  assert.equal(projectWeek(hydrateState(s1)), p0, 'carried, not recomputed');
  const s2 = gameReducer(s1, { type: 'DISMISS_DEBRIEF' });
  assert.equal(projectWeek(hydrateState(s2)), p0);
  const s3 = gameReducer(s2, { type: 'PUSH_TOAST', toast: { type: 'info', title: 'a', message: 'b' } });
  assert.equal(projectWeek(hydrateState(s3)), p0);
  // And it is the right answer: a fresh projection of the cleared state matches.
  assert.equal(J(projectWeek(hydrateState({ ...s3 }))), J(p0));
  // Anything else gets its own projection.
  const s4 = gameReducer(s3, { type: 'ADD_GATE', airportCode: 'MEL' });
  assert.notEqual(projectWeek(hydrateState(s4)), p0);
});

test('a pending week keeps the projection of the week before (the request and queued actions)', () => {
  setAsyncTick(true);
  try {
    const s0 = { ...base };
    const p0 = projectWeek(hydrateState(s0));
    const s1 = gameReducer(s0, { type: 'REQUEST_ADVANCE_WEEK' });
    assert.equal(projectWeek(hydrateState(s1)), p0);
    const s2 = gameReducer(s1, { type: 'ADD_GATE', airportCode: 'MEL' });   // queued, not applied
    assert.equal(projectWeek(hydrateState(s2)), p0);
    assert.equal(J(projectWeek(hydrateState({ ...s2 }))), J(p0), 'and it is the right answer');
  } finally { setAsyncTick(false); }
});

test('a worker that throws reports it rather than dying', () => {
  const handle = createTickWorkerCore(() => { throw new Error('boom'); });
  const r = handle({ id: 7, state: base });
  assert.equal(r.ok, false); assert.equal(r.id, 7); assert.match(r.error, /boom/);
});

test('without a worker, REQUEST_ADVANCE_WEEK is exactly ADVANCE_WEEK', () => {
  setAsyncTick(false);
  const a = seeded(21, () => gameReducer(base, { type:'REQUEST_ADVANCE_WEEK' }));
  assert.equal(J(a), J(sync(21)));
  assert.equal(a.tickPending, undefined);
});

const fare = (s) => ({ type:'UPDATE_TICKET_PRICE', routeId: s.routes[0].id, ticketPrice: 333 });
const gate = { type:'ADD_GATE', airportCode:'MEL' };

test('with a worker: the request marks the week pending, actions queue, the result replays them in order', () => {
  setAsyncTick(true);
  try {
    let s = gameReducer(base, { type:'REQUEST_ADVANCE_WEEK' });
    assert.ok(s.tickPending != null);
    assert.deepEqual(s.tickQueue, []);
    assert.equal(J(stripTick(s)), J(base), 'nothing else changed');
    s = gameReducer(s, fare(base));
    s = gameReducer(s, gate);
    s = gameReducer(s, { type:'REQUEST_ADVANCE_WEEK' });   // dropped
    s = gameReducer(s, { type:'ADVANCE_WEEK' });           // dropped
    assert.equal(s.tickQueue.length, 2);
    assert.equal(J(s.routes), J(base.routes), 'queued, not applied');
    // The worker ticks the stripped snapshot (seed 31); the page swaps it in.
    const ticked = seeded(31, () => createTickWorkerCore(gameReducer)({ id: 1, state: structuredClone(stripTick(s)) }).state);
    const done = seeded(32, () => gameReducer(s, { type:'TICK_RESULT', token: s.tickPending, state: structuredClone(ticked) }));
    const want = seeded(31, () => gameReducer(base, { type:'ADVANCE_WEEK' }));
    const wantAll = seeded(32, () => gameReducer(gameReducer(want, fare(base)), gate));
    assert.equal(done.tickPending, undefined); assert.equal(done.tickQueue, undefined);
    assert.equal(J(done), J(wantAll));
  } finally { setAsyncTick(false); }
});

test('a stale answer is ignored, and an answer with nothing pending changes nothing', () => {
  setAsyncTick(true);
  try {
    const s = gameReducer(base, { type:'REQUEST_ADVANCE_WEEK' });
    assert.equal(gameReducer(s, { type:'TICK_RESULT', token: s.tickPending + 1000, state: base }), s);
    assert.equal(gameReducer(base, { type:'TICK_RESULT', token: 1, state: freshState() }), base);
    assert.equal(gameReducer(base, { type:'TICK_FAILED', token: 1 }), base);
  } finally { setAsyncTick(false); }
});

test('a failure ticks on the main thread instead: the same week, then the queue', () => {
  setAsyncTick(true);
  try {
    let s = gameReducer(base, { type:'REQUEST_ADVANCE_WEEK' });
    s = gameReducer(s, gate);
    const done = seeded(41, () => gameReducer(s, { type:'TICK_FAILED', token: s.tickPending }));
    const want = seeded(41, () => gameReducer(gameReducer(base, { type:'ADVANCE_WEEK' }), gate));
    assert.equal(J(done), J(want));
  } finally { setAsyncTick(false); }
});

test('a load or a new game abandons the week in flight', () => {
  setAsyncTick(true);
  try {
    const s = gameReducer(base, { type:'REQUEST_ADVANCE_WEEK' });
    const loaded = gameReducer(s, { type:'LOAD_STATE', payload: base });
    assert.equal(loaded.tickPending, undefined);
    assert.equal(gameReducer(loaded, { type:'TICK_RESULT', token: s.tickPending, state: freshState() }), loaded);
    const fresh = gameReducer(s, { type:'START_GAME', airlineName:'New', hub:'LHR' });
    assert.equal(fresh.tickPending, undefined); assert.equal(fresh.airlineName, 'New');
  } finally { setAsyncTick(false); }
});

test('a save written mid-tick loads without the pending fields', () => {
  const r = reconcileState({ ...base, tickPending: 5, tickQueue: [gate] });
  assert.equal(r.tickPending, undefined); assert.equal(r.tickQueue, undefined);
});

test('a new rival plan never takes the id of a plan the carrier already has', async () => {
  const { newPlanId } = await import('../src/models/competitorAI.js');
  const probe = newPlanId('zz');                       // the counter's next value
  const next = parseInt(probe.split('-p')[1], 36);
  const held = Array.from({ length: 40 }, (_, i) => ({ id: `aa-p${(next + 1 + i).toString(36)}` }));
  const id = newPlanId('aa', held);
  assert.ok(!held.some(p => p.id === id), id);
});

// ── The runner, with a fake worker ──────────────────────────────────────────
function fakeWorker(behaviour) {
  const w = { posted: [], terminated: false, onmessage: null, onerror: null,
    postMessage(m) { this.posted.push(m); behaviour(this, m); }, terminate() { this.terminated = true; } };
  return w;
}

test('runner: resolves with the worker\'s state', async () => {
  const r = createTickRunner({ spawn: () => fakeWorker((w, m) => setTimeout(() => w.onmessage({ data: { id: m.id, ok: true, state: { week: 9 } } }), 1)) });
  assert.deepEqual(await r.run({ week: 8 }), { state: { week: 9 }, proj: null });
});

test('runner: rejects on a worker error reply, and keeps working for the next week', async () => {
  let n = 0;
  const r = createTickRunner({ spawn: () => fakeWorker((w, m) => setTimeout(() => w.onmessage({ data: n++ === 0 ? { id: m.id, ok: false, error: 'bad week' } : { id: m.id, ok: true, state: 2 } }), 1)) });
  await assert.rejects(r.run(1), /bad week/);
  assert.equal((await r.run(1)).state, 2);
});

test('runner: a crashed worker marks it broken (the page then ticks itself)', async () => {
  const r = createTickRunner({ spawn: () => fakeWorker((w) => setTimeout(() => w.onerror({ message: 'crash' }), 1)) });
  await assert.rejects(r.run(1), /crash/);
  assert.equal(r.broken, true);
  await assert.rejects(r.run(1), /no tick worker/);
});

test('runner: a wedged worker times out and is replaced for the next week', async () => {
  let spawned = 0, first = true;
  const r = createTickRunner({ timeoutMs: 20, spawn: () => { spawned++; return fakeWorker((w, m) => { if (first) { first = false; return; } setTimeout(() => w.onmessage({ data: { id: m.id, ok: true, state: 'ok' } }), 1); }); } });
  await assert.rejects(r.run(1), /timed out/);
  assert.equal((await r.run(1)).state, 'ok');
  assert.equal(spawned, 2);
});

test('runner: project() posts a projection request and resolves with the projection', async () => {
  let seen = null;
  const r = createTickRunner({ spawn: () => fakeWorker((w, m) => { seen = m; setTimeout(() => w.onmessage({ data: { id: m.id, ok: true, proj: { netCash: 5 } } }), 1); }) });
  assert.deepEqual(await r.project({ week: 3 }), { netCash: 5 });
  assert.equal(seen.kind, 'project');
});

test('runner: no Worker at all rejects (spawn throws)', async () => {
  const r = createTickRunner({ spawn: () => { throw new Error('no workers'); } });
  await assert.rejects(r.run(1), /no tick worker/);
});

await Promise.all(pending);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
