// Peak hours fast path (performance profile, 29 Nov 2026: the Route Planner's
// "Best aircraft" ranking took 4.5–12 s on a 300-route airline, ~70% of it in
// peakHoursOf rebuilding the whole timetable for every candidate type).
//
// With nothing timed by the player, the timetable as flown IS the automatic
// par, so every factor is exactly 1 and nothing is parked. peakHoursOf now
// answers that case without building the timetable. Pins: it does not read the
// fleet (the timetable needs it); its answer equals the full computation's on
// every route and pair, banked or not; a timed airline still gets the full
// computation; local time of day is unchanged by the offset cache.
//
//   node --import ./tools/_register-loader.mjs tools/peak-hours-fastpath-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const PH = await import('../src/models/peakHours.js');
const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const { AIRPORTS, getAirport } = await import('../src/data/airports.js');
const { utcOffsetMinutes } = await import('../src/data/timezones.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

/** A new game (peak hours on), a few routes from `hub`; hub banks as asked. */
function airline(hub, dests, { banks = true, season = null } = {}) {
  let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Fast Air', hub,
    sandbox:true, startCash:2e9, sandboxInstantDelivery:true, ...(banks ? {} : { hubBanks: false }) });
  if (!banks) s = { ...s, hubBanksWorld: false };
  for (const [i, d] of dests.entries()) {
    const n = s.fleet.length;
    s = gameReducer(s, { type:'ORDER_AIRCRAFT', typeId: i % 3 === 2 ? 'b7879' : 'a321neo', quantity:1, ownershipType:'buy' });
    if (s.fleet.length === n) continue;
    s = { ...s, gates: { ...s.gates, [hub]: 40, [d]: 4 } };
    s = gameReducer(s, { type:'ADD_ROUTE', origin:hub, destination:d, aircraftId:s.fleet[s.fleet.length-1].id,
      weeklyFrequency: 7 + (i % 3) * 3, ...(season && i === 0 ? { season } : {}) });
  }
  return s;
}
const A = airline('SYD', ['MEL','BNE','ADL','PER','AKL','CBR','OOL','NAN','SIN']);
const B = airline('LHR', ['CDG','AMS','FRA','MAD','DUB','JFK','DXB','FCO'], { banks: false, season: { months: [6, 7, 8] } });

test('both test airlines are peak-hour games with routes and nothing timed', () => {
  for (const s of [A, B]) {
    assert.equal(s.peakHours, true);
    assert.ok(s.routes.length >= 6);
    assert.ok(s.routes.every(r => !r.schedule));
  }
  assert.equal(A.hubBanksWorld, true);
});

test('an untimed airline is answered without building its timetable (the fleet is never read)', () => {
  let reads = 0;
  const fleet = new Proxy(A.fleet, { get(t, k, r) { reads++; return Reflect.get(t, k, r); } });
  const out = PH.peakHoursOf({ ...A, fleet }, 6);
  assert.ok(out);
  assert.equal(reads, 0, `the fleet was read ${reads} times`);
});

for (const [name, s] of [['banked SYD', A], ['unbanked LHR with a summer-only route', B]]) {
  for (const month of [1, 7]) {
    test(`${name}, month ${month}: the fast answer equals the full computation`, () => {
      const fast = PH.peakHoursOf(s, month);
      const full = PH.peakHoursFull(s, month);
      for (const r of s.routes) {
        assert.equal(fast.slotMultFor(r.id), full.slotMultFor(r.id), `slot ${r.id}`);
        assert.equal(fast.parkingFor(r.id), full.parkingFor(r.id), `parking ${r.id}`);
        const df = fast.demandFor(r.origin, r.destination), dg = full.demandFor(r.origin, r.destination);
        assert.deepEqual([df.business, df.leisure], [dg.business, dg.leisure], `demand ${r.id}`);
        assert.deepEqual(PH.timetableFieldsFor(fast, r.origin, r.destination), PH.timetableFieldsFor(full, r.origin, r.destination));
        assert.equal(PH.peakLandingFee(fast, r.id, 12345), PH.peakLandingFee(full, r.id, 12345));
      }
      for (const [id, f] of full.routes) {
        const g = fast.routes.get(id);
        assert.ok(g, `route ${id} missing from the fast answer`);
        for (const k of ['slotMult', 'parking', 'holdMin', 'business', 'leisure']) assert.equal(g[k], f[k], `${id}.${k}`);
      }
      for (const [id, g] of fast.routes) if (!full.routes.has(id)) {
        assert.deepEqual([g.slotMult, g.parking, g.holdMin, g.business, g.leisure], [1, 0, 0, 1, 1], `unflown ${id} is at par`);
      }
    });
  }
}

test('a timed airline still gets the full computation', () => {
  const r0 = A.routes[0];
  const timed = { ...A, routes: A.routes.map(r => r === r0 ? { ...r, schedule: { starts: [6 * 60 + 2 * 24 * 60] } } : r) };
  let reads = 0;
  const fleet = new Proxy(timed.fleet, { get(t, k, rc) { reads++; return Reflect.get(t, k, rc); } });
  const out = PH.peakHoursOf({ ...timed, fleet }, 6);
  assert.ok(reads > 0, 'the timetable was not built');
  assert.equal(out.slotMultFor(r0.id), PH.peakHoursFull(timed, 6).slotMultFor(r0.id));
});

test('local time of day is unchanged by the offset cache, at every airport', () => {
  for (const ap of AIRPORTS) {
    for (const m of [0, 333, 1439, 5000, 10079]) {
      const want = (((Math.round(m + utcOffsetMinutes(getAirport(ap.code))) % 1440) + 1440) % 1440);
      assert.equal(PH.localTod(ap.code, m), want, `${ap.code} @${m}`);
    }
  }
});

test('games without peak hours are untouched', () => {
  assert.equal(PH.peakHoursOf({ ...A, peakHours: false }, 6), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
