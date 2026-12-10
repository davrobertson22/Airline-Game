// ─────────────────────────────────────────────────────────────────────────────
// BRANDS — the airlines in the player's group (subsidiaries design, package 1)
//
// Design: Project doc claude/subsidiaries-design.md.
//
// A group is one company with one or more airlines. Package 1 lays the data
// model down with exactly ONE airline, the starting airline, and changes no
// behaviour: every save and every new game ticks exactly as before.
//
// The starting airline is a READ-THROUGH onto the fields the game already
// keeps at the top of the state (airlineName, airlineCode, logo, homeCountry,
// awareness, financialHistory). It stores only what is new: its id, kind and
// origin. That way SET_BRANDING, the weekly tick and every screen that reads
// state.airlineName keep working untouched, and the brand can never drift out
// of step with them.
//
// Ownership tags. Aircraft, routes, cargo routes and charter contracts carry
// an optional `brandId`; hubs carry an optional `designatedBy`. A missing tag
// means the starting airline, so nothing has to be stamped for one airline
// and old saves need no rewrite. Read tags only through brandIdOf() /
// hubDesignatedBy().
// ─────────────────────────────────────────────────────────────────────────────

export const START_BRAND_ID = 'main';

/** Airline kinds. 'mixed' (passenger aircraft AND freighters) is the
 *  starting airline of every game until the Pax/Cargo setup step ships
 *  (package 3); after that it is kept only for saves from before it. */
export const BRAND_KINDS = ['mixed', 'pax', 'cargo'];

/** Hard cap on airlines in a group (starting airline + 3 subsidiaries). */
export const MAX_BRANDS = 4;

/** The stored record for the starting airline. */
export function startingBrandRecord(kind = 'mixed') {
  return {
    id:     START_BRAND_ID,
    kind:   BRAND_KINDS.includes(kind) ? kind : 'mixed',
    origin: 'start',
  };
}

/**
 * Well-formed `brands` for a state: keeps valid records, always has the
 * starting airline first, drops duplicates and anything past the cap.
 * A save from before brands existed gets [starting airline, mixed].
 */
export function reconcileBrands(rawBrands) {
  const list = Array.isArray(rawBrands) ? rawBrands : [];
  const seen = new Set();
  const out = [];
  const start = list.find(b => b && b.id === START_BRAND_ID);
  out.push(start
    ? { ...startingBrandRecord(start.kind), ...start, id: START_BRAND_ID, origin: 'start' }
    : startingBrandRecord('mixed'));
  seen.add(START_BRAND_ID);
  for (const b of list) {
    if (!b || typeof b.id !== 'string' || !b.id || seen.has(b.id)) continue;
    if (!BRAND_KINDS.includes(b.kind) || b.kind === 'mixed') continue; // only the starting airline may be mixed
    if (out.length >= MAX_BRANDS) break;
    seen.add(b.id);
    out.push({ ...b });
  }
  return out;
}

/** Brand id that owns an aircraft, route, cargo route or contract. */
export function brandIdOf(entity) {
  return (entity && typeof entity.brandId === 'string' && entity.brandId) || START_BRAND_ID;
}

/** Brand id that designated a hub (state.hubs[code]). */
export function hubDesignatedBy(hubEntry) {
  return (hubEntry && typeof hubEntry.designatedBy === 'string' && hubEntry.designatedBy) || START_BRAND_ID;
}

/** The airlines in the player's group, starting airline first. */
export function groupBrands(state) {
  const b = state?.brands;
  return Array.isArray(b) && b.length ? b : [startingBrandRecord()];
}

/** True when `brandId` is one of the player's own airlines. */
export function isOwnBrand(state, brandId) {
  const id = brandId || START_BRAND_ID;
  return groupBrands(state).some(b => b.id === id);
}

/**
 * Everything a screen needs about one airline. The starting airline reads
 * through to the top-level fields; a subsidiary (package 4) reads its own.
 */
export function brandView(state, brandId = START_BRAND_ID) {
  const rec = groupBrands(state).find(b => b.id === brandId);
  if (!rec) return null;
  if (rec.id === START_BRAND_ID) {
    return {
      ...rec,
      name:        state?.airlineName ?? '',
      code:        state?.airlineCode ?? null,
      logoId:      state?.logoId ?? null,
      logoColor:   state?.logoColor ?? null,
      homeCountry: state?.homeCountry ?? '',
      awareness:   state?.awareness ?? null,
    };
  }
  return { ...rec };
}

