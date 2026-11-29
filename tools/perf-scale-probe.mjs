// Tick cost vs size of the player's network (one hub, sandbox, week one).
//   node --import ./tools/_register-loader.mjs tools/perf-scale-probe.mjs 300 [marketDev=1]
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const root = process.env.PWD;
const { gameReducer, freshState, addRouteBlockReason } = await import(root + '/src/store/GameContext.jsx');
const { AIRPORTS: AP_LIST } = await import(root + '/src/data/airports.js');
const AIRPORTS = Object.fromEntries(AP_LIST.map(a => [a.code, a]));
const N = Number(process.argv[2] ?? 300);
const devOff = process.argv[3] === '0';
let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'LHR', sandbox:true, startCash:1e10, sandboxInstantDelivery:true });
if (devOff) s = { ...s, marketDevWorld: false };
const R = Math.PI/180;
const km = (a,b) => { const A=AIRPORTS[a],B=AIRPORTS[b]; const x=Math.sin((B.lat-A.lat)*R/2)**2+Math.cos(A.lat*R)*Math.cos(B.lat*R)*Math.sin(((B.lon??B.lng)-(A.lon??A.lng))*R/2)**2; return 12742*Math.asin(Math.sqrt(x)); };
const codes = Object.keys(AIRPORTS).sort((a,b)=>(AIRPORTS[b].population??0)-(AIRPORTS[a].population??0));
for (const d of codes) {
  if (s.routes.length >= N) break; if (d === 'LHR' || km('LHR', d) > 13000) continue;
  const typeId = km('LHR', d) < 3500 ? 'a321neo' : 'b7879';
  s = { ...s, cash: 5e10 }; const n = s.fleet.length;
  s = gameReducer(s, { type:'ORDER_AIRCRAFT', typeId, quantity:1, ownershipType:'buy' }); if (s.fleet.length === n) continue;
  s = { ...s, gates: { ...s.gates, LHR: 5000, [d]: 6 } };
  const act = { type:'ADD_ROUTE', origin:'LHR', destination:d, aircraftId:s.fleet[s.fleet.length-1].id, weeklyFrequency:7 };
  if (!addRouteBlockReason(s, act)) s = gameReducer(s, act);
}
const times = [];
for (let w = 0; w < 6; w++) { s = { ...s, cash: 5e10, pendingToasts: [], showDebrief:false }; const a = performance.now(); s = gameReducer(s, { type:'ADVANCE_WEEK' }); times.push(performance.now()-a); }
const t = times.slice(1).sort((a,b)=>a-b);
if (process.env.PERF_DUMP) (await import("node:fs")).writeFileSync(process.env.PERF_DUMP, JSON.stringify(s));
console.log(`${s.routes.length} routes  marketDev ${s.marketDevWorld ? 'on ' : 'off'}  median tick ${t[2].toFixed(0)} ms  (min ${t[0].toFixed(0)}, max ${t[4].toFixed(0)})  state ${(JSON.stringify(s).length/1024).toFixed(0)} KB`);
