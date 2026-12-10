// ─────────────────────────────────────────────────────────────────────────────
// BRAND FINANCE — the weekly report per airline, plus Holding
// (subsidiaries design, package 2; Project doc claude/subsidiaries-design.md §10)
//
// The group's weekly report (one entry of state.financialHistory) is split
// into one report per airline plus a Holding report. Rule one: the parts
// always add up to the group, line by line, every week. The group report is
// never recomputed from the parts or vice versa, so the two cannot disagree.
//
// How a line is attributed:
//   1. Lines the engine already computes per route, per aircraft, per cargo
//      lane or per charter go to the airline that owns that thing
//      (ROUTE_LINES, CARGO_LINES, CHARTER_LINES, FLEET_LINES).
//   2. Whatever is left of a line after (1) — shared hubs, gates, HQ,
//      insurance, labour, loyalty, belly cargo… — is spread by each
//      airline's share of departures (the usage key). Package 4 refines
//      the shared lines with their own keys (§10.2).
//   3. HOLDING_LINES belong to the holding company alone.
//   totalCost is split by each airline's share of the cost lines it was
//   given, and profit = revenue − totalCost within every part, so each
//   part's statement is internally consistent as well as summing.
//
// Storage. With one airline the split is trivial (the starting airline is
// the group minus Holding), so nothing extra is stored and saves do not
// grow. Per-airline history is only stored once a group has 2+ airlines.
// ─────────────────────────────────────────────────────────────────────────────

import { START_BRAND_ID, brandIdOf, groupBrands } from './brands.js';

/** history key ← routeResults field (passenger routes). */
export const ROUTE_LINES = {
  revenue: 'revenue', passengers: 'passengers',
  fuel: 'fuelCost', crew: 'crewCost', quality: 'qualityCost',
  catering: 'cateringCost', cateringRevenue: 'cateringRevenue',
  ancillaryRevenue: 'ancillaryRevenue', ancillaryCost: 'ancillaryCost',
  groundHandling: 'groundHandlingCost', layover: 'layoverCost',
  compensation: 'compensationCost', landingFees: 'landingFee',
};
/** history key ← cargoRouteResults field. */
export const CARGO_LINES  = { cargoRevenue: 'revenue', cargoProfit: 'profit' };
/** history key ← charterResults field. */
export const CHARTER_LINES = { charterRevenue: 'revenue', charterProfit: 'profit' };
/** history key ← fleetCosts field. */
export const FLEET_LINES  = { leases: 'lease', maintenance: 'maintenance' };
/** Lines that belong to the holding company. */
export const HOLDING_LINES = ['corporateTax', 'groupCoordination'];
/** Cost lines used to weight each part's share of totalCost. */
export const COST_LINES = [
  'leases', 'maintenance', 'fuel', 'crew', 'quality', 'landingFees', 'catering',
  'ancillaryCost', 'groundHandling', 'distribution', 'layover', 'compensation',
  'gates', 'labor', 'familyCosts', 'hqCost', 'insurance', 'marketing',
  'hubInvestment', 'loyalty', 'partnerFees', 'bellyCost', 'loanInterest',
  'depreciation', 'leaseRedelivery', 'seasonalReactivation', 'strikeLoss',
  'subsidiaryAdmin',
];
/** Copied unchanged onto every part (labels, not money). */
const META_LINES = ['label', 'week', 'year', 'fuelIndex'];
/** Group-only: not meaningful per airline. */
const GROUP_ONLY = new Set(['cash', 'events']);
/** Derived per part, never spread. */
const DERIVED = new Set(['totalCost', 'profit', 'routeRevenues']);

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * Departures share per airline: weekly frequency of its passenger and cargo
 * routes. With no flying at all, the starting airline takes everything.
 */
export function departureShares(state, brandIds) {
  const dep = Object.fromEntries(brandIds.map(id => [id, 0]));
  for (const r of [...(state?.routes ?? []), ...(state?.cargoRoutes ?? [])]) {
    const b = ownerOf(state, r);
    if (b in dep) dep[b] += Math.max(0, num(r.weeklyFrequency));
  }
  const total = Object.values(dep).reduce((a, b) => a + b, 0);
  if (total <= 0) return Object.fromEntries(brandIds.map(id => [id, id === START_BRAND_ID ? 1 : 0]));
  return Object.fromEntries(brandIds.map(id => [id, dep[id] / total]));
}

/** Airline that owns a route/contract: its own tag, else its aircraft's. */
function ownerOf(state, thing) {
  if (thing && typeof thing.brandId === 'string' && thing.brandId) return thing.brandId;
  const ac = thing?.aircraftId != null ? (state?.fleet ?? []).find(a => a.id === thing.aircraftId) : null;
  return brandIdOf(ac);
}

/**
 * Split one week. `entry` is a financialHistory entry, `report` the tick's
 * full report for that week (state.lastReport for the latest week), `state`
 * the game state the week was played with.
 * Returns { brands: { [id]: part }, holding: part }.
 */