/** Filter a list of owned things (fleet, routes…) to one airline; 'all' keeps every one. */
export function filterByBrand(list, brandId) {
  if (!Array.isArray(list)) return [];
  if (!brandId || brandId === 'all') return list;
  return list.filter(x => brandIdOf(x) === brandId);
}

// ─── Pax or cargo (package 3) ───────────────────────────────────────────────

/** The starting airline's kind: 'mixed' (saves from before the choice), 'pax' or 'cargo'. */
export function startingKind(state) {
  return groupBrands(state)[0]?.kind ?? 'mixed';
}

/** May an airline of `kind` operate aircraft `type`? */
export function kindAllowsType(kind, type) {
  if (!type) return true;
  if (kind === 'pax') return !type.freighter;
  if (kind === 'cargo') return !!type.freighter;
  return true;
}

/** Player-facing name of a kind. */
export function kindLabel(kind) {
  return kind === 'cargo' ? 'cargo airline' : kind === 'pax' ? 'passenger airline' : 'airline';
}

/** Refusal for an aircraft type the starting airline's kind can't operate, or null. */
export function kindDenial(state, type, brandId = START_BRAND_ID) {
  const rec = brandRecord(state, brandId);
  const kind = rec?.kind ?? 'mixed';
  if (kindAllowsType(kind, type)) return null;
  const name = (rec?.id === START_BRAND_ID ? state?.airlineName : rec?.name) || 'Your airline';
  return {
    code: 'airline_kind', typeId: type.id, kind,
    message: kind === 'pax'
      ? `${name} is a passenger airline, so it can't fly freighters. Freighters need a cargo airline.`
      : `${name} is a cargo airline, so it flies freighters only.`,
  };
}

// ─── Subsidiaries (package 4) ───────────────────────────────────────────────
// Design §4–§7. Slots unlock on GROUP net cash (cash − loan principal still
// owed), once and for good; each new airline picks a home country and Pax or
// Cargo freely, pays a founding cost, then a weekly admin overhead.

/** Net cash needed to unlock airline n (n = 2 is the first subsidiary). */
export const SLOT_THRESHOLDS = { 2: 1e9, 3: 1e10, 4: 1e11 };

/** Founding cost = this share of the slot's threshold, scaled by market size. */
export const FOUNDING_COST_SHARE = 0.05;

/** Weekly admin overhead of each subsidiary (the starting airline pays none). */
export const SUBSIDIARY_ADMIN_WEEKLY = 100_000;
/** Extra admin for a subsidiary based outside the starting airline's country. */
export const CROSS_BORDER_ADMIN_MULT = 1.25;
/** Group coordination: this share of HQ cost per airline beyond the first. */
export const GROUP_COORDINATION_SHARE = 0.01;

/** A new airline's brand awareness: a new carrier's, built up like a new game. */
export const NEW_BRAND_AWARENESS = 10;

/** Group net cash: cash less the principal still owed on loans. */
export function groupNetCash(state, outstanding = (l) => l?.principal ?? 0) {
  const owed = (state?.loans ?? []).reduce((s, l) => s + Math.max(0, Number(outstanding(l)) || 0), 0);
  return (Number(state?.cash) || 0) - owed;
}

/** Highest airline number unlocked by `netCash` (1 = only the starting airline). */
export function slotsForNetCash(netCash) {
  let n = 1;
  for (let k = 2; k <= MAX_BRANDS; k++) if (netCash >= SLOT_THRESHOLDS[k]) n = k;
  return n;
}

/** Airlines the group may have: never falls once reached (state.unlockedSlots). */
export function unlockedSlots(state) {
  return Math.max(1, Math.min(MAX_BRANDS, Number(state?.unlockedSlots) || 1));
}

/** The next airline number to unlock and its threshold, or null at the cap. */
export function nextSlot(state) {
  const n = unlockedSlots(state) + 1;
  return n <= MAX_BRANDS ? { slot: n, threshold: SLOT_THRESHOLDS[n] } : null;
}

/** Market-size multiplier for founding in `country`: 0.5–2 by its airport count. */
export function countryMarketScale(country, airports) {
  if (!country || !Array.isArray(airports) || airports.length === 0) return 1;
  const counts = new Map();
  for (const a of airports) counts.set(a.country, (counts.get(a.country) ?? 0) + 1);
  const sorted = [...counts.values()].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 1;
  const n = counts.get(country) ?? 0;
  return Math.max(0.5, Math.min(2, Math.sqrt(n / median)));
}

