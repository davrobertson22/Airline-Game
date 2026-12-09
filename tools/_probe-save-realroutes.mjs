// Throwaway probe: per-route save cost of lastReport + financialHistory.routeRevenues.
//   node --import ./tools/_register-loader.mjs tools/_probe-save-realroutes.mjs
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
const { AIRPORTS } = await import(process.env.PWD + '/src/data/airports.js');

let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'LGW' });
s = { ...s, cash: 5e11 };
const codes = Object.keys(AIRPORTS);
// Buy metal and open routes out of the hub.
let opened = 0;
for (const d of codes) {
  if (d === 'LGW') continue;
  const before = s.fleet.length;
  s = gameReducer(s, { type:'BUY_AIRCRAFT', typeId:'a320ceo' });
  if (s.fleet.length === before) continue;
  const ac = s.fleet[s.fleet.length-1];
  s = { ...s, cash: 5e11, gates: { ...s.gates, LGW: 40, [d]: 4 } };
  const rb = s.routes.length;
  s = gameReducer(s, { type:'ADD_ROUTE', origin:'LGW', destination:d, aircraftId:ac.id, weeklyFrequency:7 });
  if (s.routes.length > rb) opened++;
  if (opened >= 60) break;
}
s = { ...s, cash: 5e11 };
for (let w=0; w<4; w++) s = gameReducer(s, { type:'ADVANCE_WEEK' });
const kb = n => (n/1024).toFixed(1)+' KB';
const lr = JSON.stringify(s.lastReport ?? null).length;
const rr = JSON.stringify(s.financialHistory.at(-1)?.routeRevenues ?? null).length;
const fh1 = JSON.stringify(s.financialHistory.at(-1) ?? null).length;
console.log(`routes opened: ${opened}   fleet ${s.fleet.length}`);
console.log(`lastReport                 ${kb(lr)}   -> per route ${(lr/opened).toFixed(0)} B`);
console.log(`financialHistory[last]     ${kb(fh1)}  of which routeRevenues ${kb(rr)} (${(rr/opened).toFixed(0)} B/route)`);
console.log(`\nEXTRAPOLATED to 279 routes:`);
console.log(`  lastReport                  ${kb(lr/opened*279)}`);
console.log(`  routeRevenues x52 weeks     ${kb(rr/opened*279*52)}`);
