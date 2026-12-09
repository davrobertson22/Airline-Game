// Throwaway probe: how big is a save shaped like the player report of
// 2026-09-08 (started 1978, now 1991 = 13 game years, 279 routes, 160 aircraft)?
//   node --import ./tools/_register-loader.mjs tools/_probe-save-bazooka.mjs
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
const { AIRPORTS } = await import(process.env.PWD + '/src/data/airports.js');

let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Atlantic Airways', hub:'LGW' });
for (let w=1; w<=52*13; w++) s = gameReducer(s, { type:'ADVANCE_WEEK' });

const codes = Object.keys(AIRPORTS).slice(0, 300);
const fleet = Array.from({length:160}, (_,i)=>({
  id:`ac-${i}-abcde`, typeId:'b737-800', name:`Boeing 737-800 #${i+1}`, tailNumber:`G-AB${String(i).padStart(2,'0')}`,
  status:'assigned', ageWeeks: 200 + i, ownershipType: i%2 ? 'owned':'leased',
  config:{ firstClass:0, businessClass:16, premiumEconomy:0, economy:150, seatQuality:2, serviceQuality:2 },
  fuelMod:1, rangeMod:1, maintMod:1, engineId:'cfm56-7b', engineLabel:'CFM56-7B', hasWingtips:true,
}));
const routes = [], routePricing = {}, routeCatering = {};
for (let i=0;i<279;i++){
  const o = codes[i % codes.length], d = codes[(i*7+13) % codes.length];
  routes.push({ id:`rt-${i}-abcde`, origin:o, destination:d, stops:[o,d], aircraftId:fleet[i%160].id,
                weeklyFrequency: 7, hub:'LGW', season:null, weeksOpen: 100 });
  const pk = [o,d].sort().join('-');
  routePricing[pk] = { economy:180, premiumEconomy:260, businessClass:640, firstClass:1400 };
  routeCatering[pk] = 'full';
}
const big = { ...s, fleet, routes, routePricing, routeCatering };

const kb = n => (n/1024).toFixed(1)+' KB';
const rows = Object.entries(big).map(([k,v])=>[k, JSON.stringify(v??null).length]).sort((a,b)=>b[1]-a[1]);
const total = JSON.stringify(big).length;
console.log(`TOTAL state JSON: ${kb(total)}   (UTF-16 in localStorage: ${kb(total*2)})`);
for (const [k,n] of rows.slice(0,14)) console.log(`   ${k.padEnd(22)} ${kb(n)}`);
console.log(`\nstatsHistory entries ${big.statsHistory?.length}  newsLog ${big.newsLog?.length}  financialHistory ${big.financialHistory?.length}  competitors ${big.competitors?.length}`);
const one = total*2;
console.log(`\nautosave + 1 slot  = ${kb(one*2)} of a 5 MiB budget`);
console.log(`autosave + 3 slots = ${kb(one*4)} of a 5 MiB budget`);
import { gzipSync } from 'node:zlib';
const j = JSON.stringify(big);
const g = gzipSync(Buffer.from(j),{level:6}).toString('base64');
console.log(`\ngzip6+base64: ${kb(g.length)} chars -> ${kb(g.length*2)} UTF-16  (ratio ${(j.length/g.length).toFixed(1)}x)`);