/** One-off cost of founding airline number `slot` in `country`. */
export function foundingCost(slot, country, airports) {
  const t = SLOT_THRESHOLDS[slot] ?? SLOT_THRESHOLDS[2];
  return Math.round(t * FOUNDING_COST_SHARE * countryMarketScale(country, airports));
}

/**
 * Check a founding request. `req` = { name, code, kind, homeCountry,
 * positioning }. Returns { ok, reason, brand, cost, slot }.
 */
export function checkFounding(state, req, { airports, absWeek } = {}) {
  const brands = groupBrands(state);
  const slot = brands.length + 1;
  const fail = (reason) => ({ ok: false, reason, slot });
  if (slot > MAX_BRANDS) return fail(`A group can run at most ${MAX_BRANDS} airlines.`);
  if (slot > unlockedSlots(state)) {
    return fail(`Your group unlocks airline ${slot} at $${(SLOT_THRESHOLDS[slot] / 1e9).toLocaleString()}B net cash.`);
  }
  const name = String(req?.name ?? '').trim();
  if (!name) return fail('Give the new airline a name.');
  if (name.length > 40) return fail('Airline names are at most 40 characters.');
  const taken = new Set([state?.airlineName, ...brands.map(b => b.name)].filter(Boolean).map(s => s.toLowerCase()));
  if (taken.has(name.toLowerCase())) return fail('Another airline in your group already has that name.');
  if (req?.kind !== 'pax' && req?.kind !== 'cargo') return fail('Choose Passenger or Cargo.');
  const country = String(req?.homeCountry ?? '');
  if (!country || (Array.isArray(airports) && !airports.some(a => a.country === country))) return fail('Choose a home country.');
  const positioning = req.kind === 'cargo' ? 'cargo'
    : (['full-service', 'low-cost', 'regional'].includes(req?.positioning) ? req.positioning : 'full-service');
  const cost = foundingCost(slot, country, airports);
  if ((Number(state?.cash) || 0) < cost) return fail(`Founding costs $${Math.round(cost / 1e6).toLocaleString()}M.`);
  const code = String(req?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2) || null;
  const ids = new Set(brands.map(b => b.id));
  let i = slot - 1, id;
  do { id = `sub${i++}`; } while (ids.has(id));
  return {
    ok: true, slot, cost,
    brand: {
      id, name, code, kind: req.kind, positioning, homeCountry: country,
      origin: 'founded', createdWeek: absWeek ?? null,
      awareness: NEW_BRAND_AWARENESS, liveryColour: req?.liveryColour ?? null,
    },
  };
}

/** Weekly admin overhead of one airline (0 for the starting airline). */
export function brandAdminWeekly(state, brand) {
  if (!brand || brand.id === START_BRAND_ID) return 0;
  const home = state?.homeCountry;
  const cross = home && brand.homeCountry && brand.homeCountry !== home;
  return Math.round(SUBSIDIARY_ADMIN_WEEKLY * (cross ? CROSS_BORDER_ADMIN_MULT : 1));
}

/** Weekly group coordination cost, paid by the holding company. */
export function groupCoordinationWeekly(state, hqCost) {
  const extra = groupBrands(state).length - 1;
  return extra > 0 ? Math.round(Math.max(0, Number(hqCost) || 0) * GROUP_COORDINATION_SHARE * extra) : 0;
}

/** The airline record for `id`, or the starting airline when unknown. */
export function brandRecord(state, id) {
  const all = groupBrands(state);
  return all.find(b => b.id === (id || START_BRAND_ID)) ?? all[0];
}

/** Kind of the airline `id` ('mixed' | 'pax' | 'cargo'). */
export function brandKind(state, id) {
  return brandRecord(state, id)?.kind ?? 'mixed';
}

/** Home country of the airline `id` (the starting airline reads state.homeCountry). */
export function brandHomeCountry(state, id) {
  const rec = brandRecord(state, id);
  return rec?.id === START_BRAND_ID ? (state?.homeCountry ?? '') : (rec?.homeCountry ?? '');
}

/** Hubs designated by airline `id` (state.hubs filtered). */
export function hubsOfBrand(hubs, id) {
  const out = {};
  for (const [code, h] of Object.entries(hubs ?? {})) if (hubDesignatedBy(h) === (id || START_BRAND_ID)) out[code] = h;
  return out;
}

