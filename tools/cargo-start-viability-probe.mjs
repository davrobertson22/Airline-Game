// @not-a-test — probe for the subsidiaries design, package 3 (Pax/Cargo setup choice).
// Question: is a CARGO-ONLY start a viable whole game, next to a passenger start?
//
// A simple greedy bot plays both starts from the same hubs: every 4 weeks, if
// cash covers the lease deposit plus a 12-week cost reserve, it leases one more
// aircraft of a fixed type and opens the best unserved lane from the hub
// (by the airport's passenger or cargo score, within range), trying 14→3
// flights a week until the engine accepts. Pax fares at 1.1× reference. No
// pricing tweaks, no hubs, no refinements: the same dumb policy for both, so the
// comparison is the point, not the absolute numbers.
//
//   node --import ./tools/_register-loader.mjs tools/cargo-start-viability-probe.mjs [years] [hubs...]

const store = new Map();
globalThis.window = globalThis.window ?? { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k), clear:()=>store.clear() };

const { gameReducer, freshState } = await import('../src/store/GameContext.jsx');
const { defaultClassPrices, referencePrice, routeDistanceKm } = await import('../src/utils/simulation.js');
const { AIRPORTS, getAirportScores, getAirportCargoScore } = await import('../src/data/airports.js');
const { AIRCRAFT_TYPES, LEASE_DEPOSIT_WEEKS } = await import('../src/data/aircraft.js');

const YEARS = Number(process.argv[2] ?? 10);
const HUBS = process.argv.slice(3).length ? process.argv.slice(3) : ['FRA', 'ORD', 'HKG', 'DXB'];
const PLANS = {
  ...(process.env.PAX ? { pax: { typeId: 'b737800', cargo: false } } : {}),
  cargo: { typeId: 'b757200pf',  cargo: true  },

};

function seedRandom(seed) {
  let x = seed >>> 0;
  Math.random = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}
const scoreOf = (code, cargo) => {
  if (cargo) return Number(getAirportCargoScore?.(code)) || 0;
  const s = getAirportScores?.(code);
  return Number(typeof s === 'number' ? s : s?.total ?? s?.score ?? s?.business ?? 0) || (AIRPORTS.find(a => a.code === code)?.population ?? 0);
};


function makeOpener(hub, plan) {
  return (s, dest) => {
    const before = s.fleet.length;
    s = gameReducer(s, { type: 'LEASE_AIRCRAFT', typeId: plan.typeId });
    const ac = s.fleet.length > before ? s.fleet[s.fleet.length - 1] : null;
    if (!ac) return null;
    s = gameReducer(s, { type: 'ADD_GATE', airportCode: hub });
    s = gameReducer(s, { type: 'ADD_GATE', airportCode: dest });
    for (const f of [14, 10, 7, 5, 3]) {
      const list0 = plan.cargo ? (s.cargoRoutes ?? []) : s.routes;
      s = gameReducer(s, plan.cargo
        ? { type: 'ADD_CARGO_ROUTE', aircraftId: ac.id, origin: hub, destination: dest, weeklyFrequency: f }
        : { type: 'ADD_ROUTE', aircraftId: ac.id, origin: hub, destination: dest, weeklyFrequency: f });
      const list1 = plan.cargo ? (s.cargoRoutes ?? []) : s.routes;
      if (list1.length > list0.length) {
        if (!plan.cargo) s = { ...s, routePricing: { ...s.routePricing,
          [[hub, dest].sort().join('-')]: defaultClassPrices(Math.round(referencePrice(hub, dest) * 1.1)) } };
        return { state: s, routeId: list1[list1.length - 1].id };
      }
    }
    return null;
  };
}

function play(hub, plan) {
  const openLane = makeOpener(hub, plan);
  seedRandom(12345);
  const type = AIRCRAFT_TYPES.find(t => t.id === plan.typeId);
  let s = gameReducer(freshState(), { type: 'START_GAME', airlineName: 'Probe', hub, enableObjectives: false });
  s = { ...s, crewPipeline: false };
  const ranked = AIRPORTS
    .filter(a => a.code !== hub && routeDistanceKm(hub, a.code) > 250 && routeDistanceKm(hub, a.code) < type.range * 0.9)
    .map(a => ({ code: a.code, score: scoreOf(a.code, plan.cargo) }))
    .sort((a, b) => b.score - a.score).map(a => a.code);
  const served = new Set();
  const yearly = [];
  let firstBillion = null;
  const weeks = YEARS * 52;
  for (let w = 0; w < weeks; w++) {
    if (w % 4 === 0) {
      const last = s.financialHistory.at(-1);
      const reserve = 12 * (last?.totalCost ?? 0);
      const deposit = (type.weeklyLease ?? 0) * (LEASE_DEPOSIT_WEEKS ?? 4);
      if (s.cash - reserve > deposit * 1.5) {
        // Trial the 8 best-scored unserved lanes for 2 weeks each on a copy;
        // open the one whose lane earned most after lease and maintenance.
        let best = null;
        for (const dest of ranked.filter(c => !served.has(c)).slice(0, 8)) {
          const t = openLane(s, dest);
          if (!t) { served.add(dest); continue; }
          let tr = t.state;
          for (let i = 0; i < 2; i++) tr = gameReducer(tr, { type: 'ADVANCE_WEEK' });
          const res = (plan.cargo ? tr.lastReport?.cargoRouteResults : tr.lastReport?.routeResults) ?? [];
          const r = res.find(x => x.routeId === t.routeId);
          const p = r ? (r.trueProfit ?? r.profit ?? 0) : -Infinity;
          if (!best || p > best.p) best = { dest, p, state: t.state };
        }
        if (best && best.p > 0) { s = best.state; served.add(best.dest); }
        else if (best) served.add(best.dest);
      }
    }
    s = gameReducer(s, { type: 'ADVANCE_WEEK' });
    if (s.phase !== 'playing') { yearly.push({ y: Math.ceil((w + 1) / 52), bankrupt: true }); break; }
    const loans = (s.loans ?? []).reduce((a, l) => a + (l.principal ?? 0), 0);
    const net = s.cash - loans;
    if (firstBillion == null && net >= 1e9) firstBillion = (w + 1) / 52;
    if ((w + 1) % 52 === 0) {
      const yr = s.financialHistory.slice(-52);
      yearly.push({
        y: (w + 1) / 52, netCashM: Math.round(net / 1e6),
        profitM: Math.round(yr.reduce((a, h) => a + h.profit, 0) / 1e6),
        fleet: s.fleet.length,
      });
    }
  }
  return { yearly, firstBillion };
}

for (const hub of HUBS) {
  for (const [name, plan] of Object.entries(PLANS)) {
    const t0 = Date.now();
    const { yearly, firstBillion } = play(hub, plan);
    const row = yearly.map(y => y.bankrupt ? `Y${y.y}:BANKRUPT` : `Y${y.y}:${y.netCashM}M/${y.fleet}ac`).join(' ');
    console.log(`${hub} ${name.padEnd(10)} $1B net cash: ${firstBillion ? firstBillion.toFixed(1) + 'y' : 'never'}  (${((Date.now() - t0) / 1000).toFixed(0)}s)\n   ${row}`);
  }
}
