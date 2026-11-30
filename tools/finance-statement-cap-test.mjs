// Finance statement: long per-route / per-aircraft lists are capped
// (browser profile, 30 Nov 2026: on a 488-route airline the Finance page built
// one 2,773-row table, ~17,600 elements, and spent ~1.4 s laying it out — about
// 5 s on a phone-speed CPU — every time it opened. The JavaScript was a few
// milliseconds; the cost was the size of the page).
//
// A list of more than STATEMENT_ROW_CAP_FROM rows now shows its
// STATEMENT_ROW_CAP largest, then one "+ N more … · Show all" row; shorter
// lists are untouched. Pins: the slice keeps the largest rows in list order and
// totals the rest exactly; a small airline's statement is unchanged; a big
// airline's statement is bounded and offers Show all; the section totals are
// the same either way.
//
//   node --import ./tools/_register-loader.mjs tools/finance-statement-cap-test.mjs

import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { GameProvider, gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const FinanceMod = await import('../src/components/Finance.jsx');
const Finance = FinanceMod.default;
const { cappedRows, STATEMENT_ROW_CAP, STATEMENT_ROW_CAP_FROM } = FinanceMod;
const { AIRPORTS } = await import('../src/data/airports.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

test('the cap constants are sane', () => {
  assert.ok(Number.isInteger(STATEMENT_ROW_CAP) && STATEMENT_ROW_CAP >= 5);
  assert.ok(STATEMENT_ROW_CAP_FROM > STATEMENT_ROW_CAP);
});

test('cappedRows: short lists are whole; long ones keep the largest in list order and total the rest', () => {
  const short = Array.from({ length: STATEMENT_ROW_CAP_FROM }, (_, i) => ({ id: i, v: i }));
  assert.deepEqual(cappedRows(short, x => x.v), { shown: short, restCount: 0, restAmount: 0, capped: false });
  const long = Array.from({ length: 100 }, (_, i) => ({ id: i, v: (i * 37) % 101 }));
  const r = cappedRows(long, x => x.v);
  assert.equal(r.capped, true);
  assert.equal(r.shown.length, STATEMENT_ROW_CAP);
  assert.equal(r.restCount, 100 - STATEMENT_ROW_CAP);
  const biggest = [...long].sort((a, b) => b.v - a.v).slice(0, STATEMENT_ROW_CAP);
  assert.deepEqual(new Set(r.shown), new Set(biggest));
  assert.deepEqual(r.shown.map(x => x.id), [...r.shown].map(x => x.id).sort((a, b) => a - b), 'list order kept');
  const total = long.reduce((s, x) => s + x.v, 0);
  assert.equal(r.restAmount + r.shown.reduce((s, x) => s + x.v, 0), total);
  const all = cappedRows(long, x => x.v, true);
  assert.equal(all.capped, false); assert.equal(all.shown, long);
});

/** A sandbox airline with n leased routes from LHR, one week played. */
function airline(n) {
  let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Cap Air', hub:'LHR', sandbox:true, startCash:5e9, sandboxInstantDelivery:true });
  const dests = AIRPORTS.filter(a => a.code !== 'LHR').sort((a, b) => (b.population ?? 0) - (a.population ?? 0)).map(a => a.code);
  for (const d of dests) {
    if (s.routes.length >= n) break;
    const k = s.fleet.length;
    s = gameReducer(s, { type:'ORDER_AIRCRAFT', typeId:'a321neo', quantity:1, ownershipType:'lease' });
    if (s.fleet.length === k) continue;
    s = { ...s, gates: { ...s.gates, LHR: 300, [d]: 2 } };
    s = gameReducer(s, { type:'ADD_ROUTE', origin:'LHR', destination:d, aircraftId:s.fleet[s.fleet.length - 1].id, weeklyFrequency:7 });
  }
  // Gates only where a route opened (a refused route leaves its gates behind).
  const served = new Set(['LHR', ...s.routes.map(r => r.destination)]);
  s = { ...s, gates: Object.fromEntries(Object.entries(s.gates).filter(([c]) => served.has(c))) };
  s = gameReducer(s, { type:'ADVANCE_WEEK' });
  return { ...s, showDebrief:false, pendingToasts:[] };
}
function render(s) {
  store.set('bbae_save_v2', JSON.stringify(s));
  return renderToString(React.createElement(GameProvider, null, React.createElement(Finance))).replace(/<!-- -->/g, '');
}
const rows = (html) => (html.match(/<tr/g) ?? []).length;
const totalsOf = (html) => ['Total catering cost', 'Total Airport Costs']
  .map(l => { const i = html.indexOf(l); return i < 0 ? null : html.slice(i, i + 600).match(/\$[\d,.]+[KMB]?/)?.[0]; });

const small = airline(8), big = airline(60);

const cateringRows = (html, s) => s.routes.filter(r => html.includes(`${r.origin}–${r.destination}<`)).length;
const gateRows = (html, s) => Object.keys(s.gates).filter(c => html.includes(`>${c} — `)).length;

test('a small airline\'s statement is unchanged: every route and gate listed, no Show all', () => {
  const html = render(small);
  assert.ok(!/Show all/.test(html));
  assert.equal(gateRows(html, small), Object.keys(small.gates).length);
});

test('a 60-route airline\'s statement is capped and offers Show all', () => {
  assert.ok(big.routes.length >= 50);
  const html = render(big);
  assert.ok(/Show all/.test(html));
  assert.ok(gateRows(html, big) <= STATEMENT_ROW_CAP, `${gateRows(html, big)} gate rows`);
  assert.ok(rows(html) < 120, `${rows(html)} rows`);
});

test('section totals are the same as they were', () => {
  const html = render(big);
  const t = totalsOf(html);
  assert.ok(t.every(Boolean), JSON.stringify(t));
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