/** May an aircraft move from its airline to `toId`? Returns a reason or null. */
export function transferDenial(state, aircraft, toId, type) {
  if (!aircraft) return 'No such aircraft.';
  const to = groupBrands(state).find(b => b.id === toId);
  if (!to) return 'No such airline in your group.';
  if (brandIdOf(aircraft) === toId) return 'It already belongs to that airline.';
  if (!kindAllowsType(to.kind, type)) return `${to.name ?? 'That airline'} is a ${kindLabel(to.kind)} and can't fly it.`;
  if (aircraft.status && aircraft.status !== 'idle') return 'Take it off its routes first.';
  return null;
}

/** Fee and downtime for moving an aircraft to `toId`. */
export function transferTerms(state, aircraft, toId, bookValue) {
  const fromCountry = brandHomeCountry(state, brandIdOf(aircraft));
  const toCountry = brandHomeCountry(state, toId);
  const cross = !!fromCountry && !!toCountry && fromCountry !== toCountry;
  return {
    fee: Math.round(Math.max(150_000, 0.01 * (Number(bookValue) || 0)) * (cross ? 1.5 : 1)),
    downtimeWeeks: cross ? 3 : 1,
    crossBorder: cross,
  };
}

// ─── Brands in demand (package 4c) ──────────────────────────────────────────
// Design §5, §7.3. Each airline has its own awareness; a subsidiary starts at
// a new carrier's and climbs toward the group's. Running several PASSENGER
// brands costs each a little reach (customer confusion), more on a city pair
// two of them both sell. Cargo brands confuse no one. One airline: no effect.

/** Reach lost per extra passenger brand in the group. */
export const CONFUSION_PER_EXTRA_PAX_BRAND = 0.02;
/** Further reach lost on a pair that two of the group's passenger brands sell. */
export const CONFUSION_OVERLAP = 0.04;
/** Awareness points a subsidiary gains a week, up to the group's awareness. */
export const SUB_AWARENESS_GAIN_PER_WEEK = 1.0;

const pairKey = (a, b) => [a, b].sort().join('-');

/** Per-tick lookup for the demand model. */
export function groupBrandContext(state) {
  const brands = groupBrands(state);
  const single = brands.length < 2;
  const ctx = { single, brands: new Map(brands.map(b => [b.id, b])), paxCount: 0, aircraftBrand: new Map(), pairPaxBrands: new Map() };
  if (single) return ctx;
  ctx.paxCount = brands.filter(b => b.kind !== 'cargo').length;
  for (const a of state?.fleet ?? []) ctx.aircraftBrand.set(a.id, brandIdOf(a));
  for (const r of state?.routes ?? []) {
    const id = routeBrandOf(ctx, r);
    const k = pairKey(r.origin, r.destination);
    if (!ctx.pairPaxBrands.has(k)) ctx.pairPaxBrands.set(k, new Set());
    ctx.pairPaxBrands.get(k).add(id);
  }
  return ctx;
}

/** Airline flying a route: its own tag, else its aircraft's. */
export function routeBrandOf(ctx, route) {
  if (route && typeof route.brandId === 'string' && route.brandId) return route.brandId;
  return ctx?.aircraftBrand?.get(route?.aircraftId) ?? START_BRAND_ID;
}

/**
 * Multiplier on the player's brand reach for an offer built from `routes`.
 * The offer's awareness is that of the best-known airline selling it,
 * relative to the starting airline's (already in `mainAwarenessMult`).
 */
export function brandReachFactor(ctx, routes, mainAwarenessMult, awarenessMult) {

  if (!ctx || ctx.single) return 1;
  const list = Array.isArray(routes) && routes.length ? routes : [null];
  let aw = 0;
  let overlap = false;
  for (const r of list) {
    const id = r ? routeBrandOf(ctx, r) : START_BRAND_ID;
    const rec = ctx.brands.get(id);
    const m = id === START_BRAND_ID || !rec
      ? 1
      : awarenessMult(rec.awareness ?? NEW_BRAND_AWARENESS) / Math.max(1e-6, mainAwarenessMult);
    aw = Math.max(aw, m * (ctx.repRatio?.get(id) ?? 1));
    if (r && (ctx.pairPaxBrands.get(pairKey(r.origin, r.destination))?.size ?? 0) >= 2) overlap = true;
  }
  const extra = Math.max(0, ctx.paxCount - 1);
  const confusion = (1 - CONFUSION_PER_EXTRA_PAX_BRAND * extra) * (overlap ? 1 - CONFUSION_OVERLAP : 1);
  return aw * confusion;
}

