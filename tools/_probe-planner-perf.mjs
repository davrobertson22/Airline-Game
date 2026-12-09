// Throwaway probe: Route Planner per-render cost vs network size (Discord, TheCookiesGuy 2026-09-14).
//   node --import ./tools/_register-loader.mjs tools/_probe-planner-perf.mjs
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
const { AIRPORTS } = await import(process.env.PWD + '/src/data/airports.js');
const { AIRCRAFT_TYPES } = await import(process.env.PWD + '/src/data/aircraft.js');
const { rankAircraftForRoute, seasonalProfitByType } = await import(process.env.PWD + '/src/models/aircraftRecommender.js');
const { projectRouteAddition } = await import(process.env.PWD + '/src/models/pairShare.js');
const { deployableFleetForRoute, routeDistanceKm, effectiveRangeKm, aircraftOrderable, currentGameDate } = await import(process.env.PWD + '/src/utils/simulation.js');
let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'LGW' });
s = { ...s, cash: 5e11 };
const codes = AIRPORTS.map(a=>a.code).filter(c=>c!=='LGW' && c!=='JFK' && routeDistanceKm('LGW', c) > 300 && routeDistanceKm('LGW', c) < 5500);
const marks = new Set([1,25,50,100,150,200,279]);
let opened = 0;
const t = (fn) => { const a=performance.now(); const r=fn(); return [performance.now()-a, r]; };
console.log('routes fleet | project1 ms | rank(all types) ms  n | strip5 ms | deployable ms');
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
    s = { ...s, fleet: s.fleet.filter(a => s.routes.some(r => r.aircraftId === a.id)) };
    const origin='LGW', destination='JFK';
    const distKm = routeDistanceKm(origin, destination);
    const gameDate = currentGameDate(s);
    const types = AIRCRAFT_TYPES.filter(ty => !ty.freighter && effectiveRangeKm({typeId:ty.id}, ty) >= distKm);
    const [p1] = t(() => projectRouteAddition(s, { origin, destination, aircraft:{id:'p',typeId:'a320ceo',ageWeeks:0}, weeklyFrequency:7, ticketPrice:300, gameDate }));
    const [rk, rows] = t(() => rankAircraftForRoute(s, { origin, destination, distKm, types, weeklyFrequency:7, ticketPrice:300, gameDate }));
    const [st] = t(() => seasonalProfitByType(s, { origin, destination, distKm, types: rows.slice(0,5).map(r=>r.type), weeklyFrequency:7, ticketPrice:300, gameDate }));
    const [dp] = t(() => deployableFleetForRoute({ fleet:s.fleet, existingRoutes:s.routes, charters:[], typeId:'a320ceo', origin, dest:destination, distKm, weeklyFrequency:7 }));
    console.log(`${String(opened).padStart(6)} ${String(s.fleet.length).padStart(5)} | ${p1.toFixed(1).padStart(11)} | ${rk.toFixed(1).padStart(15)} ${String(types.length).padStart(4)} | ${st.toFixed(1).padStart(9)} | ${dp.toFixed(2).padStart(13)}`);
    marks.delete(opened);
  }
  if (opened >= 279) break;
}
