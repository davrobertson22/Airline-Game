// ─────────────────────────────────────────────────────────────────────────────
// PAIR MARKET SHARE + ROUTE PROJECTION — one place that answers
//   "what slice of this city pair am I actually carrying?"  and
//   "what will this route ACTUALLY carry once I open it?"
//
// WHY THIS EXISTS
// ---------------
// The route-launch forms asked the second question with a bare
// `simulateRoute(spec, aircraft, gameDate)` and a null demandOverride. That call
// means "what would this aircraft carry if it were the ONLY thing in this
// market?" — so on a pair the player already flies it handed the new tail the
// entire O&D pool a second time, while weeklyTick pools every tail on a pair
// into ONE offer and splits the result by seat share (see the pre-pass in
// utils/simulation.js). Measured on a fixture:
//
//   DCA–GSP  A320neo 10/wk  1→2 tails   tick +$251,183   forecast +$248,645
//   DCA–GSP  A320neo 10/wk  2→3 tails   tick  +$88,580   forecast +$248,645
//   DCA–GSP  A320neo 14/wk  2→3 tails   tick  −$87,985   forecast +$348,180
//   IAD–HVN  A320neo 12/wk  2→3 tails   tick   −$6,389   forecast +$273,712
//
// The forecast pinned at the engine's 87.3% load ceiling in every saturated case
// and never signalled saturation — and it is accurate on an unserved pair, which
// is exactly what makes it trustworthy right up until it isn't. The player pays
// a non-refundable launch fee on each one.
//
// A second, compounding defect on the same call sites: `simulateRoute` reads
// `route.brandReach ?? 1`, i.e. an offer that omits it is scored as an
// ESTABLISHED carrier. No preview attached it, so a week-one airline (real
// brand reach ≈ 0.45) previewed the market share of a household name. The
// market-SHARE panels next to the forecast already applied `stateBrandReach`,
// so the two halves of one screen disagreed with each other.
//
// Ported from Headwinds' packages/engine/src/models/pairShare.js. Differences
// from that file are marked TW: — Tailwinds is ahead of Headwinds in several
// places (rival dedupe, ticket premium, the ancillaries/competitors arguments)
// and those must not be regressed by a blind transplant.
//
// A preview that disagrees with weeklyTick is a bug in one of them. Fix the
// disagreement, don't paper over it.
// ─────────────────────────────────────────────────────────────────────────────

import { routeBrandIdIn, pairPricesFor, splitByBrand, START_BRAND_ID as BRAND_MAIN } from './brands.js';
import {
  buildRouteMarket,
  computeMarketShare,
  computeConnectivityBonus,
  routeMaturityFactor,
  computeConnectingDemand,
  HUB_TIERS,
} from './demand.js';
import { rivalIndexFor, isLegacy, runNetworkTick, seatItineraries, connectionLegState } from './network.js';
import { airlineWeeks, hubTimetable, scheduleInputsOf } from './schedule.js';
import { peakHoursOf, timetableFieldsFor, peakLandingFee } from './peakHours.js';
import { blendJetAgeAppeal, jetAgeFields } from './jetAge.js';
import { getAlliance, allianceMembers } from '../data/alliances.js';
import { memberPairKeysOf, routeDistance, referencePrice } from '../utils/market.js';
import { setSeasonalFares } from './seasonalFares.js';
import { campaignDemandBoostPct, awarenessDemandMultiplier } from '../data/overhead.js';
import { getAircraftType } from '../data/aircraft.js';
import { fuelSimMultiplierOf } from '../utils/fuelOps.js';
import { fuelStationsOn } from '../data/fuelStations.js';
import { inheritedWeeksOpen } from './pairMaturity.js';
import {
  configBodies,
  defaultConfig,
  routeQualityBreakdown,
  isMultiStop,
  isRouteActive,
  hubSpokeCounts,
  routePairKey,
  stateSensReduction,
  stateTravelPartnerFields,
  stateLoyaltyFields,
  stateBrandReach,
  stateLoungeFields,
  stateGroundHandlingFields,
  stateCateringFields,
  simulateRoute,
  fleetAvgUtilization,
  routeLandingFee,
  rivalOffersFor,
  rivalSpecsFor,
  buildEventDemandModel,
  currentGameDate,
  CLASS_FARE_MULTIPLIERS,
  routeDistanceKm,
  bellyMarketForState,
  bookBellyOnResult,
  seasonalClassPrices, seasonalFareMultiplier,
  tailIndexOf,
} from '../utils/simulation.js';

// TW: Headwinds declares its own `pairKeyOf`. Tailwinds already exports the
// identical helper as `routePairKey` and the tick keys `demandAllocations`,
// `partnerContestedKeys` and `routePricing` with it — a second private copy is
// exactly how two files start disagreeing about what a pair is.
export { routePairKey as pairKeyOf };

/**
 * The demand multiplier weeklyTick applies to one O&D, resolved from state alone.
 *
 * weeklyTick builds `buildEventDemandModel(state.activeEvents).multFor(a, b)`
 * once and hands it to BOTH buildRouteMarket and simulateRoute. Previews used to
 * rely on the CALLER having it in hand: pairMarketShare defaulted
 * `opts.eventDemandMult` to 1 and projectRouteAddition defaulted its own
 * parameter to 1.0, so a pandemic reached a launch forecast only if the screen
 * asking for the forecast happened to pass it. Both current call sites do — and
 * anything else previewed a world with no event in it.
 *
 * `eventOnly` is the caller's figure when it has one; otherwise it is resolved
 * here, so no call site needs editing and none can silently omit it.
 *
 * TW: Tailwinds has no per-world demand multiplier (Headwinds' twin of this
 * helper composes state.worldDemandMult on top). There is nothing to add here.
 */
export function stateDemandMult(state, origin, destination, eventOnly) {
  return eventOnly ?? buildEventDemandModel(state.activeEvents).multFor(origin, destination);
}

/**
 * Combine every player aircraft on one city pair into the single AirlineOffer
 * the demand model expects. Mirrors weeklyTick's multi-aircraft pre-pass: one
 * carrier competes for the pair, not one offer per tail.
 *
 * @param {object}   state       full game state
 * @param {object[]} pairRoutes  the player's routes on this pair (>= 1)
 * @returns {object|null}
 */
