// Throwaway probe: how big does a Tailwinds save get, and which keys grow?
//   node --import ./tools/_register-loader.mjs tools/_probe-save-growth.mjs
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k), clear: () => store.clear(),
};
const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');

let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Probe Air', hub: 'JFK' });
const kb = n => (n / 1024).toFixed(1) + ' KB';
function breakdown(st, topN = 12) {
  const rows = Object.entries(st).map(([k, v]) => [k, JSON.stringify(v ?? null).length]);
  rows.sort((a, b) => b[1] - a[1]);
  return rows.slice(0, topN);
}
const marks = [1, 52, 104, 260, 520, 1040];
console.log('week   total     top keys');
for (let w = 1; w <= 1040; w++) {
  s = gameReducer(s, { type: 'ADVANCE_WEEK' });
  if (marks.includes(w)) {
    const total = JSON.stringify(s).length;
    console.log(`\nY${Math.ceil(w/52)} (wk ${w})  total ${kb(total)}`);
    for (const [k, n] of breakdown(s)) if (n > 2000) console.log(`    ${k.padEnd(22)} ${kb(n)}`);
  }
}
console.log('\nnewsLog len', s.newsLog?.length, ' statsHistory len', s.statsHistory?.length,
            ' financialHistory len', s.financialHistory?.length, ' competitors', s.competitors?.length);
