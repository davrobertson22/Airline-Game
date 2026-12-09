// Throwaway probe: CPU profile of one ADVANCE_WEEK at 279 routes.
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
const { AIRPORTS } = await import(process.env.PWD + '/src/data/airports.js');
import { Session } from 'node:inspector/promises';
let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'LGW' });
s = { ...s, cash: 5e11 };
let opened = 0;
for (const d of Object.keys(AIRPORTS)) {
  if (d==='LGW') continue;
  const b = s.fleet.length;
  s = gameReducer(s, { type:'BUY_AIRCRAFT', typeId:'a320ceo' });
  if (s.fleet.length===b) continue;
  const ac = s.fleet.at(-1);
  s = { ...s, cash:5e11, gates:{...s.gates, LGW:200, [d]:8} };
  const rb = s.routes.length;
  s = gameReducer(s, { type:'ADD_ROUTE', origin:'LGW', destination:d, aircraftId:ac.id, weeklyFrequency:7 });
  if (s.routes.length>rb) opened++;
  if (opened>=279) break;
}
s = { ...s, cash: 5e11 };
const sess = new Session(); sess.connect();
await sess.post('Profiler.enable'); await sess.post('Profiler.setSamplingInterval', { interval: 200 });
await sess.post('Profiler.start');
for (let i=0;i<3;i++) s = gameReducer(s, { type:'ADVANCE_WEEK' });
const { profile } = await sess.post('Profiler.stop');
const self = new Map();
const byId = new Map(profile.nodes.map(n=>[n.id,n]));
const counts = new Map();
for (const id of profile.samples) counts.set(id,(counts.get(id)??0)+1);
const totalS = profile.samples.length;
for (const [id,c] of counts) {
  const n = byId.get(id); if(!n) continue;
  const f = n.callFrame;
  const key = `${f.functionName||'(anon)'}  ${(f.url||'').split('/').slice(-1)[0]}:${f.lineNumber+1}`;
  self.set(key,(self.get(key)??0)+c);
}
const dur = (profile.endTime-profile.startTime)/1000;
console.log(`3 ticks in ${dur.toFixed(0)} ms  (${(dur/3).toFixed(0)} ms/tick), ${totalS} samples\n`);
console.log('SELF TIME (top 25)');
for (const [k,c] of [...self].sort((a,b)=>b[1]-a[1]).slice(0,25))
  console.log(`  ${(100*c/totalS).toFixed(1).padStart(5)}%  ${(dur*c/totalS).toFixed(0).padStart(5)} ms  ${k}`);