export function buildPlayerPairOffer(state, pairRoutes, month = null) {
  if (!pairRoutes || pairRoutes.length === 0) return null;
  const r0 = pairRoutes[0];
  const tails = tailIndexOf(state.fleet);   // find per route was routes × fleet over a network

  let totalFreq = 0, totalEcoSeats = 0, totalBizSeats = 0, totalSeatsAll = 0;
  let premiumSeats = 0;                 // TW: Σ bodies × that type's ticketPremium
  let hasBusinessCabin = false;
  let qualitySum = 0, qualityN = 0, qualityLeisureSum = 0, qualityBusinessSum = 0;
  const jetItems = [];
  for (const route of pairRoutes) {
    const aircraft = tails.get(route.aircraftId);
    if (!aircraft) continue;
    const type = getAircraftType(aircraft.typeId);
    if (!type) continue;
    const cfg  = aircraft.config ?? defaultConfig(type.seats);
    const freq = route.weeklyFrequency ?? 7;
    const eco  = (cfg.economy ?? type.seats) * freq;
    const biz  = (cfg.businessClass ?? 0) * freq;
    const bodies = configBodies(cfg) * freq;
    totalFreq     += freq;
    totalEcoSeats += eco;
    totalBizSeats += biz;
    totalSeatsAll += bodies;
    premiumSeats  += bodies * (type.ticketPremium ?? 1);
    jetItems.push({ type, freq });
    if (biz > 0) hasBusinessCabin = true;
    // Engine-accurate per-route quality (morale, utilization, cabin product,
    // catering, ancillaries, hub bonus) — the same figure the tick scores the
    // offer with, through the same helper.
    const qb = routeQualityBreakdown(route, aircraft, state);
    const q  = qb?.total;
    if (q != null) {
      qualitySum += q; qualityN += 1;
      qualityLeisureSum  += qb.totalLeisure  ?? q;
      qualityBusinessSum += qb.totalBusiness ?? q;
    }
  }
  if (totalFreq <= 0 || qualityN === 0) return null;

  const key = routePairKey(r0.origin, r0.destination);
  // Seasonal fares (models/seasonalFares.js): the month's fare, as the tick's
  // pooled offer charges it (its routes are priced for the month on hydration).
  // The selling airline's fares (a subsidiary may price the pair itself).
  const cp  = seasonalClassPrices(pairPricesFor(state, key, routeBrandIdIn(tails, r0)) ?? r0.classPrices ?? {},
    month != null ? seasonalFareMultiplier(r0.origin, r0.destination, month) : 1,
    referencePrice(r0.origin, r0.destination));
  // TW: the seat-weighted TICKET PREMIUM the tick's pooled offer applies before
  // the demand model, so higher fares feed through elasticity. Headwinds' pooled
  // offer has no premium term; omitting it here would let a supersonic lane's
  // fares silently revert to subsonic in the preview only.
  const ticketPremium = totalSeatsAll > 0 ? premiumSeats / totalSeatsAll : 1;
  const ecoPrice = Math.max(1, (cp.economy ?? r0.ticketPrice ?? 1) * ticketPremium);
  // A business FARE with no business SEATS is not a cabin — leaving it non-null
  // would let the model sell premium demand this pair cannot carry. And no
  // implicit 3.5x fare when the pair carries no business price: that is the tick's
  // rule for the pooled offer, and inventing one here is how two code paths start
  // answering the same question differently.
  const bizPrice = hasBusinessCabin
    ? (cp.businessClass != null
        ? Math.max(1, cp.businessClass * ticketPremium)
        : Math.max(1, ecoPrice * CLASS_FARE_MULTIPLIERS.businessClass))
    : null;

  // Hub quality bonus from the better endpoint. Tier 0 (Focus City) is a valid
  // designation, so test against null rather than truthiness.
  const hubQ = hubQualityFor(state, r0.origin, r0.destination);

  return {
    airlineId:        'player',
    origin:           r0.origin,
    destination:      r0.destination,
    economyPrice:     ecoPrice,
    businessPrice:    bizPrice,
    weeklyFrequency:  totalFreq,
    seatsPerFlight:   Math.round((totalEcoSeats + totalBizSeats) / totalFreq),
    economySeats:     totalEcoSeats,
    businessSeats:    totalBizSeats,
    totalSeats:       totalSeatsAll,
    qualityScore:     Math.round(qualitySum / qualityN),
    // The segments' view of the cabin products aboard — the same two figures
    // simulateRoute puts on the tick's offer.
    qualityScoreLeisure:  Math.round(qualityLeisureSum  / qualityN),
    qualityScoreBusiness: Math.round(qualityBusinessSum / qualityN),
    // TW: the tick's pooled offer resolves connectivity through
    // computeConnectivityBonus(route.hub, …, spokeCounts[route.hub]) — the
    // ROUTE's hub, scaled by the spokes the player actually connects there.
    // Headwinds uses pairConnectivityBonus over every designated hub; on
    // Tailwinds that would score a pair the tick scores at 0.
    connectivityBonus: computeConnectivityBonus(
      r0.hub, r0.origin, r0.destination,
      hubSpokeCounts(state.routes ?? [])[r0.hub] ?? 0),
    priceSensitivityReduction: stateSensReduction(state, hubQ, null, pairRoutes),
    marketingBoost:   playerCampaignBoost(state, r0.origin, r0.destination),
    // Brand reach, resolved through the same helper the tick uses. Without it a
    // week-one carrier previews the market share of an established one — the
    // exact preview/tick divergence this module exists to prevent.
    brandReach:       stateBrandReach(state, hubQ, false, [r0.origin, r0.destination], null, pairRoutes),
    // Lounges at this pair's endpoints. Same reason as brandReach: leaving it
    // off would preview the business share of a carrier with a lounge network
    // for one that has none (or vice versa).
    loungeAppeal:     stateLoungeFields(state, r0.origin, r0.destination).loungeAppeal,
    // Travel partners (cruise / tours lift leisure, hotels / ride share lift
    // business). Same reason again: an offer without them previews a partnered
    // airline as if it had none.
    ...stateTravelPartnerFields(state, r0.origin, r0.destination), ...stateLoyaltyFields(state, r0.origin, r0.destination),
    // Peak hours (peak-hour games): when this pair's flights leave and land,
    // from the same timetable the tick reads.
    ...timetableFieldsFor(peakHoursOf(state, state.gameDate?.month ?? 6), r0.origin, r0.destination),
    // The jet age (new era games): blended over the pair's schedule by
    // frequency, as the tick's multi-aircraft pre-pass does.
    ...jetAgeFields(blendJetAgeAppeal(jetItems, routeDistanceKm(r0.origin, r0.destination))),
  };
}

/** Targeted-campaign lift on a pair — strongest campaign at either endpoint. */
export function playerCampaignBoost(state, origin, destination) {
  const cs = state.campaignStrength ?? {};
  return campaignDemandBoostPct(Math.max(cs[origin] ?? 0, cs[destination] ?? 0));
}

/**
 * Every rival offer on a pair, resolved through the SAME helper the weekly tick
 * uses so a preview cannot silently disagree with it.
 *
 * TW: Headwinds walks state.humanRivals → state.encroachments → state.competitors
 * by hand and re-implements the dedupe inline. Tailwinds is single-player (there
 * is no humanRivals channel) and already owns that dedupe in
 * `rivalOffersFor(competitors, specs, market)`, which drops the synthetic
 * encroachment entrant when the same carrier already has a real network on the
 * pair. Routing through it rather than re-concatenating by hand is what stops
 * this file drifting away from the tick.
 */
