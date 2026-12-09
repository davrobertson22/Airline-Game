// Throwaway probe: how big is a REAL 13-year save with a real 279-route network?
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
const { AIRPORTS } = await import(process.env.PWD + '/src/data/airports.js');
let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Atlantic Airways', hub:'LGW' });
s = { ...s, cash: 5e11 };
let opened = 0;
for (const d of Object.keys(AIRPORTS)) {
  if (d==='LGW') continue;
  const b = s.fleet.length;
  s = gameReducer(s, { type:'BUY_AIRCRAFT', typeId:'a320ceo' });
  if (s.fleet.length===b) continue;
  const ac = s.fleet.at(-1);
  s = { ...s, cash:5e11, gates:{...s.gates, LGW:400, [d]:8} };
  const rb = s.routes.length;
  s = gameReducer(s, { type:'ADD_ROUTE', origin:'LGW', destination:d, aircraftId:ac.id, weeklyFrequency:7 });
  if (s.routes.length>rb) opened++;
  if (opened>=279) break;
}
const kb = n => (n/1024).toFixed(0)+' KB';
console.log(`network: ${opened} routes, ${s.fleet.length} aircraft`);
for (const years of [1, 5, 13]) {
  const target = years*52;
  while (((s.year-1)*52 + s.week) < target) { s = { ...s, cash: 5e11 }; s = gameReducer(s, { type:'ADVANCE_WEEK' }); }
  const j = JSON.stringify(s);
  const rows = Object.entries(s).map(([k,v])=>[k, JSON.stringify(v??null).length]).sort((a,b)=>b[1]-a[1]).slice(0,6);
  console.log(`\nyear ${years}: TOTAL ${kb(j.length)}  (${j.length.toLocaleString()} chars)`);
  for (const [k,n] of rows) console.log(`    ${k.padEnd(20)} ${kb(n)}`);
  console.log(`    autosave + 1 slot = ${(j.length*2/1e6).toFixed(2)}M chars | + 3 slots = ${(j.length*4/1e6).toFixed(2)}M chars`);
}
