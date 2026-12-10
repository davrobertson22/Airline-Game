/**
 * Per-route standalone simulation results, kept across redraws while nothing
 * they depend on has changed.
 *
 * Finance's P&L re-ran simulateRoute for every route whenever any route or
 * the projection changed: ~64 ms at phone speed for 488 routes on each fare
 * edit, twice (once on the edit, again when the projection lands; browser
 * profile, 10 Dec 2026). A fare edit changes one pair.
 *
 * The context is deliberately broad: EVERY top-level slice of the state
 * except the route tables and the fare table, plus the raw (un-hydrated)
 * routes array and whatever extras the caller passes (fuel multiplier, fleet
 * utilisation). Any of those changing clears the cache. What is left to vary
 * — one pair's fares — reaches a route only through its own hydrated object,
 * which hydration replaces for exactly the routes on that pair (GameContext
 * hydrateOne). No helper simulateRoute's callers use reads another pair's
 * fares (tools/route-sim-cache-test.mjs holds results equal to a fresh run).
 */
const SKIP = new Set(['routes', 'routePricing']);

export function makeRouteSimCache() {
  return { ctx: null, byRoute: new WeakMap() };
}

/** The values a route's standalone result may depend on, other than the route and its tail. */
export function routeSimContext(state, rawRoutes, extras = []) {
  const out = [rawRoutes];
  for (const k of Object.keys(state ?? {})) {
    if (SKIP.has(k)) continue;
    out.push(k, state[k]);
  }
  for (const x of extras) out.push(x);
  return out;
}

function sameContext(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

/** Start a pass: keep the cache if the context is the same, otherwise start afresh. */
export function routeSimPass(cache, ctx) {
  if (!sameContext(cache.ctx, ctx)) { cache.ctx = ctx; cache.byRoute = new WeakMap(); }
  return cache;
}

/** run() for (route, aircraft), or the result kept from an earlier pass in this context. */
export function cachedRouteSim(cache, route, aircraft, run) {
  if (!route || typeof route !== 'object') return run();
  const hit = cache.byRoute.get(route);
  if (hit && hit.aircraft === aircraft) return hit.result;
  const result = run();
  cache.byRoute.set(route, { aircraft, result });
  return result;
}