export function buildRivalPairOffers(state, market) {
  return rivalOffersFor(
    state.competitors ?? [],
    rivalSpecsFor(state, market.origin, market.destination),
    market,
    rivalIndexFor(state),   // rival one-stops over their hubs — same index as the tick
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// METRO LANE — the preview's half of weeklyTick's one-fight-per-metro-pair rule
// ─────────────────────────────────────────────────────────────────────────────

/** The player's nonstop routes on one airport pair. */
function routesOnPair(state, key) {
  // TW: `pairKeyOf` here is a re-EXPORT of routePairKey, not a local binding —
  // referencing it inside this module is a ReferenceError at call time.
  return (state.routes ?? []).filter(
    (r) => routePairKey(r.origin, r.destination) === key && !isMultiStop(r));
}

/** Does anyone other than the player fly this exact airport pair? */
function pairHasRival(state, key) {
  if ((state.humanRivals?.[key] ?? []).length > 0) return true;
  if (state.encroachments?.[key]) return true;
  return (state.competitors ?? []).some((c) => c?.routes?.[key]);
}

/**
 * A caller-built `{ week, month }` gameDate is completed with the world's
 * absWeek. Three screens built that literal for themselves and every one of
 * them quoted year-one demand while the tick compounded growth — 1% in week 20,
 * 6.7% in year four. Only the absent field is filled; a caller's own absWeek wins.
 */
function withAbsWeek(state, gameDate) {
  if (!gameDate || gameDate.absWeek != null) return gameDate;
  // Fixtures that carry no calendar at all keep the bare date (no growth), as before.
  if (typeof state?.week !== 'number') return gameDate;
  const cur = currentGameDate(state);
  return cur.absWeek != null ? { ...gameDate, absWeek: cur.absWeek } : gameDate;
}

/**
 * Demand-model market share for one city pair.
 *
 * @param {object} state
 * @param {string} origin
 * @param {string} destination
 * @param {object} [opts]
 * @param {object}   [opts.gameDate]        defaults to state.gameDate
 * @param {object[]} [opts.pairRoutes]      override the routes on this pair — used by
 *                                          projectRouteAddition() to price a pair that
 *                                          includes a route not opened yet
 * @param {number}   [opts.weeksOpen]       override lane maturity (0 = launch week)
 * @param {number}   [opts.eventDemandMult] world-event demand multiplier for this O&D,
 *                                          the same figure weeklyTick hands
 *                                          buildRouteMarket (TW has no worldDemandMult)
 * @returns {{ market, offers, results, playerResult, playerShare, totalPax, contested }}
 */
export function pairMarketShare(state, origin, destination, opts = {}) {
  setSeasonalFares(state);   // this state's seasonal fares (models/seasonalFares.js), as the tick reads them
  const gameDate = withAbsWeek(state, opts.gameDate ?? state.gameDate) ?? { month: 6 };
  const key = routePairKey(origin, destination);

  // Tag (multi-stop) routes self-contain their O&D split and must not join a
  // pair offer — the tick skips them in the pre-pass for the same reason. The
  // test for that is isMultiStop() and NOT `!r.stops?.length`: hydration gives
  // every single-leg route `stops: [origin, destination]`, so the latter matches
  // only UN-hydrated routes and returns an empty pair on any real save.
  const pairRoutes = opts.pairRoutes ?? (state.routes ?? []).filter(
    (r) => routePairKey(r.origin, r.destination) === key && !isMultiStop(r)
  );
  // Route maturity is per-route; a pair flown by several tails ramps with the
  // OLDEST of them (the market has known the service that long) — the tick's
  // laneWeeksOpen rule.
  const weeksOpen = opts.weeksOpen ?? pairRoutes.reduce(
    (m, r) => Math.max(m, r.weeksOpen ?? 0), 0);
  const maturity = pairRoutes.some((r) => r.weeksOpen != null)
    ? routeMaturityFactor(weeksOpen) : 1;
  // The pool the tick will fight over: seasonality × maturity × world events.
  // Defaulting the event multiplier to 1 here left the shock out of the POOL
  // whenever the caller did not supply it, while simulateRoute still applied it
  // to the route — two halves of one multiplier, applied in different places.
  const market = buildRouteMarket(origin, destination, gameDate, maturity,
    opts.eventDemandMult ?? stateDemandMult(state, origin, destination));

  // Each airline of the group on the pair is its own offer, as in the tick.
  // The queried airline's goes first (opts.brandId, else the starting
  // airline's); the group's other airlines join as siblings.
  const brandGroups = splitByBrand(state.fleet ?? [], pairRoutes);
  const qBrand = opts.brandId && brandGroups.some(g => g.brandId === opts.brandId)
    ? opts.brandId : brandGroups[0]?.brandId;
  const ownRoutes = brandGroups.length > 1
    ? (brandGroups.find(g => g.brandId === qBrand)?.items ?? [])
    : pairRoutes;
  const sisterOffers = brandGroups.length > 1
    ? brandGroups.filter(g => g.brandId !== qBrand)
        .map(g => buildPlayerPairOffer(state, g.items, gameDate.month)).filter(Boolean)
    : [];
  const playerOffer = buildPlayerPairOffer(state, ownRoutes, gameDate.month);
  const rivalOffers = buildRivalPairOffers(state, market);

  // ── Metro lane: ONE share fight per metro pair, exactly as weeklyTick runs it
  //
  // data/metros.js prices every member pair of a metro pair at the same metro
  // total — New York↔London is one market however you fly it — and the tick's
  // pre-pass fights over it once: one player offer PER MEMBER PAIR SERVED (your
  // JFK and your EWR services are genuinely different products chasing the same
  // travellers), with rivals scanned across EVERY member pair.
  //
  // This preview scanned the queried airport pair and nothing else. On a lane
  // where the competition sits at the sibling field it therefore reported an
  // empty market. Measured on a fixture with a rival flying JFK–LHR and the
  // player pricing up EWR–LHR:
  //
  //     preview  6,160 pax  100.0% load  +$3,131,886/wk   "no competitors"
  //     tick     4,633 pax   75.2% load  +$1,642,215/wk
  //
  // — a 33% passenger and $1.49M/wk overstatement, on a screen that also told
  // the player the lane was uncontested. Reported in Discord by Lancelotbronner:
  // "multiple airports in the same city still show a large demand but none of
  // the routes are profitable, are they linked?". They are, and now the preview
  // says so.
  //
  // The engagement guard mirrors the tick's exactly: a lane carrying fewer than
  // two player presences and no rival at an UNSERVED sibling field keeps the
  // historical exact-pair path, so nothing off a real metro lane moves.
  const laneKeys = memberPairKeysOf(origin, destination).filter((k) => k !== key);
  const siblingPlayerOffers = [];
  const siblingRivalOffers  = [];
  const siblingPairs = [];
  let   siblingRouteCount = 0;
  let   unservedSiblingRival = false;
  for (const k of laneKeys) {
    const rs    = routesOnPair(state, k);
    const rival = pairHasRival(state, k);
    if (rs.length === 0 && !rival) continue;
    if (rs.length === 0) unservedSiblingRival = true;
    if (rs.length > 0) {
      const o = buildPlayerPairOffer(state, rs, gameDate.month);
      if (o) {
        siblingPlayerOffers.push(o);
        siblingPairs.push(k);
        siblingRouteCount += rs.length;
      }
    }
    if (rival) {
      // Every member pair prices at the metro total by construction, and the
      // tick gives the whole lane ONE maturity — the queried pair's. Rebuilding
      // the sibling's market rather than reusing this one keeps its own event
      // multiplier, which is what the tick's per-key buildRouteMarket does.
      const [ka, kb] = k.split('-');
      siblingRivalOffers.push(...buildRivalPairOffers(state,
        buildRouteMarket(ka, kb, gameDate, market.maturityFactor ?? 1,
          stateDemandMult(state, ka, kb))));
    }
  }
  const lanePooled =
    (pairRoutes.length + siblingRouteCount) >= 2 || unservedSiblingRival;

  // The queried pair's offer goes FIRST and stays first: on a pooled lane your
  // own sibling services are `airlineId: 'player'` too (the tick names them the
  // same way), so POSITION, not id, is what identifies this pair's result.
  const laneSiblings = lanePooled ? [...sisterOffers, ...siblingPlayerOffers] : sisterOffers;
  const laneRivals   = lanePooled
    ? [...rivalOffers, ...siblingRivalOffers]
    : rivalOffers;
  const offers = [...(playerOffer ? [playerOffer] : []), ...laneSiblings, ...laneRivals];
  if (offers.length === 0) {
    return { market, offers, results: [], playerResult: null,
             playerShare: null, playerLaneShare: null, totalPax: 0, contested: false,
             lanePooled: false, laneRivalCount: 0, siblingPairs: [] };
  }

  // Same rules as the tick: an OFF world previews with the old allocation.
  const results = computeMarketShare(market, offers, { legacy: isLegacy(rivalIndexFor(state)) });
  const playerResult = playerOffer ? (results[0] ?? null) : null;
  const totalPax = results.reduce((s, r) => s + (r.totalPax ?? 0), 0);
  // Everything YOUR airline carries in the lane — this pair plus your sibling
  // fields. Indexed off the same offer order the array was built in.
  const siblingBase = playerOffer ? 1 : 0;
  const playerLanePax = (playerResult?.totalPax ?? 0)
    + laneSiblings.reduce((s, _o, i) => s + (results[siblingBase + i]?.totalPax ?? 0), 0);

  return {
    market,
    offers,
    results,
    playerResult,
    // Share of passengers ACTUALLY CARRIED, capacity caps included — if you only
    // have seats for half the people who'd pick you, you don't hold their share.
    playerShare: playerResult && totalPax > 0
      ? playerResult.totalPax / totalPax
      : playerResult ? 1 : null,
    // Your WHOLE airline's slice of the metro lane, sibling airports included.
    playerLaneShare: totalPax > 0 ? playerLanePax / totalPax : null,
    totalPax,
    contested: laneRivals.length > 0,
    // True when the tick's metro pre-pass would engage on this lane. A caller
    // building a route forecast must then take a pooled SLICE rather than let
    // simulateRoute run its own whole-pool fight — that second fight is what
    // handed a sibling-airport launch the entire metro market a second time.
    lanePooled,
    laneRivalCount: laneRivals.length,
    // Member pairs of this lane you already serve, e.g. ['JFK-LHR'] when pricing
    // up EWR–LHR. The planner names them so "why is my demand lower than the
    // market figure?" has a visible answer.
    siblingPairs,
    // The queried airline's own routes on the pair (all of them with one airline).
    ownRoutes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ROUTE PROJECTION — "what will this route ACTUALLY carry once I open it?"
// ─────────────────────────────────────────────────────────────────────────────

/** Sentinel id for the not-yet-real route a projection is built around. */
export const PREVIEW_ROUTE_ID = '__preview__';
/** The tail a previewed route flies when the preview names a type, not a tail. */
export const PREVIEW_AIRCRAFT_ID = '__preview_ac__';

/**
 * Split one pair's pooled demand into a single route's slice, exactly the way
 * weeklyTick's multi-aircraft pre-pass does: proportionally by that route's
 * share of the pair's economy and business seats.
 */
function sliceForRoute(pooled, route, aircraft, pairRoutes, fleet) {
  let totalEco = 0, totalBiz = 0;
  let myEco = 0, myBiz = 0;
  for (const r of pairRoutes) {
    const ac = r.id === route.id ? aircraft : fleet.find((a) => a.id === r.aircraftId);
    if (!ac) continue;
    const type = getAircraftType(ac.typeId);
    if (!type) continue;
    const cfg  = ac.config ?? defaultConfig(type.seats);
    const freq = r.weeklyFrequency ?? 7;
    const eco  = (cfg.economy ?? type.seats) * freq;
    const biz  = (cfg.businessClass ?? 0) * freq;
    totalEco += eco; totalBiz += biz;
    if (r.id === route.id) { myEco = eco; myBiz = biz; }
  }
  const ecoFrac = totalEco > 0 ? myEco / totalEco : 1 / Math.max(1, pairRoutes.length);
  const bizFrac = totalBiz > 0 ? myBiz / totalBiz : 1 / Math.max(1, pairRoutes.length);
  return {
    leisurePax:      Math.round((pooled.leisurePax      ?? 0) * ecoFrac),
    businessPax:     Math.round((pooled.businessPax     ?? 0) * bizFrac),
    // PRE-CAP demand rides along, exactly as weeklyTick's demandAllocations do.
    // simulateRoute's load model spills against the demand the MARKET generated,
    // not against the seat count: hand it only the capped figures and a
    // capacity-capped lane looks like a lane with demand equal to its seats, so
    // the spill model trims a route the tick does not. Measured on a two-airport
    // New York↔London lane: preview 5,379 pax against the tick's 5,789 (-7.1%),
    // purely from the missing uncapped fields. The tick has always passed them;
    // this slice simply never did, which stayed invisible while the only pooled
    // previews were same-pair ones sitting at 100% load.
    leisurePaxUncapped:  Math.round((pooled.leisurePaxUncapped  ?? pooled.leisurePax  ?? 0) * ecoFrac),
    businessPaxUncapped: Math.round((pooled.businessPaxUncapped ?? pooled.businessPax ?? 0) * bizFrac),
    economyRevenue:  Math.round((pooled.economyRevenue  ?? 0) * ecoFrac),
    businessRevenue: Math.round((pooled.businessRevenue ?? 0) * bizFrac),
    leisureShare:    pooled.leisureShare,
    businessShare:   pooled.businessShare,
    capacityCapped:  pooled.capacityCapped,
  };
}

/**
 * The connecting feed weeklyTick will credit a route, computed the way the tick
 * computes it — for a route that may not exist yet.
 *
 * Three surfaces used to call computeConnectingDemand() bare and disagree with
 * the tick by an order of magnitude on any real hub: the tick's figure is
 *
 *   external gateway pool   computeConnectingDemand with the airport's weekly
 *                           DEPARTURES as slots (the previews passed route
 *                           COUNTS), gate congestion and hub-contest factors,
 *                           then × cannibalisation × world-event multiplier;
 *   + own-metal itineraries the A→hub→C markets runNetworkTick enumerates over
 *                           designated hubs (network.js), this tail's share of
 *                           the pair's seats;
 *   capped by seat headroom connecting passengers occupy real seats, so a full
 *                           aircraft carries none (partner feed competes for
 *                           the same headroom but is booked separately).
 *
 * Measured on a six-spoke JFK hub: previews $1,751/wk, tick $29,000/wk; on a
 * capacity-capped 7x JFK–DEN: previews $6,302/wk, tick $0.
 *
 * Mirrors weeklyTick from "Connecting passengers" to "const connecting = {…}".
 * A change to either side must be made in both — tools/route-quote-
 * reconciliation-test.mjs pins them together.
 *
 * @param {object} state
 * @param {object} spec
 *   origin, destination, aircraft, weeklyFrequency, ticketPrice, gameDate,
 *   eventDemandMult (event-only, as projectRouteAddition receives it),
 *   odPassengers + configuredSeatsOneWay (from the projected simulateRoute
 *   result — the headroom cap needs them), replacesRouteId (a route being
 *   edited is swapped for the probe rather than counted twice).
 * @returns {object} same shape as weeklyTick's per-route `connecting`.
 */
// ── Network-tick memo for projections ────────────────────────────────────────
// Keyed on the state OBJECT (a WeakMap, so a superseded state takes its entries
// with it — the reducer returns a fresh object on every action, so a stale hit
// is impossible) and then on the few spec fields the tick can see. Nothing in
// the tick reads the probe's aircraft: the memo is exact, not approximate, and
// projection-tick-agreement-test is what says so.
const NETWORK_TICK_MEMO = new WeakMap();
// Per state. 64 was sized for the planner, which touches a handful of lanes at
// a time — but the Route Finder prices 150 on a profit sort, so the memo cleared
// itself twice a pass and switching the aircraft re-ran every one of those ticks
// (the tick never sees the aircraft; the answer was the same each time). The memo
// now keeps only the slice of the tick a projection reads (networkSliceFor), a few
// hundred bytes rather than the whole network, so it can hold every lane the
// finder asks about. Discord, 2026-10-21 (VodkaOnFire): 4-8 s per filter change.
const NETWORK_TICK_MEMO_CAP = 2048;
let networkTickRuns = 0;
/** Test seam: how many network ticks projections have actually run (memo misses). */
export function networkTickRunCount() { return networkTickRuns; }

function memoNetworkTick(state, { origin, destination, weeklyFrequency, ticketPrice, gameDate, replacesRouteId, ttSig = '' }, compute) {
  if (!state || typeof state !== 'object') return compute();
  const key = [
    origin, destination, weeklyFrequency ?? 7, ticketPrice ?? '',
    gameDate?.month ?? 6, gameDate?.absWeek ?? '', gameDate?.week ?? '', gameDate?.year ?? '',
    replacesRouteId ?? '', ttSig,
  ].join('|');
  let perState = NETWORK_TICK_MEMO.get(state);
  if (!perState) { perState = new Map(); NETWORK_TICK_MEMO.set(state, perState); }
  const hit = perState.get(key);
  if (hit !== undefined) return hit;
  const value = compute();
  if (perState.size >= NETWORK_TICK_MEMO_CAP) perState.clear();
  perState.set(key, value);
  return value;
}

/**
 * The part of a network tick one lane's projection reads — what the memo keeps.
 * Built from the full tick exactly as projectConnectingFeed used to read it
 * inline (same fields, same summation order), so a memo hit returns the very
 * numbers a fresh tick would. `key` is the probed lane's routePairKey.
 */
// ── Connection-seat worlds: what the rest of the network can carry ──────────
// The tick seats itineraries across every leg at once (network.js
// seatItineraries), from each leg's load THIS week. A preview simulates one
// lane, so it reads every other leg from last week's report — the seats
// nonstop passengers left, and what a local there paid — and seats the week's
// itineraries with the previewed leg left open. What reaches the previewed
// leg is then seated on it by projectConnectingFeed, from the projection's own
// passengers. Exact when the rest of the network flies this week what it flew
// last week.
//
// A leg with no report yet — a route opened since the last week was flown, or
// every route in a game that has not flown a week — is projected instead
// (projectRouteAddition, the mature week, the same week the preview itself
// quotes). It used to be left out, so the connections over it were not counted
// at all: a player who opened six spokes in one sitting was quoted the seventh
// as if none of the six existed. Measured on a six-spoke JFK hub, 7x JFK–DEN:
// previews $5,382/wk of connecting revenue, tick $25,040.
const STATE_LEGS = new WeakMap();
function reportLegs(state) {
  if (!state || typeof state !== 'object') return {};
  const had = STATE_LEGS.get(state);
  if (had) return had;
  const report = state.lastReport && typeof state.lastReport === 'object' ? state.lastReport : null;
  const routeById = new Map((state.routes ?? []).map(r => [r.id, r]));
  const hubs = state.hubs ?? {};
  const pooled = {};
  const reported = new Set();
  const add = (r, { seats, pax, ecoPax, ecoRev }) => {
    const k = routePairKey(r.origin, r.destination);
    const p = (pooled[k] ??= { seats: 0, room: 0, ecoPax: 0, ecoRev: 0, a: r.origin, b: r.destination });
    p.seats  += seats;
    p.room   += Math.max(0, Math.round(seats * 0.95) - pax);
    p.ecoPax += ecoPax;
    p.ecoRev += ecoRev;
  };
  for (const rr of report?.routeResults ?? []) {
    const r = routeById.get(rr.routeId);
    if (!r || isMultiStop(r)) continue;
    reported.add(r.id);
    const eco = rr.classSummary?.economy;
    const gaveUp = rr.connecting?.displacedPax ?? 0;      // back to the load before any connection boarded
    add(r, {
      seats:  rr.configuredSeatsOneWay ?? 0,
      pax:    (rr.passengers ?? 0) + gaveUp,
      ecoPax: (eco?.passengers ?? 0) + gaveUp,
      ecoRev: (eco?.revenue ?? 0) + (rr.connecting?.displacedRevenue ?? 0),
    });
  }
  // Legs with no report: projected. Set before the loop so a projection that
  // found its way back here would read the reported legs rather than recurse.
  const legs = {};
  STATE_LEGS.set(state, legs);
  const month = currentGameDate(state)?.month ?? 6;
  const fleet = state.fleet ?? [];
  for (const r of state.routes ?? []) {
    if (reported.has(r.id) || isMultiStop(r) || !isRouteActive(r, month)) continue;
    const aircraft = fleet.find(a => a.id === r.aircraftId);
    if (!aircraft) continue;
    const pairFare = pairPricesFor(state, routePairKey(r.origin, r.destination), routeBrandIdIn(fleet, r));
    const leg = projectRouteAddition(state, {
      origin: r.origin, destination: r.destination, aircraft,
      weeklyFrequency: r.weeklyFrequency ?? 7,
      // Fares belong to the pair (hydrateRoute); a route with no pair fare flies its own.
      ticketPrice: pairFare?.economy ?? r.ticketPrice,
      classPrices: pairFare ?? r.classPrices,
      season: r.season, replacesRouteId: r.id,
      ...(r.tankering != null ? { tankering: r.tankering } : {}),
      legOnly: true,
    })?.mature;
    if (!leg) continue;
    const eco = leg.classSummary?.economy;
    add(r, {
      seats:  leg.configuredSeatsOneWay ?? 0,
      pax:    leg.passengers ?? 0,
      ecoPax: eco?.passengers ?? 0,
      ecoRev: eco?.revenue ?? 0,
    });
  }
  for (const [k, p] of Object.entries(pooled)) {
    const tiers = [hubs[p.a]?.tier, hubs[p.b]?.tier].filter(t => t != null);
    legs[k] = connectionLegState({ ...p, tier: tiers.length ? Math.max(...tiers) : null });
  }
  return legs;
}

/** The itineraries over `key` the rest of the network can carry: [fare, pax, this leg's share of the fare, local revenue displaced on the other leg per passenger], best fare first. */
function seatableOver(state, net, key) {
  const legs = { ...reportLegs(state), [key]: { free: Infinity, hold: 0, localYield: 0 } };
  const bothWays = (net.ownMetalOD?.entries ?? []).map(e => ({ ...e, revenue: e.revenue * 2 }));
  const out = [];
  for (const e of seatItineraries(bothWays, legs).entries) {
    const [o, d] = String(e.od).split('→');
    const first = routePairKey(o, e.hub) === key, second = routePairKey(e.hub, d) === key;
    if (!first && !second) continue;
    const km1 = routeDistance(o, e.hub) || 1, km2 = routeDistance(e.hub, d) || 1;
    out.push([e.revenue / e.pax, e.pax, (first ? km1 : km2) / (km1 + km2), (e.displacedRevenue ?? 0) / e.pax]);
  }
  return out;   // seatItineraries boards best fare first, and keeps that order
}

function networkSliceFor(net, key, state = null) {
  const contestFactors = {};
  for (const [code, c] of Object.entries(net.hubContestMap ?? {})) contestFactors[code] = c.contestFactor;
  // Partner-fed passengers seated on this leg (before this tail's feed share).
  let partnerPaxOnLeg = 0;
  for (const e of net.partnerODRevenue?.entries ?? []) {
    if (!e.origin || !e.dest || !e.hub) continue;
    const legKey = e.partnerLeg === 'leg2' ? routePairKey(e.origin, e.hub) : routePairKey(e.hub, e.dest);
    if (legKey === key) partnerPaxOnLeg += e.pax;
  }
  return {
    contestFactors,
    cannib: net.cannibalizationMap?.[key],
    ownLeg: net.ownMetalOD?.byRouteKey?.[key] ?? null,
    partnerPaxOnLeg,
    ...(state ? { seatable: seatableOver(state, net, key) } : {}),
  };
}

export function projectConnectingFeed(state, spec) {
  const {
    origin, destination, aircraft, weeklyFrequency = 7, ticketPrice,
    gameDate, eventDemandMult = 1, odPassengers = 0, configuredSeatsOneWay = 0,
    replacesRouteId = null,
  } = spec;
  const empty = { totalPax: 0, totalRevenue: 0, externalPax: 0, externalRevenue: 0,
                  itineraryPax: 0, itineraryRevenue: 0, feeds: [],
                  origin: null, destination: null, priceFactor: 1,
                  cannibalizationFactor: 1, capacityScale: 1 };
  if (!origin || !destination || origin === destination) return empty;

  const month = gameDate?.month ?? 6;
  const fleet = state.fleet ?? [];
  const probe = {
    id: replacesRouteId ?? PREVIEW_ROUTE_ID, origin, destination, stops: [origin, destination],
    aircraftId: aircraft?.id, weeklyFrequency, ticketPrice, hub: state.hub,
  };
  // The tick's `routes` view: the network as it will be with this route in it.
  const routes = [
    ...(state.routes ?? []).filter(r => r.id !== replacesRouteId && isRouteActive(r, month)),
    probe,
  ];
  const routeCountByAirport = {}, slotsByAirport = {};
  for (const r of routes) {
    const f = r.weeklyFrequency ?? 7;
    routeCountByAirport[r.origin]      = (routeCountByAirport[r.origin]      ?? 0) + 1;
    routeCountByAirport[r.destination] = (routeCountByAirport[r.destination] ?? 0) + 1;
    slotsByAirport[r.origin]      = (slotsByAirport[r.origin]      ?? 0) + f;
    slotsByAirport[r.destination] = (slotsByAirport[r.destination] ?? 0) + f;
  }

  const hubs        = state.hubs ?? (state.hub ? { [state.hub]: { tier: 1 } } : {});
  const gates       = state.gates ?? {};
  const competitors = state.competitors ?? [];
  const allianceMembership  = state.allianceMembership ?? null;
  const codeshareAgreements = state.codeshareAgreements ?? [];
  const allianceDef = state.allianceDef
    ?? (allianceMembership ? getAlliance(allianceMembership.allianceId) : null);
  const alliancePartnerIds  = allianceDef ? allianceMembers(allianceDef.id, competitors).map(c => c.id) : [];
  const allPartnerIds = new Set([...alliancePartnerIds, ...codeshareAgreements.map(a => a.competitorId)]);
  const partnerHubCodes = [];
  for (const id of allPartnerIds) {
    const comp = competitors.find(c => c.id === id);
    if (comp?.homeHub) partnerHubCodes.push(comp.homeHub);
  }

  const worldMult  = state.worldDemandMult ?? 1;
  const eventModel = buildEventDemandModel(state.activeEvents);
  const demandMultFor = (a, b) => eventModel.multFor(a, b) * worldMult;
  const rivalIndex = rivalIndexFor(state);
  const legacy     = isLegacy(rivalIndex);
  // Connection-seat games seat whole itineraries (see reportLegs above).
  const seatWorld  = state.connectionSeatsWorld === true && !legacy;

  // The network tick is the expensive half of a projection and it does not
  // know which AIRCRAFT is being previewed: its inputs are the route list (the
  // probe carries a frequency and a fare, no seats), the rivals, the calendar
  // and the hubs. The plane finder asks this same question once per candidate
  // type — 74 times on a long sector — and the seasonal strip twelve more times
  // per row, all against the same state. Measured on a 279-route save that was
  // ~700 ms of blocking work on every keystroke in the Route Planner, most of
  // it here (TheCookiesGuy, Discord, 14 Sep 2026). Remember the answer per
  // (state, lane, frequency, fare, calendar) and hand it back.
  const key = routePairKey(origin, destination);
  // Hub-bank games: connections work when the timetable says they do, so the
  // preview builds the timetable the tick will — with this route in it, on the
  // tail that would fly it (a bare type flies it alone, as a new route on an
  // idle tail does). The touched tails' weeks join the memo key, so two types
  // whose flights land on the same waves still share one tick.
  let timetable = null, ttSig = '';
  if (state.hubBanksWorld === true) {
    const own = aircraft?.id != null && fleet.some(a => a.id === aircraft.id);
    const acId = own ? aircraft.id : PREVIEW_AIRCRAFT_ID;
    const ttFleet = own || !aircraft?.typeId ? fleet : [...fleet, { id: PREVIEW_AIRCRAFT_ID, typeId: aircraft.typeId }];
    const ttRoutes = routes.map(r => (r === probe ? { ...probe, aircraftId: acId } : r));
    const weeks = airlineWeeks({ ...scheduleInputsOf(state), fleet: ttFleet, routes: ttRoutes }, month);
    timetable = hubTimetable(weeks, {
      paxIds: new Set(ttRoutes.map(r => r.id)), hubs: new Set(Object.keys(hubs)),
    });
    const old = replacesRouteId ? (state.routes ?? []).find(r => r.id === replacesRouteId)?.aircraftId : null;
    ttSig = [...new Set([acId, old].filter(Boolean))]
      .map(id => (weeks.get(id)?.blocks ?? []).map(b => `${b.routeId}@${b.start}+${b.dur}`).join(','))
      .join('/');
  }
  const net = memoNetworkTick(state, { origin, destination, weeklyFrequency, ticketPrice, gameDate, replacesRouteId, ttSig }, () => {
    networkTickRuns++;
    return networkSliceFor(runNetworkTick({
      routes, competitors, allianceMembership, codeshareAgreements, allianceDef,
      gameDate, hubs, gates, routeCountByAirport, slotsByAirport, demandMultFor, rivalIndex, timetable,
    }), key, seatWorld ? state : null);
  });
  const contestFactors = net.contestFactors;
  const raw = computeConnectingDemand(
    origin, destination, hubs,
    slotsByAirport[origin] ?? 0, slotsByAirport[destination] ?? 0,
    ticketPrice,
    { weeklyFrequency, partnerHubCodes, gates, contestFactors },
  );
  const cannib = Math.min(1.0, net.cannib ?? 1.0);
  const evConn = eventDemandMult * worldMult;
  let extPax     = Math.round(raw.totalPax     * cannib * evConn);
  let extRevenue = Math.round(raw.totalRevenue * cannib * evConn);

  // This tail's share of the pair's one-way seats (the tick's legFeedShare).
  let pairSeats = 0;
  for (const r of routes) {
    if (isMultiStop(r) || routePairKey(r.origin, r.destination) !== key) continue;
    const ac = r.id === probe.id ? aircraft : fleet.find(a => a.id === r.aircraftId);
    if (!ac) continue;
    pairSeats += configBodies(ac.config ?? {}) * (r.weeklyFrequency ?? 7);
  }
  const feedShare = pairSeats > 0 ? Math.min(1, (configuredSeatsOneWay ?? 0) / pairSeats) : 1;
  const ownLeg    = net.ownLeg;
  let itinPax     = Math.round((ownLeg?.pax     ?? 0) * feedShare);
  let itinRevenue = Math.round((ownLeg?.revenue ?? 0) * feedShare);

  // Partner-fed passengers seated on this leg compete for the same headroom.
  let partnerPaxRaw = 0;
  if (!legacy) partnerPaxRaw = Math.round(net.partnerPaxOnLeg * feedShare);

  const seatHeadroom = Math.max(0, Math.round((configuredSeatsOneWay ?? 0) * 0.95) - (odPassengers ?? 0));
  // Connection-seat worlds: seat what the rest of the network can carry on
  // this tail — free seats first, then a local passenger's seat for a fare
  // worth more than the locals it displaces on both flights, up to the share
  // the hub holds (the tick's rule, network.js). The local this tail would
  // have carried pays the both-ways economy fare.
  let displacedPax = 0, displacedRevenue = 0, roomLeft = seatHeadroom;
  if (seatWorld) {
    const tiers = [hubs[origin]?.tier, hubs[destination]?.tier].filter(t => t != null);
    const localYield = 2 * (ticketPrice ?? 0);
    const leg = connectionLegState({
      seats: configuredSeatsOneWay ?? 0, room: seatHeadroom,
      ecoPax: odPassengers ?? 0, ecoRev: (odPassengers ?? 0) * localYield,
      tier: tiers.length ? Math.max(...tiers) : null,
    });
    itinPax = 0; itinRevenue = 0;
    for (const [fare, pax, share, lostElsewhere] of net.seatable ?? []) {
      let want = Math.round(pax * feedShare);
      const intoFree = Math.min(want, leg.free);
      leg.free -= intoFree; want -= intoFree;
      const ontoLocal = fare > lostElsewhere + localYield ? Math.min(want, leg.hold) : 0;
      leg.hold -= ontoLocal;
      const got = intoFree + ontoLocal;
      if (got <= 0) continue;
      // The tick's split: a leg is made whole for the locals it gave up, and
      // the rest of the fare is shared by mileage.
      itinPax += got; displacedPax += ontoLocal;
      itinRevenue += intoFree * share * (fare - lostElsewhere)
                   + ontoLocal * (localYield + share * (fare - lostElsewhere - localYield));
    }
    itinRevenue = Math.round(itinRevenue);
    displacedRevenue = Math.round(displacedPax * localYield);
    roomLeft = leg.free;
  }
  const wantPax  = seatWorld ? extPax + partnerPaxRaw : extPax + itinPax + partnerPaxRaw;
  const capScale = wantPax > roomLeft && wantPax > 0 ? roomLeft / wantPax : 1;
  if (capScale < 1) {
    extPax      = Math.round(extPax      * capScale);
    extRevenue  = Math.round(extRevenue  * capScale);
    if (!seatWorld) {
      itinPax     = Math.round(itinPax     * capScale);
      itinRevenue = Math.round(itinRevenue * capScale);
    }
  }
  return {
    // Net of the local passengers who gave up seats (connection-seat worlds),
    // so the projection's own profit + totalRevenue is still the route's.
    totalPax:         extPax + itinPax - displacedPax,
    totalRevenue:     extRevenue + itinRevenue - displacedRevenue,
    ...(displacedPax > 0 ? { displacedPax, displacedRevenue } : {}),
    externalPax:      extPax,
    externalRevenue:  extRevenue,
    itineraryPax:     itinPax,
    itineraryRevenue: itinRevenue,
    feeds:            ownLeg?.feeds ?? [],
    origin:           raw.origin,
    destination:      raw.destination,
    priceFactor:      raw.priceFactor,
    cannibalizationFactor: +cannib.toFixed(3),
    capacityScale:         +capScale.toFixed(3),
  };
}

/**
 * Project what a route the player has NOT opened yet would actually carry.
 *
 * Five things the tick applies that a bare simulateRoute() call does not:
 *
 *   1. Lane pooling   — every player tail on a pair competes as ONE offer and
 *                       splits the result by seat share (weeklyTick's pre-pass).
 *   2. Maturity ramp  — a brand-new pair opens below its mature demand and takes
 *                       16 weeks to get there (routeMaturityFactor).
 *   3. Load ceiling   — demand is spilled against an achievable ceiling, so 100%
 *                       load is not merely unlikely, it is unreachable: parity
 *                       lands near 87% and the asymptote is 95%.
 *   4. Rivals         — AI carriers and encroachment challengers contest the pair
 *                       through rivalOffersFor().
 *   5. Brand          — brandReach / marketingBoost / priceSensitivityReduction,
 *                       resolved from state through the same helpers the tick uses.
 *
 * Joining a pair you already fly deliberately returns launch === mature: the
 * market already knows the service, so an added tail gets a mature slice on day
 * one. The ramp only shows up on a genuinely new pair.
 *
 * @param {object} state
 * @param {object} spec
 * @param {string} spec.origin
 * @param {string} spec.destination
 * @param {object} spec.aircraft            the airframe to fly it (may be synthetic)
 * @param {number} spec.weeklyFrequency
 * @param {object} [spec.classPrices]       per-cabin fares; pair pricing wins if set
 * @param {number} [spec.ticketPrice]
 * @param {string} [spec.cateringLevel]
 * @param {object} [spec.season]
 * @param {string} [spec.replacesRouteId]   editing an existing route rather than adding
 * @param {object} [spec.gameDate]
 * @param {number} [spec.fuelMultiplier]
 * @param {number} [spec.eventDemandMult]
 * @returns {{
 *   mature: object|null,      // simulateRoute result at full maturity
 *   connecting: object|null,  // projectConnectingFeed(): the tick's connecting shape, mature week
 *   launch: object|null,      // simulateRoute result in week 0
 *   shared: boolean,          // pair already flown by another of your tails
 *   pairRouteCount: number,   // your routes on the pair INCLUDING this one
 *   pairPassengers: number|null,  // what the whole pair carries, this tail included
 *   lanePassengers: number,       // what the whole metro lane carries, everyone
 *   laneDemand: number,           // the lane's pooled weekly demand
 *   rivalCount: number,        // rivals in the whole METRO lane, not just the pair
 *   lanePooled: boolean,       // the tick's metro pre-pass engages on this lane
 *   siblingPairs: string[],    // member pairs of the lane you already serve
 *   playerShare: number|null, // pair share at maturity, capacity caps included
 * }|null}
 */
export function projectRouteAddition(state, spec) {
  setSeasonalFares(state);   // this state's seasonal fares (models/seasonalFares.js), as the tick reads them
  const {
    origin, destination, aircraft, weeklyFrequency,
    classPrices, ticketPrice, cateringLevel, season,
    replacesRouteId = null,
    // Defaults to the world's calendar WITH absWeek (currentGameDate) so the
    // market grows as the tick's does; a caller-built date is completed below.
    gameDate: gameDateIn = state.gameDate ?? currentGameDate(state),
    // TW: weeklyTick reads state.fuelMultiplier (tickPrep computes it and hands
    // it in as part of tickInput; a saved state does not carry it, so this is
    // 1.0 on a real save — exactly what the two call sites passed by hand).
    // What the sims will actually multiply fuel by this week: the market
    // index with the live event shock, blended with the hedges, times the
    // efficiency programme's burn modifier (utils/fuelOps.js — the tick's own
    // derivation). This used to read `state.fuelMultiplier ?? 1.0`, and
    // `state.fuelMultiplier` is never written, so the Route Planner, the
    // route finder and the aircraft recommender all forecast at par no
    // matter what fuel was doing.
    fuelMultiplier = fuelSimMultiplierOf(state),
    // TW: Tailwinds has no state.worldDemandMult. The tick's demand multiplier
    // for an O&D is buildEventDemandModel(state.activeEvents).multFor, and it
    // goes to BOTH buildRouteMarket and simulateRoute — so it does here. Resolved
    // from state when the caller passes nothing, so a world event cannot go
    // missing from a forecast just because the screen asking forgot to opt in.
    eventDemandMult = buildEventDemandModel(state.activeEvents).multFor(origin, destination),
  } = spec;
  if (!origin || !destination || !aircraft || origin === destination) return null;
  const gameDate = withAbsWeek(state, gameDateIn);

  const key   = routePairKey(origin, destination);
  const fleet = state.fleet ?? [];
  // The airframe may be synthetic (RoutePlanner previews a TYPE, not a tail), so
  // make sure the offer builder can find it.
  const fleetPlus = fleet.some((a) => a.id === aircraft.id) ? fleet : [...fleet, aircraft];

  // Catering belongs to the O&D PAIR, so a caller that doesn't name one inherits
  // the pair's. Pricing deliberately does NOT come from hydrateRoute here — see
  // the draftPricing note below.
  const previewRoute = {
    id: PREVIEW_ROUTE_ID,
    origin, destination,
    stops: [origin, destination],
    aircraftId: aircraft.id,
    // Which airline of the group sells it (models/brands.js). A synthetic
    // planner frame is not in the fleet, so its airline rides on the route.
    ...((spec.brandId ?? aircraft.brandId) ? { brandId: spec.brandId ?? aircraft.brandId } : {}),
    weeklyFrequency,
    ticketPrice,
    classPrices,
    cateringLevel: cateringLevel ?? (state.routeCatering ?? {})[key],
    season,
    hub: state.hub,
    // What ADD_ROUTE will write: a new route tankers on 'auto' in a station-
    // pricing world (data/fuelStations.js), so the preview must too — or a
    // repricing preview of an existing route keeps that route's own setting.
    ...(spec.tankering != null ? { tankering: spec.tankering }
      : fuelStationsOn(state) ? { tankering: 'auto' } : {}),
    // A route being changed keeps its timetable (pins and, in peak-hour
    // games, its hold): the tick will fly it at the same times.
    ...(() => {
      const was = replacesRouteId ? (state.routes ?? []).find(r => r.id === replacesRouteId) : null;
      return was?.schedule ? { schedule: was.schedule } : {};
    })(),
  };

  // Your OTHER routes on this pair. A route being edited is replaced, not joined —
  // otherwise the edit previews as if it were competing with its own old self.
  const others = (state.routes ?? []).filter(
    (r) => routePairKey(r.origin, r.destination) === key
      && !isMultiStop(r)
      && r.id !== replacesRouteId
      && r.id !== PREVIEW_ROUTE_ID
  );
  const pairRoutes = [...others, previewRoute];
  const routesPlus = [
    ...(state.routes ?? []).filter((r) => r.id !== replacesRouteId),
    previewRoute,
  ];
  // Preview the DRAFT fare as the pair's fare.
  //
  // Fares belong to the pair, not the route: ADD_ROUTE writes
  // routePricing[pairKey] and every tail on the lane flies that price, so
  // repricing one route reprices all of them. buildPlayerPairOffer reads
  // routePricing first (correctly — that is the single source of truth), and the
  // preview route used to be run through hydrateRoute() against the SAME map,
  // which meant a draft fare never reached the pooled offer OR the preview route.
  // On an existing pair the projection then sliced its demandOverride out of a
  // pool priced at today's fare, so the fare editor's forecast was a constant:
  // dragging economy from $250 to $1,258 moved load, revenue and profit by
  // exactly nothing while the panel captioned it "At these fares".
  const previewBrand = routeBrandIdIn(fleetPlus, previewRoute);
  const hasDraft = !!(classPrices || ticketPrice != null);
  // A subsidiary's draft is its OWN fare on the pair (state.brandPricing):
  // writing it to routePricing would reprice the starting airline too.
  const draftBrandPricing = hasDraft && previewBrand !== BRAND_MAIN
    ? {
        ...(state.brandPricing ?? {}),
        [previewBrand]: {
          ...(state.brandPricing?.[previewBrand] ?? {}),
          [key]: {
            ...(pairPricesFor(state, key, previewBrand) ?? {}),
            ...(ticketPrice != null ? { economy: ticketPrice } : {}),
            ...(classPrices ?? {}),
          },
        },
      }
    : state.brandPricing;
  const draftPricing = (hasDraft && previewBrand === BRAND_MAIN)
    ? {
        ...(state.routePricing ?? {}),
        [key]: {
          ...(state.routePricing?.[key] ?? {}),
          ...(ticketPrice != null ? { economy: ticketPrice } : {}),
          ...(classPrices ?? {}),
        },
      }
    : state.routePricing;
  // Fleet utilisation as the tick will measure it — WITH this route flying.
  // Reputation (and so brand reach and price sensitivity) reads it. Computed
  // once here and handed to everything below: the pooled-offer builder reads it
  // off the projection state as `_avgUtilization` rather than re-walking the
  // fleet, and simulateRoute gets the same figure at launch and at maturity.
  const utilWithProbe = fleetAvgUtilization(fleetPlus, [...routesPlus, ...(state.cargoRoutes ?? [])]);
  const stateForOffer = { ...state, fleet: fleetPlus, routes: routesPlus, routePricing: draftPricing,
    ...(draftBrandPricing ? { brandPricing: draftBrandPricing } : {}), _avgUtilization: utilWithProbe };

  // Lane maturity. An established pair is already mature and does NOT re-ramp
  // when you add a tail; only a pair you have never flown starts at week 0.
  // A pair you left a few weeks ago still remembers part of its maturity, so
  // the launch week reads ADD_ROUTE's own helper (models/pairMaturity.js).
  const existingWeeks = others.reduce((m, r) => Math.max(m, r.weeksOpen ?? 0), 0);
  const matureWeeks   = Math.max(existingWeeks, 16);
  const launchWeeks   = others.length > 0 ? existingWeeks
    : (replacesRouteId ? 0 : inheritedWeeksOpen(state, origin, destination));

  const hubQ = hubQualityFor(state, origin, destination);
  const hcf  = hubCostFactorsFor(state, [origin, destination]);
  // The spokes the player connects at this route's hub, counted the way the tick
  // counts them (weeklyTick attaches route.hubSpokes from hubSpokeCounts). Omit
  // it and simulateRoute falls back to CONNECTIVITY_LEGACY_SPOKES = 12, which is
  // a hub the player may not have.
  const hubSpokes = hubSpokeCounts(routesPlus)[state.hub] ?? 0;
  // The tick's per-route load jitter is keyed on (pair, absolute week). A route
  // that does not exist yet has no week to key it on, so leave it absent and
  // simulateRoute projects the EXPECTED week (jitter = 1) — an honest central
  // estimate rather than one arbitrary week's roll.

  const runAt = (weeksOpen) => {
    const share = pairMarketShare(stateForOffer, origin, destination, {
      gameDate,
      eventDemandMult,
      pairRoutes: pairRoutes.map((r) =>
        r.id === PREVIEW_ROUTE_ID ? { ...r, weeksOpen } : r),
      weeksOpen,
      brandId: previewBrand,
    });
    if (!share.playerResult) return { result: null, share };
    // Mirror the tick: a pair flown by a single tail with nothing else in its
    // metro lane runs simulateRoute's own demand path; a shared pair — or ANY
    // pooled lane — needs the pooled split instead.
    //
    // `share.lanePooled` is the half that was missing. The tick hands every
    // member group of a pooled lane a demandOverride even when that member pair
    // flies a single tail, because the metro pair has already been fought over.
    // Without it, a launch at a sibling airport fell through to simulateRoute's
    // own whole-pool fight and was quoted the entire metro market a second time.
    const override = (pairRoutes.length >= 2 || share.lanePooled)
      ? sliceForRoute(share.playerResult, previewRoute, aircraft,
          (share.ownRoutes ?? pairRoutes).map((r) => r.id === PREVIEW_ROUTE_ID ? previewRoute : r), fleetPlus)
      : null;
    const route = {
      ...previewRoute,
      weeksOpen,
      hubSpokes,
      ...(hubQ > 0 ? { hubQualityBonus: hubQ } : {}),
      priceSensitivityReduction: stateSensReduction(stateForOffer, hubQ, utilWithProbe, [previewRoute]),
      marketingBoost: playerCampaignBoost(state, origin, destination),
      brandReach: stateBrandReach(stateForOffer, hubQ, false, [origin, destination], utilWithProbe, pairRoutes),
      // The same three lounge fields weeklyTick attaches. Without loungeCoverage
      // the projection sells day passes at an airport with no lounge; without
      // loungeContractFactor it quotes the full third-party premium ground rate
      // on a route the tick discounts — wrong in both directions at once.
      ...stateLoungeFields(state, origin, destination),
      // Travel-partner segment lifts, for the month being projected — the tick
      // attaches the same fields.
      ...stateTravelPartnerFields(state, origin, destination, gameDate?.month ?? null),
      ...(state.partnershipsWorld === true ? { travelPartnerTrack: true } : {}),
      // Peak hours: the pair's timetable with this route on its tail, as the
      // tick will build it.
      ...timetableFieldsFor(peakHoursOf(stateForOffer, gameDate?.month ?? 6), origin, destination),
      // Loyalty-pools member standing (share term only) — the tick attaches it.
      ...stateLoyaltyFields(state, origin, destination),
      ...(hcf ? { hubCostFactors: hcf } : {}),
      // Self-handling factor, with the route being launched counted against the
      // station's capacity — the tick will see it in the schedule next week.
      ...stateGroundHandlingFields(state, origin, destination, [previewRoute]),
      // Catering contract rate, quality and cap — spread after the rest because it
      // may lower cateringLevel to what the caterer can actually deliver.
      ...stateCateringFields(state, previewRoute, [previewRoute]),
    };
    const result = simulateRoute(
      route, aircraft, gameDate,
      state.labor ?? null,
      fuelMultiplier,
      override,
      rivalSpecsFor(state, origin, destination),
      utilWithProbe,
      state.satisfaction ?? null,
      eventDemandMult,
      // TW: simulateRoute args 11/12. Headwinds' projection predates neither, but
      // omitting them here would forecast a route with no à-la-carte revenue and
      // no AI carriers on it — i.e. exactly the monopoly the old bare call assumed.
      state.ancillaries ?? null,
      state.competitors ?? [],
      rivalIndexFor(state),
    );
    if (!result) return { result, share };
    // Belly cargo (models/bellyCargo.js, belly-cargo worlds): what this route's
    // holds would carry with it flying, booked exactly as the tick books it.
    const bellyMarket = bellyMarketForState({
      ...state, fleet: fleetPlus,
      routes: routesPlus.map((r) => (r.id === PREVIEW_ROUTE_ID ? { ...r, weeksOpen } : r)),
    }, {
      gameDate, demandMultFor: buildEventDemandModel(state.activeEvents).multFor,
      groundedIds: state.crewGroundedIds ?? null,
      demandMult: awarenessDemandMultiplier(state.awareness ?? 5),
    });
    if (bellyMarket) bookBellyOnResult(result, route, bellyMarket.player.get(PREVIEW_ROUTE_ID), fuelMultiplier);
    // Landing fees are charged per departure by weeklyTick and are NOT inside
    // simulateRoute's `profit`. Surfaced rather than folded in: `profit` keeps
    // the meaning both call sites already display, and a caller that wants the
    // tick's definition of route profit uses profitAfterLandingFees.
    const type = getAircraftType(aircraft.typeId);
    // Peak-hour games: each landing at the price of its hour, plus parking,
    // from the timetable with this route on its tail — what the tick charges.
    const landingFee = peakLandingFee(peakHoursOf(stateForOffer, gameDate?.month ?? 6), PREVIEW_ROUTE_ID,
      routeLandingFee(route, type, weeklyFrequency));
    return {
      result: {
        ...result,
        landingFee,
        profitAfterLandingFees: Math.round(result.profit - landingFee),
      },
      share,
    };
  };

  const mature = runAt(matureWeeks);
  // reportLegs() asks only what the leg carries (and must not ask for the
  // connecting feed, which is what is asking).
  if (spec.legOnly) return mature.result ? { mature: mature.result } : null;
  const launch = runAt(launchWeeks);
  if (!mature.result) return null;
  const connecting = projectConnectingFeed(state, {
    origin, destination, aircraft, weeklyFrequency, ticketPrice, gameDate,
    eventDemandMult, replacesRouteId,
    odPassengers: mature.result.passengers,
    configuredSeatsOneWay: mature.result.configuredSeatsOneWay,
  });

  return {
    mature: mature.result,
    launch: launch.result,
    // The connecting feed the tick will credit this route (mature week), in the
    // tick's own shape. mature.profit + connecting.totalRevenue is the route's
    // operating profit — the figure every screen should call profit.
    connecting,
    shared: others.length > 0,
    pairRouteCount: pairRoutes.length,
    // What the WHOLE pair carries once this tail joins it, and what the whole
    // metro lane carries between everyone on it. The per-route figures above are
    // a slice of the first; without them on hand a planner can show a second
    // aircraft's profit falling and have no way to say why. "how come net profit
    // comes down if i add more aircraft to the same route" — ASAS, Discord.
    pairPassengers: mature.share.playerResult?.totalPax ?? null,
    pairRevenue: mature.share.playerResult
      ? Math.round((mature.share.playerResult.economyRevenue ?? 0)
                 + (mature.share.playerResult.businessRevenue ?? 0))
      : null,
    lanePassengers: mature.share.totalPax,
    laneDemand: Math.round((mature.share.market?.leisureDemand ?? 0)
                         + (mature.share.market?.businessDemand ?? 0)),
    rivalCount: mature.share.laneRivalCount,
    lanePooled: mature.share.lanePooled,
    siblingPairs: mature.share.siblingPairs,
    playerShare: mature.share.playerShare,
    // The mature week's share fight itself — offers, results and the market it
    // was fought over. A planner that shows a market-share breakdown reads it
    // from here rather than assembling a second offer by hand: the hand-built
    // one scored quality without the hub or ancillary bonus and ignored the
    // tails already on the pair (Discord, 2026-09-21).
    share: mature.share,
  };
}

/** The hubs map, with the same backward-compat fallback weeklyTick uses. */
function hubsOf(state) {
  return state.hubs ?? (state.hub ? { [state.hub]: { tier: 1 } } : {});
}

/** Best hub quality bonus across a pair's endpoints (tier 0 is a real tier). */
function hubQualityFor(state, origin, destination) {
  const hubs = hubsOf(state);
  const q = (code) => {
    const t = hubs[code]?.tier;
    return t != null ? (HUB_TIERS[t]?.qualityBonus ?? 0) : 0;
  };
  return Math.max(q(origin), q(destination));
}

/**
 * TW: hub cost efficiency for the airports a route touches — station handling,
 * crew layovers, line maintenance. weeklyTick attaches this to every route
 * (hubCostFactorsFor) and simulateRoute reads it as `route.hubCostFactors`; the
 * old previews omitted it and quoted the undiscounted station and layover bill,
 * so a hub route was forecast ~$1.5–2.5k/wk more expensive than the week that
 * followed. Headwinds' projection has the same gap.
 *
 * Same three rules as the tick: station is the mean of the per-endpoint
 * discounts, layover the best endpoint, maintenance the best factor touched.
 */
function hubCostFactorsFor(state, codes) {
  const hubs = hubsOf(state);
  const defs = codes.map((c) => {
    const t = hubs[c]?.tier;
    return t != null ? (HUB_TIERS[t] ?? null) : null;
  });
  const station = defs.reduce((s, d) => s + (d?.stationDiscount ?? 0), 0) / Math.max(1, defs.length);
  const layover = Math.max(0, ...defs.map((d) => d?.layoverDiscount ?? 0));
  const maint   = Math.min(1.0, ...defs.map((d) => d?.maintFactor ?? 1.0));
  if (station <= 0 && layover <= 0 && maint >= 1.0) return null;
  return { station: +station.toFixed(4), layover, maint };
}