/** Next awareness for every subsidiary after a week (starting airline untouched). */
export function advanceBrandAwareness(brands, groupAwareness) {
  return brands.map(b => {
    if (b.id === START_BRAND_ID) return b;
    const cur = Number(b.awareness ?? NEW_BRAND_AWARENESS);
    const cap = Math.max(cur, Number(groupAwareness) || 0);
    const next = Math.min(cap, cur + SUB_AWARENESS_GAIN_PER_WEEK);
    return next === cur ? b : { ...b, awareness: Math.round(next * 10) / 10 };
  });
}

// ── Fares per airline (design doc §8, "fighting brands") ────────────────────
// The starting airline prices a pair in state.routePricing, as it always has.
// A subsidiary may set its own fares on a pair in
// state.brandPricing[brandId][pairKey]; until it does, it flies the pair's.
// Where two of the group's airlines sell one pair, each is its own offer in
// the share fight — a cheaper brand wins its own passengers.

/** Airline that flies a route: its own tag, else its aircraft's, else main. */
export function routeBrandIdIn(fleetOrIndex, route) {
  if (route && typeof route.brandId === 'string' && route.brandId) return route.brandId;
  const id = route?.aircraftId;
  const ac = fleetOrIndex instanceof Map ? fleetOrIndex.get(id)
    : Array.isArray(fleetOrIndex) ? fleetOrIndex.find(a => a.id === id) : null;
  return brandIdOf(ac);
}

/** A subsidiary's own fares on a pair, or null when it flies the pair's. */
export function brandOwnPrices(state, key, brandId) {
  if (!brandId || brandId === START_BRAND_ID) return null;
  return state?.brandPricing?.[brandId]?.[key] ?? null;
}

/** The fares an airline of the group charges on a pair. */
export function pairPricesFor(state, key, brandId) {
  return brandOwnPrices(state, key, brandId) ?? state?.routePricing?.[key] ?? null;
}

/**
 * Split one pair's routes by selling airline, the starting airline first,
 * then in the group's order. One airline gives one group, exactly the input.
 */
export function splitByBrand(fleetOrIndex, routes, keyOf = (r) => r) {
  const groups = new Map();
  for (const item of routes ?? []) {
    const id = routeBrandIdIn(fleetOrIndex, keyOf(item));
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(item);
  }
  if (groups.size <= 1) return [...groups.entries()].map(([brandId, items]) => ({ brandId, items }));
  return [...groups.entries()]
    .sort(([a], [b]) => (a === START_BRAND_ID ? -1 : b === START_BRAND_ID ? 1 : 0))
    .map(([brandId, items]) => ({ brandId, items }));
}

// ── Reputation per airline (design doc §8) ──────────────────────────────────
// Each airline is judged on what its own passengers see: its own cabins, its
// own fleet's age and its own network. Staff morale, profits, the loyalty
// programme, travel partners and penalties stay the group's (one workforce,
// one set of books). With one airline nothing here runs.

/** Every airline's reputation breakdown, or null with one airline. */
export function brandReputations(state, calcRep, loyaltyBonus = 0, avgUtilization = null) {
  const brands = groupBrands(state);
  if (brands.length < 2) return null;
  const idx = new Map((state?.fleet ?? []).map(a => [a.id, a]));
  const out = new Map();
  for (const b of brands) {
    const fleet = filterByBrand(state?.fleet ?? [], b.id);
    const routes = (state?.routes ?? []).filter(r => routeBrandIdIn(idx, r) === b.id);
    const hub = b.id === START_BRAND_ID ? state?.hub : (Object.keys(hubsOfBrand(state?.hubs, b.id))[0] ?? state?.hub);
    out.set(b.id, calcRep({ ...state, fleet, routes, hub }, loyaltyBonus, avgUtilization));
  }
  return out;
}

/**
 * Attach each airline's reputation to a brand context, as a multiplier
 * relative to the group's (which the caller's reach already carries).
 */
export function withBrandReputation(ctx, reps, groupOverall, repMult) {
  if (!ctx || ctx.single || !reps) return ctx;
  const g = Math.max(1e-6, repMult(groupOverall));
  ctx.repRatio = new Map([...reps].map(([id, r]) => [id, repMult(r?.overall) / g]));
  ctx.repOverall = new Map([...reps].map(([id, r]) => [id, r?.overall]));
  return ctx;
}

