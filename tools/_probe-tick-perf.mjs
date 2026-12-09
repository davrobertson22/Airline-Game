// Throwaway probe: weekly tick cost vs network size (player report 2026-09-08: laggy at 279 routes/160 aircraft).
//   node --import ./tools/_register-loader.mjs tools/_probe-tick-perf.mjs
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
const { AIRPORTS } = await import(process.env.PWD + '/src/data/airports.js');
let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'LGW' });
s = { ...s, cash: 5e11 };
const codes = Object.keys(AIRPORTS).filter(c=>c!=='LGW');
const time = (n=3) => { const a=performance.now(); for(let i=0;i<n;i++) s = gameReducer(s,{type:'ADVANCE_WEEK'}); return (performance.now()-a)/n; };
const marks = new Set([1,25,50,100,150,200,279]);
let opened = 0;
console.log('routes  fleet   tick ms   stateJSON KB   stringify ms');
for (const d of codes) {
  const before = s.fleet.length;
  s = gameReducer(s, { type:'BUY_AIRCRAFT', typeId:'a320ceo' });
  if (s.fleet.length === before) continue;
  const ac = s.fleet[s.fleet.length-1];
  s = { ...s, cash: 5e11, gates: { ...s.gates, LGW: 200, [d]: 8 } };
  const rb = s.routes.length;
  s = gameReducer(s, { type:'ADD_ROUTE', origin:'LGW', destination:d, aircraftId:ac.id, weeklyFrequency:7 });
  if (s.routes.length > rb) opened++;
  if (marks.has(opened)) {
    s = { ...s, cash: 5e11 };
    const ms = time();
    const t0 = performance.now(); const j = JSON.stringify(s); const sms = performance.now()-t0;
    console.log(`${String(opened).padStart(5)} ${String(s.fleet.length).padStart(6)} ${ms.toFixed(1).padStart(9)} ${(j.length/1024).toFixed(0).padStart(14)} ${sms.toFixed(1).padStart(14)}`);
    marks.delete(opened);
  }
  if (opened >= 279) break;
}