export function splitWeekByBrand(entry, report, state) {
  const ids = groupBrands(state).map(b => b.id);
  const parts = Object.fromEntries(ids.map(id => [id, {}]));
  const holding = {};
  const routeOwner = new Map();
  for (const r of state?.routes ?? []) routeOwner.set(r.id, ownerOf(state, r));
  for (const r of state?.cargoRoutes ?? []) routeOwner.set(r.id, ownerOf(state, r));
  const charterOwner = new Map();
  for (const c of (Array.isArray(state?.charters) ? state.charters : [])) charterOwner.set(c.id, ownerOf(state, c));
  const acOwner = new Map((state?.fleet ?? []).map(a => [a.id, brandIdOf(a)]));

  // 1. Directly attributable lines.
  const direct = Object.fromEntries(ids.map(id => [id, {}]));
  const add = (id, key, v) => {
    if (!(id in direct)) id = START_BRAND_ID;
    direct[id][key] = (direct[id][key] ?? 0) + num(v);
  };
  for (const rr of report?.routeResults ?? []) {
    const id = routeOwner.get(rr.routeId) ?? START_BRAND_ID;
    for (const [k, f] of Object.entries(ROUTE_LINES)) add(id, k, rr[f]);
  }
  for (const cr of report?.cargoRouteResults ?? []) {
    const id = routeOwner.get(cr.routeId) ?? START_BRAND_ID;
    for (const [k, f] of Object.entries(CARGO_LINES)) add(id, k, cr[f]);
  }
  for (const ch of report?.charterResults ?? []) {
    const id = charterOwner.get(ch.charterId) ?? START_BRAND_ID;
    for (const [k, f] of Object.entries(CHARTER_LINES)) add(id, k, ch[f]);
  }
  for (const [id, v] of Object.entries(report?.subsidiaryAdminByBrand ?? {})) add(id, 'subsidiaryAdmin', v);
  for (const fc of report?.fleetCosts ?? []) {
    const id = acOwner.get(fc.aircraftId) ?? START_BRAND_ID;
    for (const [k, f] of Object.entries(FLEET_LINES)) add(id, k, fc[f]);
  }

  const share = departureShares(state, ids);
  const others = ids.filter(id => id !== START_BRAND_ID);

  // 2 & 3. Every numeric line: holding, or direct + residual by share.
  for (const [key, raw] of Object.entries(entry ?? {})) {
    if (META_LINES.includes(key)) {
      for (const id of ids) parts[id][key] = raw;
      holding[key] = raw;
      continue;
    }
    if (GROUP_ONLY.has(key) || DERIVED.has(key) || typeof raw !== 'number') continue;
    if (HOLDING_LINES.includes(key)) {
      holding[key] = raw;
      for (const id of ids) parts[id][key] = 0;
      continue;
    }
    holding[key] = 0;
    const attributed = ids.reduce((s, id) => s + num(direct[id][key]), 0);
    const residual = raw - attributed;
    for (const id of others) parts[id][key] = num(direct[id][key]) + residual * share[id];
    // The starting airline takes exactly what is left, so the parts sum to the group.
    parts[START_BRAND_ID][key] = raw - others.reduce((s, id) => s + parts[id][key], 0);
  }

  // Derived: totalCost by share of cost lines given; profit = revenue − totalCost.
  const holdingCost = HOLDING_LINES.reduce((s, k) => s + num(entry?.[k]), 0);
  holding.totalCost = holdingCost;
  holding.revenue = holding.revenue ?? 0;
  holding.profit = num(holding.revenue) - holdingCost;
  const opCost = num(entry?.totalCost) - holdingCost;
  const weight = Object.fromEntries(ids.map(id => [id, COST_LINES.reduce((s, k) => s + Math.max(0, num(parts[id][k])), 0)]));
  const wTotal = Object.values(weight).reduce((a, b) => a + b, 0);
  for (const id of others) parts[id].totalCost = wTotal > 0 ? opCost * weight[id] / wTotal : opCost * share[id];
  parts[START_BRAND_ID].totalCost = opCost - others.reduce((s, id) => s + parts[id].totalCost, 0);
  for (const id of others) parts[id].profit = num(parts[id].revenue) - parts[id].totalCost;
  // Starting airline: group profit minus everyone else, so profit sums exactly
  // even where the engine's profit is not precisely revenue − totalCost.
  parts[START_BRAND_ID].profit = num(entry?.profit) - holding.profit - others.reduce((s, id) => s + parts[id].profit, 0);

  // Per-route revenue map, by owner.
  if (entry?.routeRevenues) {
    for (const id of ids) parts[id].routeRevenues = {};
    for (const [rid, v] of Object.entries(entry.routeRevenues)) {
      const id = routeOwner.get(rid) ?? START_BRAND_ID;
      (parts[id] ?? parts[START_BRAND_ID]).routeRevenues[rid] = v;
    }
  }
  return { brands: parts, holding };
}

/**
 * Financial history for one scope: 'group', 'holding' or an airline id.
 * One airline: derived on the fly from the group history (nothing stored).
 * Two or more: read from state.brandHistory, written by the weekly tick.
 */
export function scopedFinancialHistory(state, scope = 'group') {
  const group = state?.financialHistory ?? [];
  if (scope === 'group') return group;
  const ids = groupBrands(state).map(b => b.id);
  if (ids.length > 1 && state?.brandHistory) {
    return scope === 'holding' ? (state.brandHistory.holding ?? []) : (state.brandHistory.brands?.[scope] ?? []);
  }
  if (scope !== 'holding' && scope !== START_BRAND_ID) return [];
  return group.map(e => {
    const { brands, holding } = splitWeekByBrand(e, null, state);
    return scope === 'holding' ? holding : brands[START_BRAND_ID];
  });
}

/**
 * The weekly tick's hook: next state.brandHistory, or null when the group
 * has one airline (nothing stored). Keeps the same 52-week window as
 * financialHistory.
 */
export function appendBrandHistory(state, entry, report) {
  const ids = groupBrands(state).map(b => b.id);
  if (ids.length < 2) return null;
  const { brands, holding } = splitWeekByBrand(entry, report, state);
  const prev = state?.brandHistory ?? {};
  const next = { brands: {}, holding: [...(prev.holding ?? []), holding].slice(-52) };
  for (const id of ids) next.brands[id] = [...(prev.brands?.[id] ?? []), brands[id]].slice(-52);
  return next;
}
