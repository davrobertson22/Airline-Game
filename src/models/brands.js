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
export function kindDenial(state, type) {
  const kind = startingKind(state);
  if (kindAllowsType(kind, type)) return null;
  const name = state?.airlineName || 'Your airline';
  return {
    code: 'airline_kind', typeId: type.id, kind,
    message: kind === 'pax'
      ? `${name} is a passenger airline, so it can't fly freighters. Freighters need a cargo airline.`
      : `${name} is a cargo airline, so it flies freighters only.`,
  };
}
