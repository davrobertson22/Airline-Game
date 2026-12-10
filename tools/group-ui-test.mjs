// Subsidiaries, package 4b: the Group page and the checkout's airline picker.
// Design: Project doc claude/subsidiaries-design.md §9–§11.
//
//   node --import ./tools/_register-loader.mjs tools/group-ui-test.mjs

import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState, GameContext } = await import('../src/store/GameContext.jsx');
const Group = (await import('../src/components/Group.jsx')).default;
const Checkout = (await import('../src/components/AircraftCheckout.jsx')).default;
const B = await import('../src/models/brands.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 6).join('\n      ')}`); failed++; }
}

if (!GameContext) throw new Error('GameContext export needed for this test');
const render = (el, state) => renderToString(React.createElement(GameContext.Provider, { value: { state, dispatch: () => {} } }, el));

const base = () => ({ ...gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Group Air', hub: 'FRA', enableObjectives: false, airlineKind: 'pax' }), cash: 2e9 });

test('one airline, nothing unlocked: one card, the locked slot with progress', () => {
  const html = render(React.createElement(Group), base());
  assert.match(html, /data-group-airline="main"/);
  assert.match(html, /data-group-locked/);
  assert.doesNotMatch(html, /data-group-found/);
});

test('slot unlocked: the founding form', () => {
  const html = render(React.createElement(Group), { ...base(), unlockedSlots: 2 });
  assert.match(html, /data-group-found/);
  assert.match(html, /data-found-kind="cargo"/);
  assert.match(html, /data-found-country/);
});

test('two airlines: both cards, the P&L by airline and the move-aircraft panel', () => {
  let s = { ...base(), unlockedSlots: 2 };
  s = gameReducer(s, { type: 'FOUND_SUBSIDIARY', name: 'Group Cargo', kind: 'cargo', homeCountry: 'US' });
  s = gameReducer(s, { type: 'ADVANCE_WEEK' });
  const html = render(React.createElement(Group), s);
  assert.match(html, /data-group-airline="sub1"/);
  assert.match(html, /Group Cargo/);
  assert.match(html, /data-group-pnl/);
  assert.match(html, /Holding/);
  assert.match(html, /data-group-move/);
});

test('checkout: no airline picker with one airline; a picker of airlines that can fly the type with two', () => {
  const one = base();
  assert.doesNotMatch(render(React.createElement(Checkout, { typeId: 'b757200pf', mode: 'lease', onClose() {} }), one), /data-checkout-airline/);
  let s = { ...one, unlockedSlots: 2, brands: B.reconcileBrands([{ id: 'main', kind: 'mixed', origin: 'start' }]) };
  s = gameReducer(s, { type: 'FOUND_SUBSIDIARY', name: 'Group Cargo', kind: 'cargo', homeCountry: 'US' });
  const html = render(React.createElement(Checkout, { typeId: 'b757200pf', mode: 'lease', onClose() {} }), s);
  assert.match(html, /data-checkout-airline/);
  assert.match(html, /data-brand="sub1"/);
  assert.match(html, /data-brand="main"/);
  const paxOnly = render(React.createElement(Checkout, { typeId: 'b737800', mode: 'lease', onClose() {} }), s);
  assert.doesNotMatch(paxOnly, /data-checkout-airline/, 'only the mixed starting airline can fly it');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
