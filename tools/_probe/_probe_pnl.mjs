import { gameReducer, freshState } from '../src/store/GameContext.jsx';
function seedRandom(seed){let x=seed>>>0;Math.random=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296;};}

import { defaultClassPrices, referencePrice } from '../src/utils/simulation.js';
const DESTS = ['ORD', 'LAX', 'MIA', 'BOS', 'SFO', 'ATL'];
const SEED=Number(process.argv[2]);seedRandom(SEED);
let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Probe Air', hub: 'JFK', enableObjectives: false });
s = { ...s, cash: 5e9 };
for (let i = 0; i < 10; i++) s = gameReducer(s, { type: 'ADD_GATE', airportCode: 'JFK' });
for (const d of DESTS) { s = gameReducer(s, { type: 'BUY_AIRCRAFT', typeId: 'b737800' }); const ac = s.fleet.at(-1).id; s = gameReducer(s, { type: 'ADD_GATE', airportCode: d }); s = gameReducer(s, { type: 'ADD_ROUTE', aircraftId: ac, origin: 'JFK', destination: d, weeklyFrequency: 21 }); }
const rp = { ...s.routePricing }; for (const d of DESTS) rp[['JFK', d].sort().join('-')] = defaultClassPrices(Math.round(referencePrice('JFK', d) * 1.15));
s = { ...s, routePricing: rp, awareness: 70, crewPipeline: false, hubs: { ...s.hubs, JFK: { tier: 2, tierSince: 0 } }, fleet: s.fleet.map(a => ({ ...a, ageWeeks: 500, ownershipType: 'owned' })) };
let tax=0, unp=0, both=0;
for (let i=0;i<160;i++){ s=gameReducer(s,{type:'ADVANCE_WEEK'}); const r=s.lastReport; const u=(r?.maintenanceChecks?.spend??0)+(r?.mro?.aogSpend??0)-(r?.mro?.aogInsurance??0); if((r?.corporateTax??0)>0)tax++; if(u!==0)unp++; if(u!==0&&(r?.corporateTax??0)>0)both++;  }
console.log(SEED,{tax,unp,both});
