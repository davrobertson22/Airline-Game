// Charters page: the eligibility check reuses the page's board (browser
// profile, 30 Nov 2026: the page rebuilt the whole charter board once per
// aircraft per offer — ~7,000 boards and ~5 s to open for a 1,200-aircraft
// airline). Pins: with the board passed in, every (offer, aircraft) reason is
// the one the reducer's own check gives; the passed board is the one used.
//
//   node --import ./tools/_register-loader.mjs tools/charter-board-reuse-test.mjs

import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState, charterAcceptBlockReason } = await import('../src/store/GameContext.jsx');
const { generateCharterBoard } = await import('../src/models/charterBoard.js');
const { AIRPORTS } = await import('../src/data/airports.js');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${(e.stack || e.message).split('\n').slice(0, 5).join('\n      ')}`); failed++; }
}

let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Charter Air', hub:'LHR', sandbox:true, startCash:5e9, sandboxInstantDelivery:true });
const dests = AIRPORTS.filter(a => a.code !== 'LHR').sort((a, b) => (b.population ?? 0) - (a.population ?? 0)).map(a => a.code);
const types = ['a321neo', 'b7879', 'a320neo', 'b737800'];
for (const [i, d] of dests.slice(0, 30).entries()) {
  const k = s.fleet.length;
  s = gameReducer(s, { type:'ORDER_AIRCRAFT', typeId: types[i % types.length], quantity:1, ownershipType:'buy' });
  if (s.fleet.length === k) continue;
  if (i % 3 === 0) continue;   // some idle tails, free for charters
  s = { ...s, gates: { ...s.gates, LHR: 100, [d]: 2 } };
  s = gameReducer(s, { type:'ADD_ROUTE', origin:'LHR', destination:d, aircraftId:s.fleet[s.fleet.length - 1].id, weeklyFrequency:7 });
}
for (let w = 0; w < 3; w++) s = gameReducer(s, { type:'ADVANCE_WEEK' });
s = { ...s, awareness: 60, charterReliability: 80 };
const absWeek = ((s.year ?? 1) - 1) * 52 + (s.week ?? 1);
const board = generateCharterBoard(s, absWeek);

test('the test airline has a board and a mixed fleet', () => {
  assert.ok(board.length >= 2, `${board.length} offers`);
  assert.ok(s.fleet.length >= 20);
});

test('with the board passed in, every reason equals the reducer\'s own check', () => {
  let open = 0;
  for (const o of board) for (const a of s.fleet) {
    const own = charterAcceptBlockReason(s, o.id, a.id);
    const reused = charterAcceptBlockReason(s, o.id, a.id, board);
    assert.equal(reused, own, `${o.id} / ${a.name}`);
    if (own == null) open++;
  }
  assert.ok(open > 0, 'some aircraft can take some offer');
});

test('the board passed in is the one used', () => {
  const o = board[0], a = s.fleet[0];
  assert.equal(charterAcceptBlockReason(s, o.id, a.id, []), 'That contract is no longer on the board');
});

test('an unknown offer is refused either way', () => {
  assert.equal(charterAcceptBlockReason(s, 'nope', s.fleet[0].id, board), 'That contract is no longer on the board');
  assert.equal(charterAcceptBlockReason(s, 'nope', s.fleet[0].id), 'That contract is no longer on the board');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
