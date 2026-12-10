// Subsidiaries, package 3: Pax or Cargo, chosen at setup (models/brands.js).
// Design: Project doc claude/subsidiaries-design.md §3.
//
// Pins: a passenger airline can't buy, lease, order, convert to or keep (via
// acquisition) freighters; a cargo airline flies freighters only; a game
// started without a kind (old callers, saves from before) stays mixed and
// flies anything; setup offers the choice and sends it with START_GAME.
//
//   node --import ./tools/_register-loader.mjs tools/airline-kind-test.mjs

import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState, orderDenial, GameProvider } = await import('../src/store/GameContext.jsx');
const { getAircraftType } = await import('../src/data/aircraft.js');
const B = await import('../src/models/brands.js');
const Setup = (await import('../src/components/SetupScreen.jsx')).default;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

const PAX = 'b737800', FRT = 'b757200pf';
const start = (airlineKind) => ({
  ...gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Kind Air', hub: 'FRA', enableObjectives: false, ...(airlineKind ? { airlineKind } : {}) }),
  cash: 5e9,
});
const owns = (s, typeId) => s.fleet.some(a => a.typeId === typeId);

test('START_GAME stores the kind; without one the airline is mixed', () => {
  assert.equal(B.startingKind(start('pax')), 'pax');
  assert.equal(B.startingKind(start('cargo')), 'cargo');
  assert.equal(B.startingKind(start()), 'mixed');
  assert.equal(B.startingKind(start('spaceline')), 'mixed');
});

test('a passenger airline can\'t buy or lease freighters, but can buy airliners', () => {
  let s = start('pax');
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: FRT });
  s = gameReducer(s, { type: 'LEASE_AIRCRAFT', typeId: FRT });
  assert.ok(!owns(s, FRT));
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: PAX });
  assert.ok(owns(s, PAX));
});

test('a cargo airline flies freighters only', () => {
  let s = start('cargo');
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: PAX });
  s = gameReducer(s, { type: 'LEASE_AIRCRAFT', typeId: PAX });
  assert.ok(!owns(s, PAX));
  s = gameReducer(s, { type: 'LEASE_AIRCRAFT', typeId: FRT });
  assert.ok(owns(s, FRT));
});

test('a mixed airline (old saves) flies both', () => {
  let s = start();
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: PAX });
  s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: FRT });
  assert.ok(owns(s, PAX) && owns(s, FRT));
});

test('orderDenial explains the refusal, so buttons and the reducer agree', () => {
  const d = orderDenial(start('pax'), FRT);
  assert.equal(d.code, 'airline_kind');
  assert.match(d.message, /passenger airline/);
  assert.equal(orderDenial(start('cargo'), PAX).code, 'airline_kind');
  assert.equal(orderDenial(start('pax'), PAX), null);
});

test('a passenger airline can\'t convert aircraft to freighters', () => {
  let s = gameReducer(start('pax'), { type: 'BUY_AIRCRAFT', typeId: PAX });
  const ac = s.fleet.find(a => a.typeId === PAX);
  const after = gameReducer(s, { type: 'CONVERT_TO_FREIGHTER', aircraftId: ac.id });
  assert.equal(after, s);
});

test('acquiring a rival: aircraft the airline can\'t fly are sold, the rest come over', () => {
  const s0 = start('pax');
  const target = s0.competitors.find(c => (c.fleet ?? []).length > 0);
  assert.ok(target, 'a rival with a fleet');
  const frtTail = { ...target.fleet[0], id: 'frt-tail', typeId: FRT };
  const s = { ...s0, competitors: s0.competitors.map(c => c.id === target.id ? { ...c, fleet: [...c.fleet, frtTail] } : c) };
  const s2 = gameReducer(s, { type: 'ACQUIRE_COMPETITOR', competitorId: target.id });
  assert.notEqual(s2, s, 'the deal went through');
  assert.ok(!owns(s2, FRT), 'no freighter kept');
  assert.equal(s2.fleet.length - s0.fleet.length, target.fleet.length, 'every passenger aircraft came over');
  assert.ok(s2.pendingToasts.some(t => /sold 1 freighter/.test(t.message ?? '')));
  const mixed = { ...s, brands: B.reconcileBrands(null) };
  const s3 = gameReducer(mixed, { type: 'ACQUIRE_COMPETITOR', competitorId: target.id });
  assert.ok(owns(s3, FRT), 'a mixed airline keeps it');
});

test('kindAllowsType', () => {
  assert.ok(B.kindAllowsType('pax', getAircraftType(PAX)));
  assert.ok(!B.kindAllowsType('pax', getAircraftType(FRT)));
  assert.ok(B.kindAllowsType('cargo', getAircraftType(FRT)));
  assert.ok(!B.kindAllowsType('cargo', getAircraftType(PAX)));
  assert.ok(B.kindAllowsType('mixed', getAircraftType(FRT)));
});

test('setup offers Passenger and Cargo, Passenger selected', () => {
  store.clear();
  const html = renderToString(React.createElement(GameProvider, null, React.createElement(Setup)));
  assert.match(html, /data-airline-kind="pax"/);
  assert.match(html, /data-airline-kind="cargo"/);
  assert.match(html, /aria-checked="true"[^>]*data-airline-kind="pax"/);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
