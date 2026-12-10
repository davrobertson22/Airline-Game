import { committedRoutesByAircraft, activeCharterOps } from './simulation.js';

/**
 * One tail's own routes — the ones it flies, a reserve is covering for it, and
 * its live charter contracts — without walking the route tables for every tail
 * asked about. (Ported from Headwinds' performance round 3, Dec 2026; Tailwinds
 * adds the charter table.)
 *
 * routesCommittedTo(id, routes, cargoRoutes, charters) scans every table for
 * the one tail it is given. A page that asks about every tail in turn (the
 * Routes page's "which aircraft have hours left", the planners' aircraft
 * pickers) pays fleet × routes on every redraw: ~600,000 steps at 1,241 tails
 * and 488 routes. The tables are indexed once per set of arrays instead, and
 * each tail is handed only its own lists.
 *
 * Every engine helper that takes (aircraftId, …, routes, cargoRoutes, …,
 * charters) and starts from routesCommittedTo gives the same answer on a
 * tail's own lists as on the whole tables — those are exactly the records it
 * keeps, in table order — so call sites pass `mine.pax, mine.cargo,
 * mine.charters` and nothing else changes (tools/tail-routes-test.mjs).
 */
const NONE = Object.freeze([]);
const NO_TAIL = Object.freeze({ pax: NONE, cargo: NONE, charters: NONE });
// routes array -> WeakMap(cargo array -> WeakMap(charters array -> Map(tailId -> lists)))
const INDEX = new WeakMap();

function indexFor(routes, cargoRoutes, charters) {
  let byCargo = INDEX.get(routes);
  if (!byCargo) { byCargo = new WeakMap(); INDEX.set(routes, byCargo); }
  let byCharters = byCargo.get(cargoRoutes);
  if (!byCharters) { byCharters = new WeakMap(); byCargo.set(cargoRoutes, byCharters); }
  let index = byCharters.get(charters);
  if (!index) { index = committedRoutesByAircraft(routes, cargoRoutes, charters); byCharters.set(charters, index); }
  return index;
}

/**
 * { pax, cargo, charters } for one tail, in table order; empty lists for a
 * tail with nothing. `charters` holds only live contracts (activeCharterOps),
 * which is all routesCommittedTo ever reads from that table.
 */
export function tailRoutesIn(routes, cargoRoutes, charters, aircraftId) {
  return indexFor(routes ?? NONE, cargoRoutes ?? NONE, charters ?? NONE).get(aircraftId) ?? NO_TAIL;
}

/** The same from a game state. */
export function tailRoutesOf(state, aircraftId) {
  return tailRoutesIn(state?.routes, state?.cargoRoutes, state?.charters, aircraftId);
}

/** routesCommittedTo's list for one tail: passenger routes, then cargo, then live charters. */
export function tailCommitted(routes, cargoRoutes, charters, aircraftId) {
  const mine = tailRoutesIn(routes, cargoRoutes, charters, aircraftId);
  return (mine.cargo.length || mine.charters.length) ? [...mine.pax, ...mine.cargo, ...mine.charters] : mine.pax;
}

export { activeCharterOps };

/**
 * Tails by id, the first one of each id winning — exactly what
 * fleet.find(a => a.id === id) returns, in one pass instead of one per lookup.
 */
export function tailsById(fleet) {
  const m = new Map();
  for (const a of fleet ?? []) if (a && !m.has(a.id)) m.set(a.id, a);
  return m;
}
