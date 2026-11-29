// Performance profile of a large, long Tailwinds game (Nov 2026: players report
// the game gets slow when large). Builds a big sandbox airline, runs the world
// for many years, and reports tick cost, state size and save cost over time.
//   node --import ./tools/_register-loader.mjs tools/perf-profile.mjs [years] [targetRoutes]
//   PERF_STATE=/tmp/big.json  resumable: loads the state if the file exists (skips
//   the build), runs until PERF_BUDGET_S seconds (default unlimited) and writes
//   the state back, so a long run can be done in short slices.
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const root = process.env.PWD;
const { gameReducer, freshState, addRouteBlockReason } = await import(root + '/src/store/GameContext.jsx');
const fs = await import('node:fs');
const { AIRPORTS: AP_LIST } = await import(root + '/src/data/airports.js');
const AIRPORTS = Object.fromEntries(AP_LIST.map(a => [a.code, a]));
const { routeDistanceKm } = await import(root + '/src/utils/simulation.js').catch(() => ({}));
const YEARS = Number(process.argv[2] ?? 20);
const TARGET = Number(process.argv[3] ?? 300);

const STATE_FILE = process.env.PERF_STATE;
const BUDGET = Number(process.env.PERF_BUDGET_S ?? Infinity) * 1000;
const resumed = STATE_FILE && fs.existsSync(STATE_FILE);
let s = resumed ? gameReducer(freshState(), { type:'LOAD_STATE', payload: JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) })
  : gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'LHR',
  sandbox:true, startCash:10_000_000_000, sandboxInstantDelivery:true });
const rich = () => { s = { ...s, cash: Math.max(s.cash, 5e10) }; };
const hav = (a,b) => { const A=AIRPORTS[a],B=AIRPORTS[b]; const r=Math.PI/180;
  const dl=(B.lat-A.lat)*r, dn=(B.lon??B.lng)-(A.lon??A.lng); const x=Math.sin(dl/2)**2+Math.cos(A.lat*r)*Math.cos(B.lat*r)*Math.sin(dn*r/2)**2; return 12742*Math.asin(Math.sqrt(x)); };
const dist = routeDistanceKm ?? hav;
const reasons = {};
function open(origin, dest) {
  const d = dist(origin, dest);
  const typeId = d < 3500 ? 'a321neo' : 'b7879';
  const before = s.fleet.length;
  rich();
  s = gameReducer(s, { type:'ORDER_AIRCRAFT', typeId, quantity:1, ownershipType:'buy' });
  if (s.fleet.length === before) { reasons['order:'+typeId]=(reasons['order:'+typeId]??0)+1; return false; }
  const ac = s.fleet[s.fleet.length-1];
  s = { ...s, gates: { ...s.gates, [origin]: 400, [dest]: Math.max(s.gates?.[dest] ?? 0, 6) } };
  const freq = d < 1500 ? 14 : 7;
  const act = { type:'ADD_ROUTE', origin, destination:dest, aircraftId:ac.id, weeklyFrequency:freq };
  const why = addRouteBlockReason(s, act);
  if (why) { const k = String(why.code ?? why.reason ?? why).slice(0,50); reasons[k]=(reasons[k]??0)+1; return false; }
  const rb = s.routes.length; s = gameReducer(s, act); return s.routes.length > rb;
}
const big = Object.keys(AIRPORTS).filter(c => c !== 'LHR')
  .sort((a,b) => (AIRPORTS[b].population ?? AIRPORTS[b].pop ?? 0) - (AIRPORTS[a].population ?? AIRPORTS[a].pop ?? 0));
let tb = performance.now();
if (!resumed) for (const d of big) { if (s.routes.length >= TARGET) break; if (dist('LHR', d) > 13000) continue; open('LHR', d); }
console.log(`built ${s.routes.length} routes, ${s.fleet.length} aircraft in ${((performance.now()-tb)/1000).toFixed(1)}s; blocks:`, reasons);

const keyKB = () => Object.entries(s).map(([k,v]) => [k, (JSON.stringify(v)?.length ?? 0)/1024]).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([k,v])=>`${k}:${v.toFixed(0)}`).join(' ');
const rivalStats = () => { const c = s.competitors ?? []; const r = c.reduce((n,x)=>n+(Array.isArray(x.routes) ? x.routes.length : Object.keys(x.routes ?? {}).length),0); const f = c.reduce((n,x)=>n+(x.fleet?.length ?? 0),0); return `${c.length} rivals/${r} routes/${f} ac`; };
if (!resumed) console.log('year  week  tick ms (avg of 13)  max ms  state KB  stringify ms  ' );
const t0 = performance.now();
const endAbs = (s.perfStartYear ?? s.year) + YEARS;
if (!resumed) s = { ...s, perfStartYear: s.year };
let out = false;
for (let y = s.year; y <= endAbs && !out; y++) {
  const times = [];
  for (let w = 0; w < 52; w++) {
    if (performance.now() - t0 > BUDGET) { out = true; break; }
    rich();
    const a = performance.now(); s = gameReducer(s, { type:'ADVANCE_WEEK' }); times.push(performance.now() - a);
    s = { ...s, showDebrief:false, pendingToasts: [] };
  }
  if (times.length >= 13) {
    const last = times.slice(-13); const avg = last.reduce((a,b)=>a+b,0)/last.length;
    const a = performance.now(); const j = JSON.stringify(s); const sms = performance.now() - a;
    console.log(`${s.year} ${String(s.week).padStart(4)} ${avg.toFixed(0).padStart(10)} ${Math.max(...last).toFixed(0).padStart(14)} ${(j.length/1024).toFixed(0).padStart(9)} ${sms.toFixed(1).padStart(10)}  | ${s.routes.length} routes ${s.fleet.length} ac, ${rivalStats()} | ${keyKB()}`);
  }
}
console.log(`total ${((performance.now()-t0)/1000).toFixed(0)}s`);
if (STATE_FILE) fs.writeFileSync(STATE_FILE, JSON.stringify(s));
console.log(out ? 'paused (budget); run again to continue' : 'done');
