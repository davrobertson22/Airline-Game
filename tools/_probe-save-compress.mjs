// Throwaway probe: compression ratio + CPU cost of compressing a late-game save.
//   node --import ./tools/_register-loader.mjs tools/_probe-save-compress.mjs
// Numbers quoted in docs/save-storage-indexeddb-plan.md come from this.
const store = new Map();
globalThis.localStorage = { getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };
const { gameReducer, freshState } = await import(process.env.PWD + '/src/store/GameContext.jsx');
import { gzipSync, gunzipSync } from 'node:zlib';
let s = gameReducer(freshState(), { type:'START_GAME', airlineName:'Probe Air', hub:'JFK' });
for (let w=1; w<=1040; w++) s = gameReducer(s, { type:'ADVANCE_WEEK' });
const t = (label, fn, n=20) => { const a=performance.now(); let r; for(let i=0;i<n;i++) r=fn(); const ms=(performance.now()-a)/n; console.log(`${label.padEnd(34)} ${ms.toFixed(1)} ms`); return r; };
const j = t('JSON.stringify (today, per save)', () => JSON.stringify(s));
const b = t('  + gzip level 6', () => gzipSync(Buffer.from(j), {level:6}));
t('  + gzip level 9', () => gzipSync(Buffer.from(j), {level:9}));
t('  + gzip 6 then base64', () => gzipSync(Buffer.from(j),{level:6}).toString('base64'));
t('boot: JSON.parse (today)', () => JSON.parse(j));
t('boot: gunzip + JSON.parse', () => JSON.parse(gunzipSync(b).toString()));
console.log('\nsize gzip6:', (gzipSync(Buffer.from(j),{level:6}).length/1024).toFixed(1),'KB  gzip9:', (gzipSync(Buffer.from(j),{level:9}).length/1024).toFixed(1),'KB');