/** Reputation of the airline selling an offer built from `routes`, or null (one airline). */
export function offerBrandRep(ctx, routes) {
  if (!ctx || ctx.single || !ctx.repOverall || !Array.isArray(routes) || !routes.length) return null;
  return ctx.repOverall.get(routeBrandOf(ctx, routes[0])) ?? null;
}

// ── Acquisitions kept as subsidiaries, and mergers (design doc §8) ──────────
// Buying a rival can bring it into the group as an airline of its own — its
// name, its fares and its home base — in place of folding it into the
// starting airline. It needs a free airline slot, exactly as founding does,
// but no founding fee: the purchase price is the cost.
//
// Any subsidiary can later be merged into another airline of the group. Its
// aircraft are repainted (a fee per tail), its hubs and own fares move across,
// and its slot is freed. The starting airline can absorb others, never be
// absorbed.

export const MERGE_FEE_PER_AIRCRAFT = 75_000;

/** Why the rival can't be kept as an airline of its own, or null. */
export function acquisitionSlotDenial(state) {
  const slot = groupBrands(state).length + 1;
  if (slot > MAX_BRANDS) return `A group can run at most ${MAX_BRANDS} airlines.`;
  if (slot > unlockedSlots(state)) {
    return `Your group unlocks airline ${slot} at $${(SLOT_THRESHOLDS[slot] / 1e9).toLocaleString()}B net cash.`;
  }
  return null;
}

/** The airline record a bought rival becomes when kept as a subsidiary. */
export function acquiredBrandRecord(state, target, { airports, absWeek } = {}) {
  const brands = groupBrands(state);
  const ids = new Set(brands.map(b => b.id));
  let i = brands.length, id;
  do { id = `sub${i++}`; } while (ids.has(id));
  const taken = new Set([state?.airlineName, ...brands.map(b => b.name)].filter(Boolean).map(s => s.toLowerCase()));
  let name = String(target?.name ?? 'Acquired Airline').slice(0, 40);
  if (taken.has(name.toLowerCase())) name = `${name.slice(0, 34)} (new)`;
  const paxRoutes = Object.keys(target?.routes ?? {}).length;
  const cargoRoutes = Object.keys(target?.cargoRoutes ?? {}).length;
  const kind = paxRoutes === 0 && cargoRoutes > 0 ? 'cargo' : 'pax';
  const home = Array.isArray(airports) ? airports.find(a => a.code === target?.homeHub) : null;
  // Travellers already know the brand: an established rival starts well known
  // (its quality score stands in for awareness), never below a new airline's.
  const known = Number(target?.baseQualityScore);
  return {
    id, name, code: target?.code ?? null, kind,
    positioning: kind === 'cargo' ? 'cargo' : (target?.tier === 'budget' ? 'low-cost' : 'full-service'),
    homeCountry: home?.country ?? brandHomeCountry(state, START_BRAND_ID),
    origin: 'acquired', createdWeek: absWeek ?? null,
    awareness: Math.max(NEW_BRAND_AWARENESS, Math.min(100, Number.isFinite(known) ? known : NEW_BRAND_AWARENESS)),
    liveryColour: null,
  };
}

/** Why `fromId` can't be merged into `intoId`, or null. `typeOf(ac)` gives an aircraft's type. */
export function mergeDenial(state, fromId, intoId, typeOf = () => null) {
  if (!fromId || !intoId || fromId === intoId) return 'Choose two different airlines.';
  if (fromId === START_BRAND_ID) return 'Your starting airline can absorb others, but not be absorbed.';
  const brands = groupBrands(state);
  if (!brands.some(b => b.id === fromId) || !brands.some(b => b.id === intoId)) return 'That airline is not in your group.';
  const kind = brandKind(state, intoId);
  const misfit = filterByBrand(state?.fleet ?? [], fromId).find(a => !kindAllowsType(kind, typeOf(a)));
  if (misfit) return kind === 'cargo'
    ? 'A cargo airline cannot take passenger aircraft: move or sell them first.'
    : 'A passenger airline cannot take freighters: move or sell them first.';
  return null;
}

/** What a merger costs. */
export function mergeTerms(state, fromId) {
  const tails = filterByBrand(state?.fleet ?? [], fromId).filter(a => a.status !== 'retired').length;
  return { tails, fee: tails * MERGE_FEE_PER_AIRCRAFT };
}
