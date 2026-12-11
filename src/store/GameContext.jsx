import { createContext, useContext, useReducer, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { customLiveryDenial, withCustomLivery } from '../data/customLivery.js';
import { normalizeLivery, isLiveryShaped } from '../data/livery.js';
import {
  weeklyTick, defaultConfig, bellyMarketForState,
  weeklyBlockHours, maxWeeklyBlockHoursFor, SLOTS_PER_GATE, routeDistanceKm,
  CLASS_FARE_MULTIPLIERS, maxFrequency, effectiveRangeKm, cabinRangeFix, newAircraftConfig, grandfatherRouteRanges, weekToGameDate,
  routePairKey, defaultClassPrices, clampClassPrice, hydrateRoute, normalizeRouteStops,
  routeStops, routeLegs, routeSegments, routeSegmentKey, isMultiStop,
  routeMaxLegKm, routeBlockHours, referencePrice as routeReferencePrice,
  MAX_ROUTE_STOPS,
  loyaltyTier, loyaltyEnrollPull, loyaltyPaxBase, advanceLoyaltyProgram, loyaltyMatchOffers, refreshAiLoyalty,
  isRouteActive, routeActiveMonths, aircraftHubMaintFactor, routesCommittedTo,
  blockHourFit, blockTimeHours, activeCharterOps,
  applyScheduleTrimMigration, rangeStrandedRoutes,
  applyReserveCovers, planCovers, freighterBodyClass, formatMoney,
  calcReconfCost, refitWeeks, calendarYear, calendarYearFrac, shortYearLabel, buildEventDemandModel,
  lineFitCost, orderCabinChangeCost, configSeatUnits,
  syncCycleKnobs, fleetAvgUtilizationOf, turnTimeEffectsOf, turnTimeBreaches,
} from '../utils/simulation.js';
import { setSeasonalFares, cleanSeasonalFares, cleanSeasonSetting } from '../models/seasonalFares.js';
import { setPlayerTurnTimes, cleanTurnTimes, clampTurnForClass, turnClassKey, turnLimits } from '../models/turnTimes.js';
import { computeMarketCap, referencePrice as mktReferencePrice, TOTAL_SHARES, cargoReferenceYield, isSameLocation,
         setFareIndex, setEraStartYear, setEraCalendarYear,
         setDemandModel, isDemandModel, DEMAND_MODEL_CLASSIC, DEMAND_MODEL_LATEST } from '../utils/market.js';
import { applyDemandWorld, isDemandWorld, summarizeDemandWorld, demandFactor } from '../data/demandWorld.js';
import { setMarketDev, prewarmMarketDev, advanceMarketDev, cleanMarketDev } from '../models/marketDev.js';
import {
  isLoyaltyPoolsWorld, normalizeGenerosity, generosityChange, loyaltyPoolName,
  LP_PROMO_GRACE_WEEKS, LP_DEVALUE_REP_WEEKS,
} from '../models/loyaltyPools.js';
import { fleetWeeklyDepreciation, seedProjectWeek, carryProjectWeek } from '../utils/financeProjection.js';
import { prepareWeek, finishDowntimeWeek } from '../utils/tickPrep.js';
import { getAircraftType, effectivePurchasePrice, orderDiscount, buyDiscount, AIRCRAFT_TYPES,
         LEASE_DEPOSIT_WEEKS, aircraftAvailability, eraDeliveredAgeWeeks,
         eraPurchasePrice, eraWeeklyLease, setEraPriceYear, isVintage,
         canFitWifi, lessorFirstYear, LESSOR_MIN_AGE_YEARS } from '../data/aircraft.js';
import { getAirport, AIRPORTS } from '../data/airports.js';
import { openSaveStore, makeRecord, AUTOSAVE_KEY } from './saveStore.js';
import { getTickRunner } from '../utils/tickWorkerCore.js';
import { sovereignCountry } from '../data/territories.js';
import { DEFAULT_LABOR_STATE, DEFAULT_MAINTENANCE_BUDGET, moraleTarget, laborEffects,
         CREW_LEAD_WEEKS, crewHireCost, crewAttritionRate, ensureCrewSeeded, splitStarterHire,
         absorbCrewFor, crewUnitsForBodies, starterCrewTopUp, CREW_INSTANT_AIRCRAFT,
         erodePayPremium, autoReplacePlan, crewRequired, opsReserveCover, reserveMoraleBonus,
         autoStaffPlan, autoReleasePlan, crewSpare, releaseSeveranceBase, RESERVE_TARGET_MAX, RESERVE_PAY_RATE,
         crewBodies, laborBillUnits } from '../data/labor.js';
import { relativePay, weeklyIntakeUnits, intakeUsed } from '../models/talentMarket.js';
import { accrueMaintenance, startCheck, completeCheck, dueInfo, checkCost, checkDurationWeeks,
         isOutOfService, maintNavMultiplier, seedMaintenance, MAX_SCHEDULE_AHEAD_WEEKS,
         FORCED_REP_HIT, REP_PENALTY_DECAY, REP_PENALTY_MAX,
         autoSchedulingActive, aogRepairCost } from '../data/maintenance.js';
import {
  mroLevelDef, canBuildBase, makeBase, closeRefund, clampPartsPool,
  tickBaseConstruction, newSlotLedger, claimSlot, hasSlot, partsPoolDurationMult,
  resolveBaseFor, mroFactorsFor,
  MRO_MAX_LEVEL, MRO_MAX_CERTS_PER_BASE,
} from '../data/mroBase.js';
import {
  wifiInstallCost, wifiRetrofitCost, wifiLeaseSurcharge, canRetrofitWifi, isWifiEquipped,
} from '../data/wifi.js';
import { FUEL_PROGRAMME_MAP, canActivateProgramme, programmeFailureMult } from '../data/fuelProgrammes.js';
import { canRetrofitWingtips, fitWingtips } from '../data/retrofits.js';
import { canConvertToFreighter, startConversion } from '../data/conversions.js';
import {
  canBuyRefinery, makeRefinery, refinerySaleValue, rollRefineryOutage,
  tickCrackIndex, CRACK_BASE_INDEX, REFINERY_BUILD_WEEKS, REFINERY_CAPACITY_SHARE,
  weeklyLitresOf, isCommissioned, isOnOutage,
} from '../data/refinery.js';
import { setFuelStationsEnabled, setFuelStationDiscounts, fuelStationsOn, FUEL_OPS_VERSION } from '../data/fuelStations.js';
import { setJetAgeEnabled, jetAgeOn } from '../models/jetAge.js';
import { inheritedWeeksOpen, rememberClosedPairs } from '../models/pairMaturity.js';
import {
  FARM_LEVELS, canTakeFarm, makeFarm, farmCloseRefund, farmDiscountsOf, farmLevelDef,
} from '../data/fuelFarm.js';
import {
  canBuildLounge, makeLounge, loungeCloseRefund, tickLoungeConstruction,
  normalizeLoungePolicy, isLoungeOpen, LOUNGE_BUILD_COST,
} from '../data/lounges.js';
import {
  canBuildStation, makeStation, stationCloseRefund, stationLevelDef,
  GROUND_STATION_MAX_LEVEL,
} from '../data/groundStation.js';
import {
  canSignCatering, makeCateringContract, cateringBreakCost, CATERING_SUPPLIER_MAP,
  coverageLabel, contractWeeksLeft,
} from '../data/cateringContracts.js';
import {
  TRAVEL_PARTNER_MAP, canSignTravelPartner, makeTravelPartnerContract, travelSignHappiness,
  travelBreakCost, travelRenewalOffer, inTravelRenewalWindow, dueTravelInstalments,
  requirementLabel, formatRequirementValue, TP_REP_BREAK_PER_PROM, TP_REJOIN_HAPPINESS,
  TP_AUTORENEW_MIN_HAPPINESS,
} from '../data/travelPartners.js';
import {
  DEFAULT_LABOR_RELATIONS, tickUnrest, rollStrike, settlementPayMultiplier,
  scheduleNextNegotiation,
  MAX_PAY_MULTIPLIER,
  counterOfferMultiplier, counterAccepted, NEGOTIATION_EFFECTS,
  tickGrievance, grievedMoraleTarget,
  GRIEVANCE_REFUSE, GRIEVANCE_COUNTER_REJECTED, GRIEVANCE_SETTLED,
  STRIKE_COOLDOWN_WEEKS,
} from '../data/laborRelations.js';
import { LABOR_GROUP_MAP, LABOR_GROUPS } from '../data/labor.js';
import { checkRouteRestrictions, runwayShortfall, standShortfall } from '../data/airportRestrictions.js';
import { economyCycleWorld, newEconomyCycle, tickEconomyCycle } from '../models/economyCycle.js';
import { bellyCargoOn, clampBellyRate, applyBellyRates } from '../models/bellyCargo.js';
import { rollIncident, incidentCauseLine } from '../models/incidents.js';
import { issueMandate, mandateMet, mandateDesc, mandateTitle, mandateIcon, quarterOf, MANDATE } from '../models/boardMandates.js';
import { deliverySchedule } from '../data/delivery.js';
import { makeSlotAllocator, slotPremiumPct, launchWindow, launchOrderDiscount, lineOrdersOf } from '../data/productionLines.js';
import { withLineBook, makeTickLedger, orderCancelTerms, SOLO_LINE_SCALE } from '../models/lineBook.js';
import { parseRivalSet, splitRivalSet, buildRivalFromSpec, RIVAL_SET_MAX_START, RIVAL_COUNT_OPTIONS } from '../models/rivalSets.js';
import {
  generateCharterBoard, servedAirportsOf, aircraftStationOf, pruneDismissed,
  quoteCharterForAircraft,
} from '../models/charterBoard.js';
import {
  charterPermitFee, applyReliability, CHARTER_RELIABILITY_START,
  CHARTER_RELIABILITY_ON_BREACH, CHARTER_RELIABILITY_ON_COMPLETE, CHARTER_TYPES,
} from '../data/charters.js';
import {
  COMPETITOR_AIRLINES,
  initializeCompetitorRoutes,
  sampleAndInitializeCompetitors,
  computeCompetitorWeeklyStats,
  buildPairIncumbents,
  HUB_TIERS,
  HUB_MIN_GATES,
  HUB_TIER_COUNT,
  FOCUS_MIN_GATES,
  hubUpgradeChecklist,
  healAnachronisticCompetitorFleets,
} from '../models/demand.js';
import { tickCompetitorAI, retainedProfit, competitorMarketingSpend,
         acquisitionQuote, RIVAL_PRESSURE } from '../models/competitorAI.js';
import { buildCargoContest, computeCompetitorCargoStats, withCargoStats, cargoTailKey } from '../models/competitorCargo.js';
import { coverGapLine } from '../utils/coverGapText.js';
import { buildPairContest } from '../models/rivalBrain.js';
import { lotsFromEvents, liveLots, LIQUIDATION_WEEKS } from '../models/liquidation.js';
import { applyCargoYields } from '../models/cargoYieldBulk.js';
import { buildWeekNews, appendNews, scheduleTrimNews, rangeStrandNews } from '../models/newsLog.js';
import { normalizeStarts, normalizeHubBankSetting, normalizeHold } from '../models/schedule.js';
import { rollEvents, tickEvents, rollMechanicalFailures, clampImpact } from '../data/events.js';
import { tickEncroachment } from '../models/encroachment.js';
import { leaseBuyoutQuote } from '../models/leaseBuyout.js';
import {
  reconcileBrands, kindDenial, kindAllowsType, startingKind, START_BRAND_ID,
  groupBrands, groupNetCash, slotsForNetCash, unlockedSlots, checkFounding,
  brandAdminWeekly, groupCoordinationWeekly, brandHomeCountry, hubsOfBrand,
  hubDesignatedBy, transferDenial, transferTerms, brandIdOf, advanceBrandAwareness,
  routeBrandIdIn, pairPricesFor, brandOwnPrices,
  acquisitionSlotDenial, acquiredBrandRecord, mergeDenial, mergeTerms,
} from '../models/brands.js';
import { appendBrandHistory } from '../models/brandFinance.js';
import { leaseAutoRenewSetting, leaseWillAutoRenew, leaseWarnWeeks, LEASE_AUTO_RENEW_TERMS, LEASE_AUTO_RENEW_AT_WEEKS } from '../models/leaseRenewal.js';
import {
  buildPaymentSchedule, preDeliveryTotal, signingAmount, markPaidThrough,
  committedPreDelivery, settleDuePayments,
} from '../models/orderPayments.js';
import {
  tickFuelPrice,
  clampFuelIndex,
  effectiveFuelMultiplier,
  hedgeLockedPrice,
  absoluteWeek,
  HEDGE_DURATIONS,
  FUEL_BASE_INDEX,
  settleHedgeWeek, hedgeOutcome, foldHedgeOutcome,
} from '../utils/fuel.js';
import { hedgeUnwindDollars } from '../utils/fuelImpact.js';
import {
  getAlliance,
  CODESHARE_WEEKLY_FEE_BY_TIER,
  CODESHARE_DURATION_WEEKS,
  applyAllianceEra,
} from '../data/alliances.js';
import {
  LOAN_MIN_PRINCIPAL, amortizedWeeklyPayment, outstandingBalance,
  getLoanProduct, loanProductForTerm, loanRate, borrowingCapacity,
  unencumberedOwnedFleet, isPledged, loanSecuredOn,
} from '../data/credit.js';
import { routeLaunchCost, DEPRECIATION_YEARS, valueRemaining, tailBookValue,
         marketingAwarenessGain, MARKETING_PCT_MAX, AWARENESS_FLOOR, AWARENESS_DECAY_RATE,
         campaignStrengthGain, CAMPAIGN_DECAY_RATE, shareOfVoiceFactor, setEraCostScale, getEraCostScale } from '../data/overhead.js';
import { normalizeCateringLevel } from '../data/catering.js';
import {
  normalizeCateringRef, sanitizeCateringPlan, cateringPlanSaveError, cateringPlanUsage, planRef,
} from '../data/cateringPlans.js';
import { normalizeAncillaries, defaultAncillaries, ANCILLARY_MAP } from '../data/ancillaries.js';
import { initialObjectives, initialObjectivesForState, checkObjectives, getObjective, objectiveDesc } from '../data/objectives.js';
import { eraFareIndex, eraFuelMean, ERA_FUEL_MIN_INDEX, eraRevenueScale, eraPaxScale, eraCapitalScale, eraSeedCapital, eraOverheadScale,
         isLegalEraStartYear, ERA_MIN_START_YEAR, ERA_MAX_START_YEAR,
         HORIZON_YEAR, horizonReached, pastHorizon } from '../data/era.js';
import { featureLive, ERA_FEATURE_MESSAGE } from '../data/eraFeatures.js';
import { productDenial, productFittingCost } from '../data/seatProducts.js';
import { cleanHex, normalizeAirlineCode } from '../utils/logoBranding.js';
import { sandboxStartCash, instantDeliveryOn } from '../models/sandbox.js';

// How many weeks of the compact long-term KPI series (state.statsHistory) to
// retain. 1820 weeks = 35 game years — comfortably covers the Statistics page's
// longest period filter (30 years) with headroom. Only lightweight scalar fields
// are stored per week, so even at the cap this is a small slice of the save.
const STATS_HISTORY_CAP = 1820;

// ─────────────────────────────────────────────
// AIRCRAFT STATUS AFTER A ROUTE EDIT
// ─────────────────────────────────────────────
// Adding, closing, transferring or reassigning a route re-derives the tail's
// status from the route table — 'assigned' if it flies something, 'idle' if it
// doesn't. That derivation is only valid for aircraft that are ABLE to fly.
//
// Discord (Marcasia, 2026-08-17): "Removing all flights from a grounded plane
// seems that it may have removed the technical issue on it." It did. The
// grounding countdown lives in tickPrep and only runs while
// `status === 'grounded'`, so writing 'idle' over a broken tail did not park
// it — it cancelled the AOG outright, and the aircraft could be re-crewed the
// same week. Transferring a grounded jet's flights onto a spare (the obvious
// response to a breakdown) cancelled the repair the same way.
//
// RETIRE_AIRCRAFT and SELL_AIRCRAFT already carried this guard — "a retirement
// elsewhere in the fleet must not yank another tail out of its repair bay" —
// so the invariant was understood; the route actions just never applied it.
// `extra` still lands either way: a grounded tail that takes a route has still
// stopped being a reserve, it just hasn't stopped being broken.
function withRouteStatus(a, next, extra = {}) {
  return (a.status === 'retired' || isOutOfService(a))
    ? { ...a, ...extra }
    : { ...a, ...extra, status: next };
}

// ─────────────────────────────────────────────
// RUNWAY ON AN EQUIPMENT CHANGE
// ─────────────────────────────────────────────
// ADD_ROUTE meets the runway rule through checkRouteRestrictions, but
// reassignCompatibility only re-ran that check when the new type's CATEGORY
// differed — so an A320neo route into SNA (5,700 ft) moved onto an A321neo
// (5,950 ft) unchallenged (Discord, Barca 2026-10-17; ported from Headwinds).
// Every stop of the route is checked against the new type, and the refusal
// names the runway rather than "Not permitted".
//
// Grandfathering: routes opened before the runway rule exist and keep flying
// (airportRestrictions.js). A tail that needs no more runway than the one
// already on the route is let through, or a like-for-like renewal of such a
// route would be refused.
function runwayRefusal(route, toType, fromType) {
  // Code-F stands (demand model v4 games; airportRestrictions.js). The rule
  // exists from a v4 game's first week, so there is nothing to grandfather.
  const noStand = standShortfall(routeStops(route), toType);
  if (noStand) return `No code-F stand at ${noStand}: the ${toType.name} spans more than 65 m `
    + 'and can only use airports built for it';
  const short = runwayShortfall(routeStops(route), toType);
  if (!short) return null;
  if (fromType?.runwayFt && toType.runwayFt <= fromType.runwayFt) return null;
  return `Runway too short at ${short.code}: the ${toType.name} needs `
    + `${short.needFt.toLocaleString()} ft, ${short.code} has ${short.haveFt.toLocaleString()} ft`;
}

// ─────────────────────────────────────────────
// ROUTE TRANSFER (Fleet: move every route from one tail to another)
// ─────────────────────────────────────────────
// Returns { ok:true } or { ok:false, reason }. Shared by the TRANSFER_ROUTES
// reducer and the Fleet UI, so the tail picker can filter compatible aircraft
// and explain why an aircraft is greyed out. Frequencies don't change, so gate
// and slot budgets are unaffected; the network moves wholesale, so the usual
// connectivity rule is waived.
export function transferCompatibility(state, fromAircraftId, toAircraftId) {
  if (fromAircraftId === toAircraftId) return { ok: false, reason: 'Same aircraft' };
  const from     = state.fleet.find(a => a.id === fromAircraftId);
  const to       = state.fleet.find(a => a.id === toAircraftId);
  const fromType = from ? getAircraftType(from.typeId) : null;
  const toType   = to   ? getAircraftType(to.typeId)   : null;
  if (!from || !to || !fromType || !toType) return { ok: false, reason: 'Aircraft not found' };

  const all = routesCommittedTo(fromAircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? []);
  const paxRoutes   = all.filter(r => !(state.cargoRoutes ?? []).some(c => c.id === r.id));
  const cargoRoutes = all.filter(r =>  (state.cargoRoutes ?? []).some(c => c.id === r.id));
  if (all.length === 0) return { ok: false, reason: 'No routes to transfer' };
  // Reserve covers are engine-managed temporary assignments — the routes
  // belong to the broken tail and go home when it returns. Not transferable,
  // in either direction: a route this tail is FLYING as a cover, and a route of
  // its own that a reserve is currently covering, both stay put.
  if (all.some(r => r.coverForAircraftId)) return { ok: false, reason: 'Covering for an out-of-service aircraft' };

  // Target must be an open tail — a swap, not a merge onto a working aircraft.
  // "Open" means nothing is committed to it, including a network of its own
  // that a reserve happens to be covering right now.
  if (routesCommittedTo(toAircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? []).length > 0) {
    return { ok: false, reason: 'Already flying routes' };
  }

  // Pax routes need a passenger aircraft; cargo routes need a freighter.
  if (paxRoutes.length   > 0 && toType.freighter)  return { ok: false, reason: 'Freighter — passenger routes need a passenger aircraft' };
  if (cargoRoutes.length > 0 && !toType.freighter) return { ok: false, reason: 'Cargo routes need a freighter' };

  // Range: every leg of every route must be within the new tail's reach.
  const range = effectiveRangeKm(to, toType);
  for (const r of all) {
    if (routeMaxLegKm(r) > range) return { ok: false, reason: `Out of range: ${r.origin}–${r.destination}` };
  }
  for (const r of all) {
    const why = runwayRefusal(r, toType, fromType);
    if (why) return { ok: false, reason: why };
  }

  // Regulatory restrictions re-checked per leg with the NEW aircraft type —
  // category rules AND runway-length requirements can differ between types
  // (pair frequencies are unchanged, so totals stay as already approved).
  if (toType.id !== fromType.id) {
    const allOps = [...state.routes, ...(state.cargoRoutes ?? []), ...activeCharterOps(state.charters ?? [])];
    for (const r of all) {
      for (const l of routeLegs(r)) {
        const pk = routePairKey(l.from, l.to);
        const pairFreq = allOps.reduce((s, o) =>
          routeLegs(o).some(ol => routePairKey(ol.from, ol.to) === pk) ? s + (o.weeklyFrequency ?? 0) : s, 0);
        if (checkRouteRestrictions(l.from, l.to, routeDistanceKm(l.from, l.to), pairFreq,
              freighterBodyClass(toType), { routes: allOps, excludeKey: pk, aircraftType: toType }))
          return { ok: false, reason: `Not permitted at ${l.from}–${l.to}` };
      }
    }
  }

  // Block hours on the new type — per-month peak, so counter-seasonal routes
  // that never overlap can share the budget (mirrors ADD_ROUTE).
  const peakFor = (type) => Math.max(...Array.from({ length: 12 }, (_, i) => i + 1).map(m => all
    .filter(r => isRouteActive(r, m))
    .reduce((s, r) => s + routeBlockHours(r, type, r.weeklyFrequency), 0)));
  const peakBlockHrs = peakFor(toType);
  // Grandfather rule (the 100h cap of newer games can sit BELOW a schedule that
  // is legally flying, e.g. one inherited in an acquisition): a transfer that
  // doesn't increase the hours already being flown — onto an equal-or-faster
  // type — is always allowed. Only a transfer that would GROW the schedule's
  // hours must fit under the game's cap. (Mirrors Headwinds.)
  if (peakBlockHrs > maxWeeklyBlockHoursFor(state) && peakBlockHrs > peakFor(fromType))
    return { ok: false, reason: 'Too slow — exceeds weekly block hours' };

  return { ok: true };
}

// ─────────────────────────────────────────────
// SINGLE-ROUTE REASSIGN (move one route to another tail)
// ─────────────────────────────────────────────
// TRANSFER_ROUTES moves a tail's WHOLE network onto an idle aircraft. There was
// no way to move one route, so up-gauging a single hot pair meant closing it and
// opening it again — which charges the launch cost a second time and drops the
// pair back to week 0 of its 16-week maturity ramp. Swapping equipment on a route
// is routine in a real airline; here it was punished, so players either avoided
// it or discovered the ramp reset after the fact.
//
// Differs from transferCompatibility in two ways that matter: the TARGET may
// already be flying (that is the point — put the route on a tail with spare
// hours), so its existing schedule counts toward the block-hour budget; and only
// this route's legs are range- and restriction-checked.
export function reassignCompatibility(state, routeId, toAircraftId) {
  const paxRoutes   = state.routes ?? [];
  const cargoRoutes = state.cargoRoutes ?? [];
  const route = paxRoutes.find(r => r.id === routeId) ?? cargoRoutes.find(r => r.id === routeId);
  if (!route) return { ok: false, reason: 'Route not found' };
  if (route.aircraftId === toAircraftId) return { ok: false, reason: 'Already on this aircraft' };

  const to     = state.fleet.find(a => a.id === toAircraftId);
  const toType = to ? getAircraftType(to.typeId) : null;
  if (!to || !toType) return { ok: false, reason: 'Aircraft not found' };
  if (to.status === 'retired') return { ok: false, reason: 'Retired' };
  if (isOutOfService(to)) return { ok: false, reason: 'Out of service' };

  // Reserve covers are engine-managed: the route belongs to the broken tail and
  // goes home when it returns. Moving it by hand would strand the marker.
  if (route.coverForAircraftId) return { ok: false, reason: 'Covering for an out-of-service aircraft' };

  const isCargo = cargoRoutes.some(r => r.id === routeId);
  if (isCargo && !toType.freighter)  return { ok: false, reason: 'Cargo routes need a freighter' };
  if (!isCargo && toType.freighter)  return { ok: false, reason: 'Freighter — passenger routes need a passenger aircraft' };

  if (routeMaxLegKm(route) > effectiveRangeKm(to, toType)) {
    return { ok: false, reason: `Out of range: ${route.origin}–${route.destination}` };
  }

  const from     = state.fleet.find(a => a.id === route.aircraftId);
  const fromType = from ? getAircraftType(from.typeId) : null;
  const runwayWhy = runwayRefusal(route, toType, fromType);
  if (runwayWhy) return { ok: false, reason: runwayWhy };

  // Regulatory restrictions re-checked with the NEW aircraft's category. Pair
  // frequencies do not change, so the totals are the ones already approved.
  if (!fromType || toType.category !== fromType.category) {
    const allOps = [...paxRoutes, ...cargoRoutes, ...activeCharterOps(state.charters ?? [])];
    for (const l of routeLegs(route)) {
      const pk = routePairKey(l.from, l.to);
      const pairFreq = allOps.reduce((s, o) =>
        routeLegs(o).some(ol => routePairKey(ol.from, ol.to) === pk) ? s + (o.weeklyFrequency ?? 0) : s, 0);
      if (checkRouteRestrictions(l.from, l.to, routeDistanceKm(l.from, l.to), pairFreq,
            freighterBodyClass(toType), { routes: allOps, excludeKey: pk, aircraftType: toType }))
        return { ok: false, reason: `Not permitted at ${l.from}–${l.to}` };
    }
  }

  // Block hours: this route ON TOP of whatever the target already flies, at the
  // per-month peak so counter-seasonal routes that never overlap can share.
  const targetRoutes = routesCommittedTo(toAircraftId, paxRoutes, cargoRoutes, state.charters ?? []);
  const withRoute    = [...targetRoutes, route];
  const months12     = Array.from({ length: 12 }, (_, i) => i + 1);
  const peakOf = (list) => Math.max(...months12.map(m => list
    .filter(r => isRouteActive(r, m))
    .reduce((s, r) => s + routeBlockHours(r, toType, r.weeklyFrequency), 0)));
  const peak = peakOf(withRoute);
  if (peak > maxWeeklyBlockHoursFor(state)) {
    return { ok: false, reason: 'No spare block hours on that aircraft' };
  }

  return { ok: true };
}

// ─────────────────────────────────────────────
// FLEET RENEWAL (an order that replaces an ageing tail on delivery)
// ─────────────────────────────────────────────
// Re-equipping the same routes with newer metal was always possible by hand:
// order, wait for delivery, TRANSFER_ROUTES, then sell or hand back the old
// tail. Done eighty times over it is a chore, not a decision (Discord,
// 2026-10-16), so an order can now name the tail it replaces and the engine
// runs that exact sequence when the aircraft arrives — the TRANSFER_ROUTES
// fold, then the SELL_AIRCRAFT / RETIRE_AIRCRAFT fold. No new rules: every
// guard is the one a player clicking through by hand would meet.
//
//   order.replacesAircraftId / replacesName / replaceDisposal   (on the queue)
//   aircraft.replacing = { aircraftId, name, disposal, waiting? } (delivered,
//                                                    swap not yet done)
// Both are absent on anything that is not replacing something, so a game
// that never uses the feature delivers byte-for-byte as before.
export const REPLACE_DISPOSALS = ['dispose', 'keep'];
const replaceDisposalOf = (d) => (d === 'keep' ? 'keep' : 'dispose');

// The tail an order will become, close enough for the swap checks: its type,
// the range modifier its wingtips bring, and its cabin (density moves range).
function tailFromOrder(order) {
  return {
    id: `order:${order.id}`, typeId: order.typeId, name: order.name, status: 'idle',
    ownershipType: order.ownershipType, rangeMod: order.rangeMod ?? 1.0,
    ...(order.config ? { config: order.config } : {}),
  };
}

// Routes as they will stand once any reserve cover involving this tail ends:
// its own routes home, anything it is covering handed back. A cover is a
// temporary arrangement, so a replacement is judged against the permanent
// network — and the delivery-time swap waits for the cover to end.
function withCoversHome(state, aircraftId) {
  const home = (list) => (list ?? []).map(r => {
    if (r.coverForAircraftId === aircraftId) return { ...r, aircraftId, coverForAircraftId: null };
    if (r.aircraftId === aircraftId && r.coverForAircraftId) {
      return { ...r, aircraftId: r.coverForAircraftId, coverForAircraftId: null };
    }
    return r;
  });
  return { ...state, routes: home(state.routes), cargoRoutes: home(state.cargoRoutes) };
}

/**
 * Can this order replace this tail? { ok, reason?, idle? } — `idle` when the
 * tail flies nothing and replacing it simply means disposing of it. Shared by
 * the reducer and every picker, so a greyed-out row and a refused action
 * always give the same reason. Charters are left out: a contract is
 * temporary, and the swap waits for it to finish.
 */
export function replacementCompatibility(state, order, aircraftId) {
  if (!order) return { ok: false, reason: 'Order not found' };
  const old = (state.fleet ?? []).find(a => a.id === aircraftId);
  if (!old || old.status === 'retired') return { ok: false, reason: 'No longer in your fleet' };
  const byOrder = (state.pendingOrders ?? []).find(o => o.id !== order.id && o.replacesAircraftId === aircraftId);
  const byTail  = (state.fleet ?? []).find(a => a.replacing?.aircraftId === aircraftId);
  const taken   = byOrder ?? byTail;
  if (taken) return { ok: false, reason: `Already being replaced by ${taken.name}` };
  const hypo  = tailFromOrder(order);
  const probe = withCoversHome({
    ...state,
    fleet:    [...(state.fleet ?? []), hypo],
    charters: (state.charters ?? []).filter(c => c.aircraftId !== aircraftId),
  }, aircraftId);
  const c = transferCompatibility(probe, aircraftId, hypo.id);
  if (c.ok) return c;
  if (c.reason === 'No routes to transfer') return { ok: true, idle: true };
  return c;
}

/**
 * Replace a whole type from the order queue (Discord, The Dragon Overlord,
 * 2026-11-07: "someone who orders hundreds of aircraft"). Every order of
 * `orderTypeId` not yet replacing anything is paired with a tail of
 * `fromTypeId` no order or delivery has claimed — soonest delivery with the
 * oldest tail, as the order form does — and each pair must pass
 * replacementCompatibility, the one-tail picker's own check. A tail no
 * remaining order can take over is skipped, never forced.
 *
 * The preview and SET_TYPE_REPLACEMENT both call this, so what the picker
 * promises is exactly what gets tagged.
 * Returns { pairs: [{ orderId, aircraftId }], orders, tails, unfit } —
 * `orders` / `tails` are the untagged orders and unclaimed tails considered,
 * `unfit` the tails no order of the type could take over.
 */
export function planTypeReplacement(state, orderTypeId, fromTypeId) {
  const empty = { pairs: [], orders: 0, tails: 0, unfit: 0 };
  if (!orderTypeId || !fromTypeId) return empty;
  const pending = state.pendingOrders ?? [];
  const fleet   = state.fleet ?? [];
  const orders = pending
    .filter(o => o.typeId === orderTypeId && !o.replacesAircraftId)
    .sort((a, b) => (a.deliverAbsWeek ?? 0) - (b.deliverAbsWeek ?? 0) || String(a.id).localeCompare(String(b.id)));
  const claimed = new Set([
    ...pending.map(o => o.replacesAircraftId).filter(Boolean),
    ...fleet.map(a => a.replacing?.aircraftId).filter(Boolean),
  ]);
  const tails = fleet
    .filter(a => a.typeId === fromTypeId && a.status !== 'retired' && !claimed.has(a.id))
    .sort((a, b) => (b.ageWeeks ?? 0) - (a.ageWeeks ?? 0) || String(a.name).localeCompare(String(b.name)));
  if (orders.length === 0 || tails.length === 0) return { ...empty, orders: orders.length, tails: tails.length };

  // Orders of one type differ only in what the swap check reads — wingtips,
  // cabin, ownership — so the answer is cached per spec × tail. None of the
  // tails is claimed in `state`, so no pair's answer depends on another's.
  const specOf = (o) => `${o.ownershipType}|${o.rangeMod ?? 1}|${o.config ? JSON.stringify(o.config) : ''}`;
  const cache = new Map();
  const fits = (o, a) => {
    const k = `${specOf(o)}#${a.id}`;
    let ok = cache.get(k);
    if (ok === undefined) { ok = replacementCompatibility(state, o, a.id).ok; cache.set(k, ok); }
    return ok;
  };
  const used = new Set();
  const pairs = [];
  for (const o of orders) {
    if (used.size === tails.length) break;
    const a = tails.find(t => !used.has(t.id) && fits(o, t));
    if (!a) continue;
    used.add(a.id);
    pairs.push({ orderId: o.id, aircraftId: a.id });
  }
  // A tail is unfit when no order spec on the type can take it at all.
  const specs = [...new Map(orders.map(o => [specOf(o), o])).values()];
  const unfit = tails.filter(a => !specs.some(o => fits(o, a))).length;
  return { pairs, orders: orders.length, tails: tails.length, unfit };
}

/** Why the swap must wait this week, or null. Every reason is temporary. */
export function replacementWait(state, oldTail) {
  if (!oldTail) return null;
  const id = oldTail.id;
  // A tail in the shop does NOT hold up its replacement (port of Headwinds
  // b75a305; Discord, Kat the Fox, 2026-11-12: "this is not reserve, this is a
  // replacement"). The new aircraft takes over the routes the week it arrives —
  // any reserve cover on them ends — and the old one leaves from the shop. The
  // waits left are commitments the old tail is flying for someone else: a
  // reserve out covering a broken aircraft (whose routes would be grounded),
  // or a charter contract. Both end within weeks and the swap follows.
  const ops = [...(state.routes ?? []), ...(state.cargoRoutes ?? [])];
  if (ops.some(r => r.aircraftId === id && r.coverForAircraftId)) return `${oldTail.name} is covering for another aircraft`;
  if (activeCharterOps(state.charters ?? []).some(c => c.aircraftId === id)) return `${oldTail.name} is flying a charter`;
  return null;
}

// End every reserve cover on the routes a replaced tail owns: they come home to
// it so TRANSFER_ROUTES can hand them to the new tail. A reserve left flying
// nothing goes back to standing by (its base is kept).
function endCoversFor(state, aircraftId) {
  const freed = new Set();
  const home = (list) => (list ?? []).map(r => {
    if (r.coverForAircraftId !== aircraftId) return r;
    freed.add(r.aircraftId);
    return { ...r, aircraftId, coverForAircraftId: null };
  });
  const routes = home(state.routes);
  const cargoRoutes = home(state.cargoRoutes);
  if (freed.size === 0) return state;
  const flying = new Set([...routes, ...cargoRoutes].map(r => r.aircraftId));
  return {
    ...state, routes, cargoRoutes,
    fleet: state.fleet.map(a => (freed.has(a.id) && !flying.has(a.id)) ? withRouteStatus(a, 'idle') : a),
  };
}

// ─────────────────────────────────────────────
// RESERVE COVER SETTLEMENT (on sell / retire)
// ─────────────────────────────────────────────
// Removing an aircraft that is part of a live cover must not delete routes or
// strand markers:
//   - removing the COVERING reserve → its covered routes go home to the
//     original first (still out of service, so they simply idle);
//   - removing the covered ORIGINAL → the cover becomes a permanent transfer
//     (markers cleared, the ex-reserve keeps the routes and loses its base).
// Returns { routes, cargoRoutes, fleet } with covers settled; the caller then
// applies its normal removal logic.
function settleCoversForRemoval(state, aircraftId) {
  const settle = (list) => list.map(r => {
    if (r.coverForAircraftId === aircraftId) {
      return { ...r, coverForAircraftId: null };          // permanent transfer to the reserve
    }
    if (r.aircraftId === aircraftId && r.coverForAircraftId) {
      return { ...r, aircraftId: r.coverForAircraftId, coverForAircraftId: null };  // hand back
    }
    return r;
  });
  const hadCoverFor = [...state.routes, ...(state.cargoRoutes ?? [])]
    .some(r => r.coverForAircraftId === aircraftId);
  const fleet = hadCoverFor
    ? state.fleet.map(a => {
        const covering = [...state.routes, ...(state.cargoRoutes ?? [])]
          .some(r => r.coverForAircraftId === aircraftId && r.aircraftId === a.id);
        return covering ? { ...a, reserveBase: null } : a;
      })
    : state.fleet;
  return { routes: settle(state.routes), cargoRoutes: settle(state.cargoRoutes ?? []), fleet };
}

// Weekly movements one route puts through `code` for each unit of frequency.
// An endpoint is one movement per cycle; a stop in the MIDDLE of a rotation is
// an arrival and a departure, so it is two. Every slot check in this file —
// passenger and freight, guard and reducer — counts through this, which is how
// a tag route stopped being invisible at the airports it actually touches: the old `r.origin === code || r.destination
// === code` arithmetic read MCI–JFK–ORY as if JFK were not on it, so the
// frequency stepper would happily push a rotation through a gate that had no
// slots left, and a plain JFK route could be opened on top of slots the
// rotation was already using. ADD_TAG_ROUTE has always counted incidents;
// this makes the other two agree with it.
export function slotIncidentsAt(route, code) {
  return routeLegs(route).reduce(
    (n, l) => n + (l.from === code ? 1 : 0) + (l.to === code ? 1 : 0), 0);
}

// Peak weekly slot usage at `code` across `months`, with `freqOf` supplying the
// frequency to charge each route (so a proposed change can be priced in place).
//
// Which routes touch `code` (and how often) does not depend on the month, so it
// is worked out once, not twelve times: this sits under every frequency guard
// call, and the bulk-frequency plan makes thousands of them (Routes ▸ Bulk
// Frequency, Discord 2026-10-16). Same routes, same order, same sums.
export function peakSlotsUsedAt(routes, code, months, freqOf = (r) => r.weeklyFrequency ?? 0) {
  const here = [];
  for (const r of routes ?? []) {
    const n = slotIncidentsAt(r, code);
    if (n !== 0) here.push([r, n]);
  }
  return Math.max(0, ...months.map(m => here
    .filter(([r]) => isRouteActive(r, m))
    .reduce((s, [r, n]) => s + n * (freqOf(r) ?? 0), 0)));
}

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/**
 * Why ADD_CARGO_ROUTE would refuse this launch — or null if it would accept.
 * One source of truth for the reducer AND the cargo planner's button: the
 * planner used to re-derive a subset of these checks and skipped the airport
 * rules (runway length, perimeter, curfews), so the button looked live and the
 * click did nothing (Bazooka, Discord 2026-09-29).
 *
 * Launch cost is included only when the launch opens a NEW route (adding
 * frequency to the same freighter's existing lane costs nothing).
 *
 * @returns {{ code: string, reason: string } | null}
 */
export function cargoRouteDenial(state, { origin, destination, aircraftId, weeklyFrequency: rawFreq }) {
  const deny = (code, reason) => ({ code, reason });
  const aircraft = (state.fleet ?? []).find(a => a.id === aircraftId);
  const type     = aircraft ? getAircraftType(aircraft.typeId) : null;
  if (!aircraft || !type) return deny('aircraft', 'That freighter is no longer in your fleet.');
  if (!type.freighter) return deny('aircraft', 'Cargo routes need a dedicated freighter.');
  if (origin === destination || isSameLocation(getAirport(origin), getAirport(destination)))
    return deny('same', 'Origin and destination are the same place.');

  const weeklyFrequency = Math.max(1, Math.round(Number(rawFreq) || 0));
  const dist = routeDistanceKm(origin, destination);

  const reach = effectiveRangeKm(aircraft, type);
  if (dist > reach)
    return deny('range', `${aircraft.name} reaches ${Math.round(reach).toLocaleString()} km — this lane is ${Math.round(dist).toLocaleString()} km.`);

  const pairKey = [origin, destination].sort().join('-');
  const allOps  = [...(state.routes ?? []), ...(state.cargoRoutes ?? [])];
  const existingPairFreq = allOps
    .filter(r => [r.origin, r.destination].sort().join('-') === pairKey)
    .reduce((s, r) => s + r.weeklyFrequency, 0);
  const reg = checkRouteRestrictions(origin, destination, dist, existingPairFreq + weeklyFrequency,
    freighterBodyClass(type), { routes: allOps, excludeKey: pairKey, aircraftType: type });
  if (reg) return deny('restriction', reg.reason);

  const committed = routesCommittedTo(aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? []);
  const existingBlockHrs = committed.reduce((sum, r) => sum + routeBlockHours(r, type, r.weeklyFrequency), 0);
  if (existingBlockHrs + weeklyBlockHours(dist, weeklyFrequency, type) > maxWeeklyBlockHoursFor(state))
    return deny('hours', `${aircraft.name} doesn't have ${weeklyFrequency} more round trips of block hours this week.`);

  if (committed.length > 0) {
    const served = new Set(committed.flatMap(r => [r.origin, r.destination]));
    if (!served.has(origin) && !served.has(destination))
      return deny('network', `${aircraft.name} already flies elsewhere — a busy freighter can only add lanes from airports it serves.`);
  }

  const gates = state.gates ?? {};
  const noGate = [origin, destination].filter(c => !(gates[c] > 0));
  if (noGate.length) return deny('gate', `No gate at ${noGate.join(' & ')}.`);
  const noSlot = [origin, destination].filter(c =>
    slotsUsedAt(allOps, c) + weeklyFrequency > gates[c] * SLOTS_PER_GATE);
  if (noSlot.length) return deny('slots', `Not enough free slots at ${noSlot.join(' & ')}.`);

  const consolidates = (state.cargoRoutes ?? []).some(r => r.aircraftId === aircraftId
    && ((r.origin === origin && r.destination === destination)
     || (r.origin === destination && r.destination === origin)));
  if (!consolidates && state.cash < routeLaunchCost(dist))
    return deny('cash', 'Not enough cash for the launch cost.');
  return null;
}

// Year-round slot usage at `code` — the freight guards' reading. A cargo lane
// never goes dormant, so it must fit in the BUSIEST month, which is a peak and
// not a sum: two counter-seasonal passenger routes that never coexist used to
// be charged twice over, and the freight guard refused lanes the passenger
// guard was happily opening at the same airport.
export function slotsUsedAt(ops, code, freqOf = (r) => r.weeklyFrequency ?? 0) {
  return peakSlotsUsedAt(ops, code, ALL_MONTHS, freqOf);
}

// The raw routes array a hydrated one was built from: lets a screen tell "a
// fare changed" (same raw routes) from "the network changed".
const RAW_OF_HYDRATED = new WeakMap();
export function rawRoutesOf(hydratedRoutesArray) {
  return RAW_OF_HYDRATED.get(hydratedRoutesArray) ?? hydratedRoutesArray;
}

// slotsUsedAt for EVERY airport at once: Map(code → the same number
// slotsUsedAt(ops, code) returns). A screen listing many airports (the Gates
// tab, the alliance slot pool) used to call slotsUsedAt per airport — each a
// 12-month walk of every route — and the gate list did it inside its sort
// comparator, ~2 s of render at 450 routes / 200 gate airports (Discord, Barca,
// 2026-10-16). This is one walk. Remembered per ops array, which callers
// should pass as a stable array (slotUsageFor below) to get the cache.
const SLOT_USAGE_MEMO = new WeakMap();
export function slotUsageByAirport(ops) {
  const list = ops ?? [];
  const hit = SLOT_USAGE_MEMO.get(list);
  if (hit) return hit;
  const peak = new Map();
  for (const m of ALL_MONTHS) {
    const month = new Map();
    for (const r of list) {
      if (!isRouteActive(r, m)) continue;
      const f = r.weeklyFrequency ?? 0;
      for (const l of routeLegs(r)) {
        month.set(l.from, (month.get(l.from) ?? 0) + f);
        month.set(l.to,   (month.get(l.to)   ?? 0) + f);
      }
    }
    for (const [code, n] of month) if (n > (peak.get(code) ?? 0)) peak.set(code, n);
  }
  SLOT_USAGE_MEMO.set(list, peak);
  return peak;
}

// The usage map for a state's passenger + freight operations together — what
// the slot guards count — built once per (routes, cargoRoutes) pair.
const SLOT_OPS_MEMO = new WeakMap();
const NO_OPS = [];
export function slotUsageFor(state) {
  // Keyed on the RAW routes (rawRoutesOf): usage reads frequencies, legs and
  // operating months, never fares, so a fare edit — a new hydrated array over
  // the same raw one — keeps the map instead of recounting every route (23 ms
  // of a Dashboard fare edit at phone speed, 488 routes; 10 Dec 2026).
  const routes = rawRoutesOf(state?.routes ?? NO_OPS), cargo = state?.cargoRoutes ?? NO_OPS;
  let byCargo = SLOT_OPS_MEMO.get(routes);
  if (!byCargo) { byCargo = new WeakMap(); SLOT_OPS_MEMO.set(routes, byCargo); }
  let ops = byCargo.get(cargo);
  if (!ops) { ops = [...routes, ...cargo]; byCargo.set(cargo, ops); }
  return slotUsageByAirport(ops);
}

// Two different questions about a city pair, deliberately NOT merged.
//
// A per-route frequency cap (SNA, LGB) counts DEPARTURES on that pair, so a
// rotation A–B–C is 6 departures on A–B and 6 on B–C — not 6 on A–C, which it
// never flies. A perimeter rule asks which MARKETS you serve, so the same
// rotation is an A–C service and its endpoints are the thing being judged.
//
// Each caller passes BOTH counts to checkRouteRestrictions — the leg count as
// `weeklyFreq` and the market total as `ctx.marketFreq` — and each rule reads
// the one it governs. Feeding a single union to both charged a rotation's
// departures to a pair it operates none on (SNA–LAS–PHX at 6 plus a SNA–PHX
// nonstop at 5 read as 11 against a 10/wk cap, freezing both routes); feeding
// only the route's own frequency to the market rules let a nonstop and a
// one-stop each take the full allowance on one shared exemption slot.

/** Weekly departures operated on the LEG `pairKey`, whatever route shape flies
 *  it. Peak across `months`; `freqOf` prices a proposed change in place. */
export function peakLegFreqOn(routes, pairKey, months, freqOf = (r) => r.weeklyFrequency ?? 0) {
  // The leg test is month-independent: run it once per route, not per month.
  const onLeg = (routes ?? []).filter(r => routeLegs(r).some(l => routePairKey(l.from, l.to) === pairKey));
  return Math.max(0, ...months.map(m => onLeg
    .filter(r => isRouteActive(r, m))
    .reduce((s, r) => s + (freqOf(r) ?? 0), 0)));
}

/** Weekly frequency on the O&D MARKET `pairKey` — every route whose own
 *  endpoints are that pair, a one-stop's through service included. */
export function peakMarketFreqOn(routes, pairKey, months, freqOf = (r) => r.weeklyFrequency ?? 0) {
  const onMarket = (routes ?? []).filter(r => routePairKey(r.origin, r.destination) === pairKey);
  return Math.max(0, ...months.map(m => onMarket
    .filter(r => isRouteActive(r, m))
    .reduce((s, r) => s + (freqOf(r) ?? 0), 0)));
}

// ─────────────────────────────────────────────
// FREQUENCY CHANGE GUARD (Routes: change one route's weekly frequency)
// ─────────────────────────────────────────────
// Returns null if `newFreq` is allowed for the route, else a short player-facing
// reason. Shared by the UPDATE_FREQUENCY reducer and the Route detail UI, so the
// −/+ stepper enables/disables and explains exactly what the engine enforces.
// Reductions only free capacity → always allowed. Increases mirror ADD_ROUTE's
// per-month PEAK logic (counter-seasonal routes that never share a month can
// share the aircraft/gate budget) plus the regulatory perimeter/cap check.
export function frequencyChangeBlockReason(state, routeId, newFreq) {
  const route = state.routes.find(r => r.id === routeId);
  if (!route) return 'Route not found';
  const target = Math.max(1, Math.round(Number(newFreq) || 0));
  if (target <= route.weeklyFrequency) return null; // reductions always allowed

  const aircraft = state.fleet.find(a => a.id === route.aircraftId);
  const type     = aircraft ? getAircraftType(aircraft.typeId) : null;
  if (!type) return null; // no aircraft/type → nothing to enforce

  const months = routeActiveMonths(route);
  const freqOf = (r) => (r.id === route.id ? target : r.weeklyFrequency);

  // Regulatory (perimeter rules, per-pair frequency caps): peak proposed weekly
  // frequency on this city-pair across the route's active months.
  //
  // A multi-stop rotation is not one city-pair — it is a chain of legs, each
  // with its own regulations, and MCI–JFK–ORY was previously judged on MCI–ORY
  // alone. Every leg is checked, and the frequency already flying that leg
  // counts whatever route shape it arrives on.
  const ownKey = routePairKey(route.origin, route.destination);
  // Every leg the route actually operates, judged on departures. excludeKey
  // stays the ROUTE's endpoint key: the perimeter rule counts routes by their
  // endpoints, so keying the exclusion on the leg made a rotation count itself
  // against its own exemption slot and refuse itself for ever.
  for (const l of routeLegs(route)) {
    const pk = routePairKey(l.from, l.to);
    const hit = checkRouteRestrictions(l.from, l.to, routeDistanceKm(l.from, l.to),
      peakLegFreqOn(state.routes, pk, months, freqOf), freighterBodyClass(type),
      { routes: state.routes, excludeKey: ownKey, aircraftType: type,
        marketFreq: peakMarketFreqOn(state.routes, pk, months, freqOf) });
    // The rule writes a full sentence naming itself and what to do about it.
    // Replacing it with "Regulatory frequency cap" sent players hunting for a
    // frequency cap on a route that is banned outright at any frequency.
    if (hit) {
      const why = hit.reason ?? 'Regulatory frequency cap on this route';
      // Which leg, on a rotation — the rule's sentence names the airport but not
      // which of three or four sectors the player has to change.
      return isMultiStop(route) ? `${l.from}–${l.to}: ${why}` : why;
    }
  }
  // The route's own O&D market, for every shape, on its OWN frequency. A
  // perimeter rule governs where the service GOES: judging a rotation on its
  // legs alone would have made a one-stop the way to fly a capped market at any
  // frequency you liked.
  const odHit = checkRouteRestrictions(route.origin, route.destination,
    routeDistanceKm(route.origin, route.destination),
    target, freighterBodyClass(type),
    { routes: state.routes, excludeKey: ownKey, aircraftType: type,
      marketFreq: peakMarketFreqOn(state.routes, ownKey, months, freqOf) });
  if (odHit) return odHit.reason ?? 'Regulatory frequency cap on this route';

  // Block-hours on this aircraft, per-month peak, with this route at the new freq.
  // Counts the tail's WHOLE committed schedule (passenger + cargo, including any
  // routes a reserve is covering for it), not just what it happens to fly today.
  const acRoutes = routesCommittedTo(route.aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? []);
  const peakOn = (t, list) => Math.max(0, ...months.map(m =>
    list.filter(r => isRouteActive(r, m)).reduce((s, r) =>
      s + routeBlockHours(r, t, freqOf(r)), 0)));
  if (peakOn(type, acRoutes) > maxWeeklyBlockHoursFor(state)) return "Aircraft's weekly block-hour limit";
  // If this route is out on COVER, the extra frequency comes home to the
  // original tail when the cover ends — so it has to fit there too.
  if (route.coverForAircraftId) {
    const orig     = state.fleet.find(a => a.id === route.coverForAircraftId);
    const origType = orig ? getAircraftType(orig.typeId) : null;
    if (origType && peakOn(origType, routesCommittedTo(orig.id, state.routes, state.cargoRoutes ?? [], state.charters ?? []))
          > maxWeeklyBlockHoursFor(state)) {
      return "Aircraft's weekly block-hour limit";
    }
  }

  // Gate slots at EVERY stop, per-month peak. Interior stops of a rotation see
  // two movements a cycle, so the stepper is refused at the airport in the
  // middle long before the endpoints notice anything.
  //
  // Freight counts here because a freighter occupies a gate exactly like a jet,
  // and the freight guards have always counted passenger flights — the traffic
  // being one-way was arbitrary, and it let the two sides of the same airline
  // book the same slot twice.
  const gates = state.gates ?? {};
  const allOpsHere = [...state.routes, ...(state.cargoRoutes ?? [])];
  for (const code of routeStops(route)) {
    if (peakSlotsUsedAt(allOpsHere, code, months, freqOf) > (gates[code] ?? 0) * SLOTS_PER_GATE) {
      return `No free gate slots at ${code}`;
    }
  }

  return null;
}

// ─────────────────────────────────────────────
// BULK FREQUENCY (Routes: change flights/wk on many routes at once)
// ─────────────────────────────────────────────
// Discord, Barca 2026-10-16: "Bulk pricing but instead it adjusts route
// frequency." The plan is computed here, once, and used by BOTH the Routes
// preview and the BULK_ADJUST_FREQUENCY reducer case, so the line that says
// "+14 flights, 3 capped by block hours" is exactly what Apply does.
//
// Every step goes through frequencyChangeBlockReason — the guard behind the
// per-route stepper and UPDATE_FREQUENCY — against the network as it stands
// AFTER the routes before it were changed, so two routes sharing a tail or an
// airport cannot each claim the same spare hours or slots.
//
//   mode 'delta'  each route ±value flights/wk (an increase that doesn't fit
//                 whole takes the largest step that does)
//   mode 'set'    each route to exactly `value` (same clamping)
//   mode 'max'    add flights until the next one is refused, one flight at a
//                 time round-robin, so a tail flying two of the routes shares
//                 its spare hours between them instead of the first taking all
//
// Reductions are never refused (the stepper's rule); nothing goes below 1/wk —
// closing a route is Close, not a frequency.
export const BULK_FREQUENCY_MODES = ['delta', 'set', 'max'];
export const MAX_ROUTE_FREQUENCY = 99;   // the per-route stepper's ceiling

// Freight routes take the same plan (Fleet ▸ "Flights/wk" on a freighter's
// routes): an id found in state.cargoRoutes is checked by the freight stepper's
// guard (cargoFrequencyChangeBlockReason) and written back to cargoRoutes —
// exactly what UPDATE_CARGO_FREQUENCY would do with it, one route at a time.
function isCargoRouteId(state, routeId) {
  return !(state.routes ?? []).some(r => r.id === routeId)
    && (state.cargoRoutes ?? []).some(r => r.id === routeId);
}

function withRouteFrequency(state, routeId, weeklyFrequency) {
  if (isCargoRouteId(state, routeId)) {
    return { ...state, cargoRoutes: state.cargoRoutes.map(r => (r.id === routeId ? { ...r, weeklyFrequency } : r)) };
  }
  return { ...state, routes: state.routes.map(r => (r.id === routeId ? { ...r, weeklyFrequency } : r)) };
}

/** The stepper guard for this route: passenger or freight. */
function routeFrequencyBlockReason(state, routeId, newFreq) {
  return isCargoRouteId(state, routeId)
    ? cargoFrequencyChangeBlockReason(state, routeId, newFreq)
    : frequencyChangeBlockReason(state, routeId, newFreq);
}

/** The highest frequency in [from, want] the guard accepts (guard is monotone in frequency). */
function highestAllowedFrequency(state, routeId, from, want) {
  if (!routeFrequencyBlockReason(state, routeId, want)) return want;
  let lo = from, hi = want - 1;          // lo is always allowed (no change)
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (routeFrequencyBlockReason(state, routeId, mid)) hi = mid - 1; else lo = mid;
  }
  return lo;
}

/**
 * @returns {{ state, plan: Array<{routeId, origin, destination, from, to, wanted, reason}>,
 *             changed: number, added: number, removed: number, capped: number }}
 *   `state` is the network with the plan applied; `reason` is why a route got
 *   less than it asked for (null when it got all of it).
 */
export function planBulkFrequency(state, routeIds, { mode = 'delta', value = 0 } = {}) {
  const m = BULK_FREQUENCY_MODES.includes(mode) ? mode : 'delta';
  const v = Math.round(Number(value) || 0);
  const ids = [...new Set((routeIds ?? []).map(String))]
    .filter(id => (state.routes ?? []).some(r => r.id === id) || (state.cargoRoutes ?? []).some(r => r.id === id));
  let s = state;
  const plan = new Map();
  for (const id of ids) {
    const r = s.routes.find(x => x.id === id) ?? (s.cargoRoutes ?? []).find(x => x.id === id);
    const from = r.weeklyFrequency ?? 1;
    const wanted = m === 'max' ? MAX_ROUTE_FREQUENCY
      : Math.max(1, Math.min(MAX_ROUTE_FREQUENCY, m === 'set' ? v : from + v));
    plan.set(id, { routeId: id, origin: r.origin, destination: r.destination, from, to: from, wanted, reason: null });
  }

  if (m === 'max') {
    // Round-robin: one flight per route per pass until nobody can take another.
    let progress = true;
    while (progress) {
      progress = false;
      for (const id of ids) {
        const e = plan.get(id);
        if (e.done || e.to >= MAX_ROUTE_FREQUENCY) { e.done = true; continue; }
        const why = routeFrequencyBlockReason(s, id, e.to + 1);
        if (why) { e.done = true; e.reason = why; continue; }
        e.to += 1;
        s = withRouteFrequency(s, id, e.to);
        progress = true;
      }
    }
    // 'max' asks for "all that fits", so every route got what it asked for:
    // what stopped it is reported as `stoppedBy`, not as a shortfall.
    for (const e of plan.values()) {
      delete e.done;
      e.wanted = e.to;
      e.stoppedBy = e.to >= MAX_ROUTE_FREQUENCY ? null : e.reason;
      e.reason = null;
    }
  } else {
    for (const id of ids) {
      const e = plan.get(id);
      let to = e.wanted;
      if (to > e.from) {
        to = highestAllowedFrequency(s, id, e.from, e.wanted);
        if (to < e.wanted) e.reason = routeFrequencyBlockReason(s, id, to + 1);
      }
      if (to !== e.from) s = withRouteFrequency(s, id, to);
      e.to = to;
    }
  }

  const list = [...plan.values()];
  let added = 0, removed = 0;
  for (const e of list) { if (e.to > e.from) added += e.to - e.from; else removed += e.from - e.to; }
  return {
    state: s,
    plan: list,
    changed: list.filter(e => e.to !== e.from).length,
    added,
    removed,
    capped: list.filter(e => e.reason).length,
  };
}

// ─────────────────────────────────────────────
// NEW ROUTE GUARD (Planner / Routes: open a passenger route)
// ─────────────────────────────────────────────
// Returns null if the proposed route would be ACCEPTED by ADD_ROUTE, else a short
// player-facing reason it would be rejected. The ADD_ROUTE reducer calls this as
// its single gate, so the engine and the UI can never disagree: every rejection
// the engine makes has a sentence attached, and any screen that opens a route can
// pre-flight the same check and answer the click with the reason instead of
// silently no-opping. (The Planner's "Open Route" button used to do exactly that when you
// hadn't leased a gate at the destination.)
//
// `action` is the ADD_ROUTE action shape:
//   { origin, destination, aircraftId, weeklyFrequency, season }
export function addRouteBlockReason(state, action) {
  const aircraft = state.fleet.find(a => a.id === action.aircraftId);
  const type     = aircraft ? getAircraftType(aircraft.typeId) : null;
  if (!aircraft || !type) return 'Aircraft not found in your fleet';
  const tail = aircraft.tailNumber || aircraft.name || type.name;
  // Freighters carry no passengers — they fly cargo routes (ADD_CARGO_ROUTE) only.
  if (type.freighter) return `${tail} is a freighter — it flies cargo routes, not passenger routes`;
  if (action.origin === action.destination) return 'Origin and destination are the same airport';
  if (isSameLocation(getAirport(action.origin), getAirport(action.destination)))
    return 'Origin and destination are the same location';

  const weeklyFrequency = Math.max(1, Math.round(Number(action.weeklyFrequency) || 0));
  const dist = routeDistanceKm(action.origin, action.destination);

  // Seasonal window: checks below run PER MONTH so a route that's dormant part of
  // the year can share an aircraft / gate slot with a counter-seasonal route.
  const newSeason = (Array.isArray(action.season?.months) && action.season.months.length > 0)
    ? { months: [...action.season.months].sort((a, b) => a - b) }
    : null;
  const newMonths = routeActiveMonths({ origin: action.origin, destination: action.destination, season: newSeason });

  // ── Range (engine/wingtip rangeMod + cabin-payload bonus) ──────────────────
  const range = effectiveRangeKm(aircraft, type);
  if (dist > range) {
    return `${tail} can't reach ${action.destination} — the lane is ${Math.round(dist).toLocaleString()} km, its range is ${Math.round(range).toLocaleString()} km`;
  }

  // ── Regulatory (perimeter rules, per-pair frequency caps, aircraft size) ───
  const pairKey = routePairKey(action.origin, action.destination);
  // Leg-counted, not endpoint-counted: a rotation stopping through this pair is
  // flying it too. Counting only routes whose ENDPOINTS matched let a capped
  // leg be flown at twice its limit — the rotation up to the cap, then a
  // nonstop on top of it, each blind to the other.
  // Departures on the leg, then this service's own frequency in its market —
  // one check per kind of count. The leg half is what stops a nonstop being
  // stacked on top of a rotation that already fills the pair's cap.
  // Departures on the leg for the caps that count departures; the O&D market
  // total for the rules that govern a market. One call, both numbers.
  const regHit = checkRouteRestrictions(action.origin, action.destination, dist,
    peakLegFreqOn(state.routes, pairKey, newMonths) + weeklyFrequency,
    freighterBodyClass(type),
    { routes: state.routes, excludeKey: pairKey, aircraftType: type,
      marketFreq: peakMarketFreqOn(state.routes, pairKey, newMonths) + weeklyFrequency });
  if (regHit) return regHit.reason ?? `Regulation blocks this route at ${weeklyFrequency} flights/wk`;

  // ── Block-hours on this airframe, per-month peak across its routes ─────────
  // blockHourFit is the shared reading: the Add Flights form calls it too, so a
  // bar that says "fits" cannot be met by a refusal here.
  const acRoutes = routesCommittedTo(action.aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? []);
  const maxBlockHrs = maxWeeklyBlockHoursFor(state);
  const fit = blockHourFit({
    aircraftId: action.aircraftId, type,
    routes: state.routes, cargoRoutes: state.cargoRoutes ?? [],
    charters: state.charters ?? [],
    months: newMonths,
    hoursPerFlight: blockTimeHours(dist, type) * 2,
    weeklyFrequency,
    capHours: maxBlockHrs,
  });
  if (!fit.fits) {
    return `${tail} has no spare flying hours — this would need ${Math.round(fit.totalHours)}h/wk against a ${maxBlockHrs}h limit`;
  }

  // ── Network connectivity: a plane that already flies can only extend its ───
  // network from an airport it already serves — no teleporting.
  if (acRoutes.length > 0) {
    const served = new Set(acRoutes.flatMap(r => routeStops(r)));
    if (!served.has(action.origin) && !served.has(action.destination)) {
      return `${tail} doesn't serve ${action.origin} or ${action.destination} — an aircraft can only add a route that touches its existing network`;
    }
  }

  // ── Gates ──────────────────────────────────────────────────────────────────
  const gates = state.gates ?? {};
  if (!(gates[action.origin] > 0))      return `You don't have a gate at ${action.origin} — lease one to fly from there`;
  if (!(gates[action.destination] > 0)) return `You don't have a gate at ${action.destination} — lease one to fly there`;

  // ── Slots (each freq unit = 1 departure/wk at each endpoint), per-month peak ─
  // Across passenger AND freight: a freighter holds a gate like anything else,
  // and the cargo guard has always counted passenger flights.
  const allOpsHere = [...state.routes, ...(state.cargoRoutes ?? [])];
  for (const code of [action.origin, action.destination]) {
    const cap  = gates[code] * SLOTS_PER_GATE;
    const used = peakSlotsUsedAt(allOpsHere, code, newMonths);
    if (used + weeklyFrequency > cap) {
      return `Not enough gate slots at ${code} — ${used}/${cap} in use and this route needs ${weeklyFrequency} more`;
    }
  }

  // ── Cash ───────────────────────────────────────────────────────────────────
  // Only for a genuinely NEW route: adding frequency to an identical existing
  // route (same aircraft, same O&D, same season) merges and charges nothing.
  const sameSeason = (r) => {
    const a = routeActiveMonths(r), b = newMonths;
    return a.length === b.length && a.every((m, i) => m === b[i]);
  };
  const merges = state.routes.some(r =>
    r.aircraftId === action.aircraftId && sameSeason(r) &&
    ((r.origin === action.origin      && r.destination === action.destination) ||
     (r.origin === action.destination && r.destination === action.origin))
  );
  if (!merges && state.cash < routeLaunchCost(dist)) {
    return `Not enough cash — opening this route costs ${formatMoney(routeLaunchCost(dist))} up front`;
  }

  return null;
}

// ─────────────────────────────────────────────
// CARGO FREQUENCY CHANGE GUARD (freight routes)
// ─────────────────────────────────────────────
// Freight sibling of frequencyChangeBlockReason. Returns null if `newFreq` is
// allowed for the cargo route, else a short player-facing reason. Mirrors the
// EXACT guards the UPDATE_CARGO_FREQUENCY reducer enforces (per-freighter
// block-hours + gate slots across passenger + cargo ops) so the freight −/+
// stepper can enable/disable and explain the ceiling instead of silently
// no-opping. On long-haul lanes a single freighter's block-hour budget caps it
// near one daily rotation — the message points players at adding a second
// freighter, which is how they scale frequency (each airframe = one more daily
// round trip), exactly as a real cargo carrier would.
export function cargoFrequencyChangeBlockReason(state, routeId, newFreq) {
  const route = (state.cargoRoutes ?? []).find(r => r.id === routeId);
  if (!route) return 'Route not found';
  const target = Math.max(1, Math.round(Number(newFreq) || 0));
  if (target <= route.weeklyFrequency) return null; // reductions always allowed

  const ac   = state.fleet.find(a => a.id === route.aircraftId);
  const type = ac ? getAircraftType(ac.typeId) : null;
  if (!type) return null; // no freighter/type → nothing to enforce

  // Block-hours on this freighter, with this route at the new freq. Counts the
  // whole committed schedule, including routes a reserve is covering for it.
  const otherBlockHrs = routesCommittedTo(route.aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? [])
    .filter(r => r.id !== route.id)
    .reduce((s, r) => s + routeBlockHours(r, type, r.weeklyFrequency), 0);
  if (otherBlockHrs + routeBlockHours(route, type, target) > maxWeeklyBlockHoursFor(state))
    return "Freighter's weekly block-hour limit — add another freighter for more frequency";

  // Gate slots at each endpoint, counted across passenger + cargo ops.
  const gates  = state.gates ?? {};
  const allOps = [...state.routes, ...(state.cargoRoutes ?? []), ...activeCharterOps(state.charters ?? [])];
  // slotsUsedAt charges a passenger rotation the two movements it makes at a
  // stop in the middle, so the freighter and the passenger guard read the same
  // airport the same way.
  const others = allOps.filter(r => r.id !== route.id);
  if (slotsUsedAt(others, route.origin)      + target > (gates[route.origin]      ?? 0) * SLOTS_PER_GATE) return `No free gate slots at ${route.origin}`;
  if (slotsUsedAt(others, route.destination) + target > (gates[route.destination] ?? 0) * SLOTS_PER_GATE) return `No free gate slots at ${route.destination}`;

  return null;
}

// ─────────────────────────────────────────────
// CHARTER CONTRACTS
// ─────────────────────────────────────────────
// Sibling of addRouteBlockReason: returns null when the contract can be signed
// with this tail, else a short player-facing reason. The Charters page shows it
// verbatim, so the board can grey out an aircraft and say WHY instead of the
// submit silently no-opping.
//
// The offer is re-derived from the board rather than trusted from the caller —
// the board is a pure function of the week (models/charterBoard.js), so an
// expired, dismissed or invented contract simply is not there.
//
// What this deliberately does NOT check is whether the contract is worth taking.
// Working that out is the feature.
//
// `board` is this week's board when the caller already has it: the Charters
// page asks once per aircraft per offer, and rebuilding the board each time was
// ~7,000 boards and ~5 s to open the page for a 1,200-aircraft airline
// (browser profile, 30 Nov 2026). It must be generateCharterBoard(state, this
// week); the reducer passes nothing and builds its own.
export function charterAcceptBlockReason(state, offerId, aircraftId, board = null) {
  const absWeek = absoluteWeek(state.year, state.week);
  const offer = (board ?? generateCharterBoard(state, absWeek)).find(o => o.id === offerId);
  if (!offer) return 'That contract is no longer on the board';

  const a = state.fleet.find(x => x.id === aircraftId);
  if (!a) return 'Aircraft not found';
  const type = getAircraftType(a.typeId);
  if (!type) return 'Aircraft not found';
  if (a.status === 'retired')  return 'That aircraft is retired';
  if (isOutOfService(a))       return 'That aircraft is out of service';

  const tail = a.name ?? a.tailNumber ?? 'That aircraft';

  if (offer.freighter && !type.freighter) return `${tail} is not a freighter — this contract moves cargo`;
  if (!offer.freighter && type.freighter) return `${tail} is a freighter — this contract moves passengers`;
  if (offer.bizjet && !type.bizjet) return `${tail} is not a business jet — this customer will fly on nothing else`;
  if (offer.seatsRequired  != null && (type.seats ?? 0) < offer.seatsRequired) {
    return `${tail} seats ${type.seats} — the contract needs ${offer.seatsRequired}`;
  }
  if (offer.tonnesRequired != null && (type.payloadTonnes ?? 0) < offer.tonnesRequired) {
    return `${tail} lifts ${type.payloadTonnes}t — the contract needs ${offer.tonnesRequired}t`;
  }
  if ((type.runwayFt ?? 0) > offer.runwayFt) {
    return `${tail} needs ${type.runwayFt.toLocaleString()}ft of runway — the tighter field on this contract has ${offer.runwayFt.toLocaleString()}ft`;
  }

  // Range is per AIRFRAME (engine/wingtip mods count), measured exactly as
  // ADD_ROUTE measures it so the board and the reducer cannot disagree.
  const range = effectiveRangeKm(a, type);
  if (offer.distanceKm > range) {
    return `${offer.origin}–${offer.destination} is ${offer.distanceKm.toLocaleString()}km — beyond ${tail}'s ${Math.round(range).toLocaleString()}km range`;
  }
  const station = aircraftStationOf(a, {
    routes: state.routes, cargoRoutes: state.cargoRoutes ?? [],
    charters: state.charters ?? [], hub: state.hub,
  });
  const ferryKm = station && station !== offer.origin ? routeDistanceKm(station, offer.origin) : 0;
  if (ferryKm > range) {
    return `${tail} cannot reach ${offer.origin} from ${station} in one leg to start the contract`;
  }

  // Block hours. The mission every week, and the ferry in the positioning week —
  // whichever is larger is what this tail must have room for, because a contract
  // it cannot position for is a contract it will breach.
  const proto = charterOpRecord(offer, a.id, { weeklyFrequency: offer.flightsPerWeek });
  const missionHrs = routeBlockHours(proto, type, offer.flightsPerWeek);
  const ferryHrs   = ferryKm > 0 ? blockTimeHours(ferryKm, type) * 2 : 0;
  const fit = blockHourFit({
    aircraftId: a.id, type,
    routes: state.routes, cargoRoutes: state.cargoRoutes ?? [],
    charters: state.charters ?? [],
    hoursPerFlight: Math.max(missionHrs, ferryHrs),
    weeklyFrequency: 1,
    ignoreSeason: true,
    capHours: maxWeeklyBlockHoursFor(state),
  });
  if (!fit.fits) {
    return `${tail} has no spare flying hours — this contract would need ${Math.round(fit.totalHours)}h/wk against a ${maxWeeklyBlockHoursFor(state)}h limit`;
  }

  // Permits at the ends you do not already serve, paid on signature.
  const served = servedAirportsOf(state);
  const permits = charterPermitFee({
    originCode: offer.origin, destCode: offer.destination,
    originServed: served.has(offer.origin), destServed: served.has(offer.destination),
  });
  if (state.cash < permits) {
    return `Permits and ground handling cost ${formatMoney(permits)} up front — not enough cash`;
  }

  // Slots, but only where you actually hold a gate. A charter into a station you
  // do not serve buys handling from an agent instead of holding a stand there
  // (locked design decision — requiring gates everywhere would confine charters
  // to the network you already fly, which is most of what makes them worth having).
  const gates  = state.gates ?? {};
  const allOps = [...state.routes, ...(state.cargoRoutes ?? []), ...activeCharterOps(state.charters ?? [])];
  for (const code of [offer.origin, offer.destination]) {
    if (!(gates[code] > 0)) continue;
    if (slotsUsedAt(allOps, code) + offer.flightsPerWeek > gates[code] * SLOTS_PER_GATE) {
      return `No free gate slots at ${code}`;
    }
  }

  // Perimeter rules and per-pair frequency caps apply to a charter exactly as
  // they apply to a schedule — a regulator counts departures, not intentions.
  const pairKey = routePairKey(offer.origin, offer.destination);
  const pairFreq = allOps
    .filter(r => routeLegs(r).some(l => routePairKey(l.from, l.to) === pairKey))
    .reduce((sum, r) => sum + (r.weeklyFrequency ?? 0), 0);
  const regHit = checkRouteRestrictions(offer.origin, offer.destination, offer.distanceKm,
    pairFreq + offer.flightsPerWeek, freighterBodyClass(type),
    { routes: allOps, excludeKey: pairKey, aircraftType: type });
  if (regHit) return regHit.reason ?? `Regulation blocks ${offer.origin}–${offer.destination}`;

  return null;
}

/**
 * Settle every running contract against the week the engine just simulated.
 *
 * The tick reports a contract as `breached` when the assigned tail could not fly
 * (AOG, heavy check, or nobody to crew it). It does not act on that, because a
 * breach moves cash, reputation and the reliability score — all reducer business.
 * This is where a contract's clock runs down, a positioning week turns into a
 * working one, and a finished contract pays off the record.
 *
 * PURE: takes the state and the report, returns what changed. That matters
 * because the forecast runs the identical tick, and anything that mutated here
 * would make a projection a prediction of a week that cannot happen.
 */
export function settleCharters(state, report) {
  const results = new Map((report?.charterResults ?? []).map(r => [r.charterId, r]));
  const charters = [];
  const completed = [];
  const breached  = [];
  let penalties = 0;
  let reliability = state.charterReliability ?? CHARTER_RELIABILITY_START;

  for (const c of state.charters ?? []) {
    // Anything already finished is dropped: a contract's life ends with its
    // outcome, and the news log is what keeps the history.
    if (c.status !== 'active' && c.status !== 'positioning') continue;

    const res = results.get(c.id);
    if (res?.breached) {
      penalties  += c.breachPenalty ?? 0;
      reliability = applyReliability(reliability, CHARTER_RELIABILITY_ON_BREACH);
      breached.push({ ...c, status: 'breached', breachReason: res.reason ?? 'unflyable' });
      continue;
    }

    // A positioning week buys no term — the tail ferried out, it did not work.
    if (c.status === 'positioning') {
      const left = (c.positioningWeeksRemaining ?? 1) - 1;
      charters.push(left > 0
        ? { ...c, positioningWeeksRemaining: left }
        : { ...c, positioningWeeksRemaining: 0, status: 'active' });
      continue;
    }

    const left = (c.weeksRemaining ?? 1) - 1;
    if (left > 0) { charters.push({ ...c, weeksRemaining: left }); continue; }
    reliability = applyReliability(reliability, CHARTER_RELIABILITY_ON_COMPLETE);
    completed.push({ ...c, weeksRemaining: 0, status: 'complete' });
  }

  return { charters, completed, breached, penalties, reliability };
}

/**
 * The route-shaped record a charter contributes to block hours and slot counts.
 * Kept in one place so the guard's preview and the accepted contract are the
 * same object shape — a preview that models it differently is a bug waiting to
 * be filed.
 */
export function charterOpRecord(offer, aircraftId, extra = {}) {
  return {
    id: `charter-op-${offer.id}`,
    charter: true,
    origin: offer.origin,
    destination: offer.destination,
    stops: [offer.origin, offer.destination],
    aircraftId,
    weeklyFrequency: offer.flightsPerWeek,
    ...extra,
  };
}

// ─────────────────────────────────────────────
// STATE SHAPE
// ─────────────────────────────────────────────

// Founders' equity for a classic (2026) start. Was $15M from the July 2026
// rebalance until Sept 2026, when it came back down to the $10M the site
// always advertised. The figure an existing save actually started on lives in
// state.paidInCapital (LEGACY_STARTING_CASH for saves made before the field
// existed) so old balance sheets keep reconciling.
const STARTING_CASH = 10_000_000;
const LEGACY_STARTING_CASH = 15_000_000;

/**
 * The launch toast for a randomized-demand world: how the player's own hub
 * rolled, the headline booms and busts, and every mega-tier change.
 */
function demandWorldToasts(world, hub) {
  const sum = summarizeDemandWorld(world);
  if (!sum) return [];
  const pct = (n) => `${n > 0 ? '+' : ''}${n}%`;
  const hubPct = Math.round((demandFactor(hub) - 1) * 100);
  const parts = [`Your home market, ${hub}, rolled ${pct(hubPct)}.`];
  if (sum.booms.length) parts.push(`Booming: ${sum.booms.map(b => `${b.code} ${pct(b.pct)}`).join(', ')}.`);
  if (sum.busts.length) parts.push(`Slumping: ${sum.busts.map(b => `${b.code} ${pct(b.pct)}`).join(', ')}.`);
  if (sum.promotedToMega.length) parts.push(`New mega airports: ${sum.promotedToMega.join(', ')}.`);
  if (sum.demotedFromMega.length) parts.push(`No longer mega: ${sum.demotedFromMega.join(', ')}.`);
  return [{
    type: 'info',
    title: `🎲 Randomized world #${world.seed}`,
    message: parts.join(' ') + ' Every airport\'s roll is on its Airports page.',
    duration: 20000,
  }];
}

function freshState() {
  return {
    // Every route in this game is opened under the payload-range model (2026-10-17);
    // a save without this flag is migrated by grandfatherRouteRanges on load.
    payloadRangeV2: true,
    airlineName: '',
    logoId: 'horizon',
    logoColor: '#f5a623',
    customLogo: null,   // data URL of a user-uploaded logo (overrides logoId when set)
    // logoBg (tile colour, hex) and airlineCode (QF, UA …) are absent until
    // chosen: absent = the default dark tile / a code derived from the name.
    // Left off the fresh state so a game that never sets them is byte-for-byte
    // what it was (the golden masters hash the whole state).
    hub: '',
    homeCountry: '',  // ISO country code of starting hub — hubs restricted to this country
    brands: reconcileBrands(null),  // airlines in the group — models/brands.js (subsidiaries)
    cash: STARTING_CASH,
    paidInCapital: STARTING_CASH,  // founders' equity this airline started on (era games: scaled)
    activeEvents:  [],    // currently active random events
    showDebrief:   false, // show weekly debrief modal
    pendingToasts: [],    // toast configs waiting to be shown
    week: 1,
    year: 1,
    fleet: [],         // { id, typeId, name, status, ageWeeks, config, ownershipType, fuelMod, rangeMod, maintMod, engineId, engineLabel, hasWingtips }
    pendingOrders: [], // { id, typeId, ownershipType, name, engineId, engineLabel, hasWingtips, fuelMod, rangeMod, maintMod, deliverAbsWeek, totalPrice }
    newsLog: [],       // { id, absWeek, year, week, category, kind, subject, icon, tier, data } — the News tab's archive (see models/newsLog.js)
    routes: [],      // { id, origin, destination, stops:[origin,...,destination], aircraftId, weeklyFrequency, hub } — price lives in routePricing; stops carries intermediate tag-flight airports (single-leg routes have stops=[origin,destination])
    routePricing: {},// { [pairKey]: { economy, premiumEconomy, businessClass, firstClass } } — one price set per O&D pair
    routeCatering: {},// { [pairKey]: cateringLevel } — one catering level per O&D pair
    cargoRoutes: [], // { id, origin, destination, aircraftId, yieldPrice ($/tonne-km), weeklyFrequency, weeksOpen, hub, cargo:true }
    // Charter contracts. Route-SHAPED (origin/destination/aircraftId/weeklyFrequency)
    // so they cost block hours through routesCommittedTo, but deliberately kept out
    // of `routes`/`cargoRoutes`: a contract is not a market participant.
    charters: [],          // see docs/charter-design.md for the record shape
    charterDismissed: [],  // offer ids the player has waved away (pruned as slots refresh)
    charterReliability: CHARTER_RELIABILITY_START,  // 0-100 delivery record; gates board size and fee quality
    gates:             {},    // { [airportCode]: gateCount } — each gate = 50 slots/wk
    hubs:              {},    // { [airportCode]: { tier: 0|1|2|3, tierSince } } — 0 = focus city
    hubConstruction:   {},    // { [airportCode]: { targetTier, weeksLeft, capex } } — upgrades in progress
    hubThroughput:     {},    // { [airportCode]: number[] } — last 4 weeks connecting pax (T3 prereq)
    labor:             DEFAULT_LABOR_STATE,
    laborRelations:    DEFAULT_LABOR_RELATIONS,  // union unrest, strikes, contract negotiations
    maintenanceBudget: DEFAULT_MAINTENANCE_BUDGET,
    mroBases:          {},    // { [code]: { level, families[], openedWeek, buildWeeksLeft, partsPool } }
    lounges:           {},    // { [code]: { code, openedWeek, buildWeeksLeft, capex } } — built airport lounges
    // groundStations — { [code]: { code, level, openedWeek, buildWeeksLeft,
    // upgradeTo, upgradeWeeksLeft } }, self-handling ground stations. NOT seeded
    // here, and written back below and loaded only when non-empty: an always-
    // present empty container would change the serialized state of every
    // station-less world (Headwinds' golden master). Every reader takes `?? {}`.
    loungePolicy:      null,  // { loyaltyAccess, allianceAccess } — null until the first lounge is built
    marketingBudget:   0,          // weekly BRAND marketing spend ($) — builds awareness (adstock), no instant boost
    targetedMarketing: {},         // { [airportCode]: weeklySpend } — tactical campaigns per airport
    campaignStrength:  {},         // { [airportCode]: 0-100 } — campaign stock, fast build/fast decay
    defaultCateringLevel: 'full',  // catering service level applied to newly-opened routes
    ancillaries: null,             // airline-wide à la carte policy — null = not yet configured (no effect)
    loyalty: {
      weeklyInvestment: 0,   // weekly $ spend on loyalty program (the set budget)
      effInvestment: 0,      // ramped "effective" budget — eases toward weeklyInvestment
      members: 0,            // current active members
      maturity: 0,           // 0–1 program maturity — grows over ~18 months funded, gates all effects
      pointsLiability: 0,    // $ value of outstanding unredeemed points (balance-sheet debt)
    },
    financialHistory: [],  // last 52 weeks of reports
    statsHistory: [],      // compact long-term KPI series (Statistics page) — see STATS_HISTORY_CAP
    lastReport: null,
    fuelPrice: { index: 1.0, history: [] },  // fuel price index + 52-week history
    hedgeContracts: [],                       // active fuel hedge contracts
    loans: [],             // active loans: { id, principal, interestRate, termWeeks, weeklyPayment, weeksRemaining, totalInterestPaid, takenWeek }
    phase: 'setup',  // 'setup' | 'playing' | 'bankrupt' | 'ended'
    // The horizon (data/era.js). Era worlds close at the end of 2050; classic
    // worlds never do. horizonExempt is set only by reconcileState, for saves
    // made before the horizon existed that are already past it.
    runEnded: false,
    runEndAcknowledged: false,
    finalStats: null,
    horizonExempt: false,
    // The hub-connectivity package (HUB_CONNECTIVITY_PLAN.md) is always on in
    // Tailwinds — from the very first state, so every preview built on a
    // fresh state scores by the same rules the tick will (an unset flag is
    // the pre-package "legacy" ruleset the Headwinds beta worlds keep).
    rivalItineraries: true,
    competitors: sampleAndInitializeCompetitors(25),
    encroachments: {},           // { [pairKey]: entrant } — AI carriers contesting player routes
    allianceMembership:   null,  // { allianceId, joinedWeek, weeklyFee } | null
    codeshareAgreements:  [],    // [{ id, competitorId, competitorName, competitorTier, weeklyFee, signedWeek, weeksRemaining }]
    awareness: 5,                // 0–100: how well-known the airline is; gates demand
    satisfaction: null,          // 0–100 earned passenger satisfaction (null until first tick initializes it)
    reputationPenalty: 0,        // transient reputation hit (e.g. forced grounding); decays weekly
    missedLoanPayments:       0,   // total weeks where loans were due and cash went negative
    consecutiveNegativeWeeks: 0,   // weeks in a row ending with negative cash (resets on recovery)
    bankruptcyReason:         null, // 'missed_loans' | 'consecutive_negative' | null
    marketCap:         STARTING_CASH * 1.5,  // player market cap ($), updated each week
    sharePrice:        STARTING_CASH * 1.5 / TOTAL_SHARES,  // player share price ($)
    objectives:        [],   // [{ id, completed, completedWeek, completedYear }]
    objectivesEnabled: true, // can be disabled at setup
    cabinTemplates:    [],   // saved cabin configs: { id, name, typeId, config: { firstClass, businessClass, premiumEconomy, economy, seatQuality, serviceQuality } }
  };
}

// ─────────────────────────────────────────────
// REDUCER
// ─────────────────────────────────────────────

// Use timestamp + random suffix so HMR (hot-reload resetting module scope)
// never produces an ID that collides with IDs already stored in localStorage.
function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ─────────────────────────────────────────────
// TAIL NUMBER GENERATION
// ─────────────────────────────────────────────

/** ICAO-style registration prefix by country code. */
const COUNTRY_REG_PREFIX = {
  US: 'N',  CA: 'C',  MX: 'XA', PA: 'HP', BR: 'PP', AR: 'LV',
  CL: 'CC', CO: 'HK', PE: 'OB', GB: 'G',  FR: 'F',  DE: 'D',
  NL: 'PH', ES: 'EC', IT: 'I',  CH: 'HB', AT: 'OE', BE: 'OO',
  PT: 'CS', NO: 'LN', SE: 'SE', FI: 'OH', DK: 'OY', IE: 'EI',
  PL: 'SP', GR: 'SX', TR: 'TC', AE: 'A6', QA: 'A7', SA: 'HZ',
  IL: '4X', ZA: 'ZS', EG: 'SU', KE: '5Y', NG: '5N', MA: 'CN',
  ET: 'ET', SG: '9V', HK: 'B',  MY: '9M', TH: 'HS', ID: 'PK',
  PH: 'RP', IN: 'VT', LK: '4R', JP: 'JA', KR: 'HL', CN: 'B',
  TW: 'B',  AU: 'VH', NZ: 'ZK',
};

/** Derive a 3-letter ICAO-style airline code from the airline name. */
function airlineCode(name) {
  const words = name.toUpperCase().replace(/[^A-Z\s]/g, '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'AIR';
  if (words.length >= 3)  return words.slice(0, 3).map(w => w[0]).join('');
  if (words.length === 2)  return (words[0].slice(0, 2) + words[1][0]).slice(0, 3);
  return words[0].slice(0, 3).padEnd(3, 'X').slice(0, 3);
}

/**
 * Generate a unique aircraft registration based on hub country and airline name.
 * US format:  N + code + seq    → e.g. NDAL01
 * All others: prefix + - + code + seq → e.g. G-BAW01, VH-QAN01
 */
// The airline an aircraft action is for: a known airline in the group, else
// the starting airline. Only a subsidiary is written onto the aircraft, so a
// one-airline game's aircraft carry no tag (brands.js: missing = starting).
// Fares per airline (models/brands.js): the starting airline prices a pair in
// routePricing; a subsidiary's edits are its own fares in brandPricing.
function priceBrandOf(state, route) { return routeBrandIdIn(state.fleet ?? [], route); }
function withPairPrices(state, key, brand, prices) {
  if (brand === START_BRAND_ID) return { ...state, routePricing: { ...(state.routePricing ?? {}), [key]: prices } };
  return { ...state, brandPricing: { ...(state.brandPricing ?? {}),
    [brand]: { ...(state.brandPricing?.[brand] ?? {}), [key]: prices } } };
}

function actionBrand(state, brandId) {
  const id = typeof brandId === 'string' && brandId ? brandId : START_BRAND_ID;
  return groupBrands(state).some(b => b.id === id) ? id : START_BRAND_ID;
}
function brandTag(id) {
  return id && id !== START_BRAND_ID ? { brandId: id } : {};
}
function hubDesignationTag(id) {
  return id && id !== START_BRAND_ID ? { designatedBy: id } : {};
}

function generateTailNumber(hubCode, airlineName, usedTails = []) {
  const airport = getAirport(hubCode);
  const country = airport?.country ?? 'US';
  // A territory flies its sovereign's registry: San Juan is N-, Papeete is F-.
  // The bare `?? 'N'` fallback quietly made every non-US territory American.
  const prefix  = COUNTRY_REG_PREFIX[country]
    ?? COUNTRY_REG_PREFIX[sovereignCountry(country)]
    ?? 'N';
  const code    = airlineCode(airlineName);

  let n = 1;
  let tail;
  do {
    const seq = String(n).padStart(2, '0');
    tail = prefix === 'N'
      ? `N${code}${seq}`
      : `${prefix}-${code}${seq}`;
    n++;
  } while (usedTails.includes(tail) && n < 9999);

  return tail;
}

// Next auto-name number for an aircraft type: one past the highest "#N" suffix
// in use across the fleet and pending orders (never below the current count of
// that type). Count-based numbering reused numbers after a sale, producing two
// aircraft both named "#18".
function nextAircraftNumber(typeId, fleet = [], pendingOrders = []) {
  const ofType = [...fleet, ...pendingOrders].filter(x => x && x.typeId === typeId);
  let max = ofType.length;
  for (const item of ofType) {
    const m = /#(\d+)\s*$/.exec(item.name ?? '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max + 1;
}

// ── Era mode (ERA_MODE_PLAN.md, Tailwinds port) ──────────────────────────────
// A game started with `startYear` walks the real calendar: 1950 → 2050. The
// year stays a 1-based ordinal everywhere in state; calendarYear(state) maps
// it. Every branch below is dead when startYear is null, so classic games are
// byte-identical to before the port.

// §3.2: a type that hasn't entered service yet cannot be ordered at all — bought
// or leased. Null in classic games and for anything already flying; the UI
// renders the message on the locked row.
// Vintage metal on the 2026 market is buy-only — no lessor exists for a line
// closed 50 years (aircraft.js isVintage). Null in era games and for anything
// younger; the Marketplace renders the message on the lease button.
// Era games: lessors take a type only LESSOR_MIN_AGE_YEARS after it enters
// service (surplus types from day one) — see lessorFirstYear.
export function leaseDenial(state, typeId) {
  const type = getAircraftType(typeId);
  if (!type) return null;
  const cy = calendarYear(state);
  if (cy != null) {
    const from = lessorFirstYear(type);
    if (cy >= from || (type.eis ?? 0) > cy) return null;   // not-yet-flying is orderDenial's message
    return {
      code: 'lessor_age', typeId: type.id, eis: type.eis, leasableFrom: from,
      message: `Lessors take the ${type.name} from ${from}, ${LESSOR_MIN_AGE_YEARS} years after it enters service. Until then, buy it new or used.`,
    };
  }
  if (!isVintage(type)) return null;
  return {
    code: 'vintage', typeId: type.id, oop: type.oop,
    message: `No lessor stocks the ${type.name} — the line closed in ${type.oop}. Vintage metal is bought outright.`,
  };
}

export function orderDenial(state, typeId, brandId = START_BRAND_ID) {
  const cy = calendarYear(state);
  const type = getAircraftType(typeId);
  if (!type) return null;
  // Pax or cargo airline (models/brands.js): each airline in the group flies
  // only its own kind. Saves from before the choice are 'mixed' and fly anything.
  const kindNo = kindDenial(state, type, brandId);
  if (kindNo) return kindNo;
  if (cy == null) {
    // Classic game: the catalogue is timeless (see aircraftOrderable); only a
    // type whose certificate was pulled is refused.
    if (type.withdrawnYear != null) {
      return {
        code: 'withdrawn', typeId: type.id, withdrawnYear: type.withdrawnYear,
        message: `The ${type.name} was grounded in ${type.withdrawnYear} — no airworthy frames remain.`,
      };
    }
    return null;
  }
  const avail = aircraftAvailability(type, cy);
  if (avail === 'future') {
    // Production-line era games: announced two years before entry into
    // service, and launch customers may order during the first 26 weeks
    // (data/productionLines.js). ORDER_AIRCRAFT reads this code as "allowed,
    // on launch terms".
    const lw = launchWindow(state, type);
    if (lw?.open) {
      return {
        code: 'launch_only', typeId: type.id, eis: type.eis,
        minQty: lw.minQty, discount: lw.discount, closesAbs: lw.closesAbs, eisAbs: lw.eisAbs,
        message: `The ${type.name} is announced for ${type.eis}. Until it flies it is sold only to launch customers: at least ${lw.minQty} aircraft, bought outright, delivering from January ${type.eis}.`,
      };
    }
    return {
      code: 'not_yet_flying', typeId: type.id, eis: type.eis,
      message: `The ${type.name} hasn't flown yet — it enters service in ${type.eis}.`,
    };
  }
  if (avail === 'expired') {
    return {
      code: 'no_airworthy_frames', typeId: type.id, oop: type.oop,
      message: `No airworthy ${type.name} frames remain on the market — the line closed in ${type.oop}.`,
    };
  }
  return null;
}

// Phase 5: actions on features that don't exist yet are refused with the same
// message the UI shows. Null in classic games.
export function eraFeatureDenial(state, feature) {
  if (featureLive(feature, calendarYear(state))) return null;
  return { code: 'not_yet_invented', feature, message: ERA_FEATURE_MESSAGE[feature] };
}

// A cabin product this world or airframe refuses (data/seatProducts.js): a
// lie-flat in 1965, a shower on a 737. Same shape as the era refusal so the
// toast reads the same.
function refuseCabinProducts(state, config, type) {
  const denial = productDenial(config, { calYear: calendarYear(state), type });
  if (!denial) return null;
  const title = denial.code === 'not_yet_invented' ? '🕰 Not in this era yet' : '✈ Not on this aircraft';
  return {
    ...state,
    error: denial.message,
    pendingToasts: [...(state.pendingToasts ?? []), {
      type: 'warning', title, message: denial.message, duration: 8000,
    }],
  };
}

function refuseEraFeature(state, feature) {
  const denial = eraFeatureDenial(state, feature);
  if (!denial) return null;
  return {
    ...state,
    error: denial.message,
    pendingToasts: [...(state.pendingToasts ?? []), {
      type: 'warning', title: '🕰 Not in this era yet', message: denial.message, duration: 8000,
    }],
  };
}

// ── The Comet 1 grounding ────────────────────────────────────────────────────
// April 1954: after the second unexplained crash, the Comet 1's certificate of
// airworthiness is withdrawn worldwide. An era game that reaches calendar week
// 15 of 1954 holding Comet 1s has them grounded permanently — frames removed
// (RETIRE_AIRCRAFT's mechanics), routes released, and the hull insurer pays out
// 80% of purchase value on owned frames (leased frames go back to the lessor at
// no penalty). Scripted, once per timeline: it reads as history, not punishment.
// aircraft.js's withdrawnYear: 1955 keeps the type off the market afterwards.
export const COMET_GROUNDING = { calendarYear: 1954, week: 15, typeId: 'comet1', hullPayoutFrac: 0.8 };

function applyCometGrounding(state) {
  const comets = (state.fleet ?? []).filter(a => a.typeId === COMET_GROUNDING.typeId);
  if (comets.length === 0) return { ...state, cometGrounded: true };
  let working = state;
  for (const a of comets) {
    const settled = settleCoversForRemoval(working, a.id);
    working = { ...working, ...settled };
  }
  const cometIds = new Set(comets.map(a => a.id));
  const type     = getAircraftType(COMET_GROUNDING.typeId);
  const payout   = comets
    .filter(a => a.ownershipType !== 'lease')
    .length * Math.round(eraPurchasePrice(type) * COMET_GROUNDING.hullPayoutFrac);
  const routes      = (working.routes ?? []).filter(r => !cometIds.has(r.aircraftId));
  const cargoRoutes = (working.cargoRoutes ?? []).filter(r => !cometIds.has(r.aircraftId));
  const keptIds     = new Set([...routes, ...cargoRoutes].map(r => r.aircraftId));
  const fleet       = (working.fleet ?? [])
    .filter(a => !cometIds.has(a.id))
    .map(a => (a.status === 'retired' || keptIds.has(a.id)) ? a
      : { ...a, status: a.status === 'assigned' ? 'idle' : a.status });
  const msg = comets.length === 1
    ? 'Your Comet 1 has been grounded permanently.'
    : `Your ${comets.length} Comet 1s have been grounded permanently.`;
  return {
    ...working,
    fleet, routes, cargoRoutes,
    cash: (working.cash ?? 0) + payout,
    cometGrounded: true,
    pendingToasts: [...(working.pendingToasts ?? []), {
      type: 'warning',
      title: '🛑 The Comet is grounded',
      message: `${msg} After the second unexplained crash, the type's certificate of airworthiness `
        + `has been withdrawn worldwide.${payout > 0 ? ` Hull insurance pays out ${payout.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}.` : ''} `
        + 'The jet age will have to wait for the Comet 4 — or the 707.',
      duration: 15000,
    }],
  };
}

// Module-scoped era state for the market/overhead/AI modules. Set on EVERY
// action, from state, before the switch: the reducer is synchronous, so
// nothing can interleave. In a classic game each setter receives its identity
// value (index 1, year null) and the modules behave exactly as before.
function setEraModuleState(startYear, calYear) {
  setFareIndex(eraFareIndex(calYear) ?? 1);
  setEraStartYear(startYear ?? null);
  setEraCalendarYear(calYear);
  setEraCostScale(eraOverheadScale(calYear) ?? 1);
  setEraPriceYear(calYear);   // era new-build pricing (ERA_MODE_PLAN.md §6); null → catalogue prices
}

/**
 * Flag every route its aircraft can no longer reach, clear the flag on routes
 * that are reachable again, and tell the player about the newly stranded ones.
 *
 * WHY: the tick already refuses to fly a leg beyond effectiveRangeKm — it has
 * to — but it did so silently. The route earned nothing, its aircraft kept
 * billing lease and maintenance, and nothing said why. The 2026-09-20 aircraft
 * audit corrected ten types whose range was a ferry figure, which would have
 * stranded live routes in any save flying them; a cabin refit that costs range
 * could always do the same.
 *
 * Nothing is closed or moved: REASSIGN_ROUTE already lets the player move a
 * route to a longer-range tail while keeping its ramp and pricing, which is the
 * cheap fix. This function only makes the problem visible — once, as a durable
 * news row (plus a toast mid-game), and as `route.rangeStranded` for the Routes
 * page to badge.
 *
 * Returns the SAME state object when nothing changed, which is what lets
 * ADVANCE_WEEK use it as a re-entering pre-tick transform without looping.
 */
/**
 * The toast for routes that went out of range THIS week, read off the flags
 * applyRangeStranding stamped (`rangeStranded.since`). Returns [] or [toast].
 *
 * It is derived from state rather than queued by applyRangeStranding because
 * ADVANCE_WEEK REPLACES state.pendingToasts with the week's own list: a toast
 * queued by the pre-tick pass is discarded by the very tick it announces (the
 * Comet 1 grounding hit the same wall and preserves pre-tick toasts in era
 * games only). ADVANCE_WEEK spreads this into its own list instead.
 */
export function rangeStrandToasts(state, absWeek) {
  const hits = [...(state.routes ?? []), ...(state.cargoRoutes ?? [])]
    .filter(r => r.rangeStranded && r.rangeStranded.since === absWeek);
  if (hits.length === 0) return [];
  const lanes = hits.slice(0, 3).map(r => (Array.isArray(r.stops) && r.stops.length > 2
    ? r.stops.join('–') : `${r.origin}–${r.destination}`));
  const more = hits.length > 3 ? ` and ${hits.length - 3} more` : '';
  const one = hits.length === 1;
  return [{
    type: 'warning',
    title: one ? '📏 A route is out of range' : `📏 ${hits.length} routes are out of range`,
    message: `${lanes.join(', ')}${more} can no longer be reached by the aircraft flying `
           + `${one ? 'it' : 'them'} and ${one ? 'has' : 'have'} stopped flying. `
           + `Reassign to a longer-range aircraft — the route keeps its ramp. Details in News.`,
    duration: 12000,
  }];
}

export function applyRangeStranding(state, { toast = true } = {}) {
  const stranded = rangeStrandedRoutes(state);
  const byRoute = new Map(stranded.map(x => [x.routeId, x]));
  const absWeek = absoluteWeek(state.year ?? 1, state.week ?? 1);
  const newly = [];
  let changed = false;

  const fix = (route) => {
    const hit = byRoute.get(route.id);
    if (hit) {
      if (route.rangeStranded) return route;          // already told them
      changed = true;
      const aircraft = (state.fleet ?? []).find(a => a.id === hit.aircraftId);
      const type = aircraft ? getAircraftType(aircraft.typeId) : null;
      newly.push({
        ...hit,
        origin: route.origin, destination: route.destination, stops: route.stops,
        aircraftName: aircraft?.tailNumber || aircraft?.name || null,
        typeName: type?.name ?? null,
      });
      return {
        ...route,
        rangeStranded: {
          from: hit.from, to: hit.to,
          sectorKm: Math.round(hit.sectorKm), rangeKm: Math.round(hit.rangeKm),
          since: absWeek,
          ...(hit.cargo ? {} : (cabinRangeFix(aircraft, type, hit.sectorKm) ?? {})),
        },
      };
    }
    if (route.rangeStranded) {                        // reachable again
      changed = true;
      const { rangeStranded: _cleared, ...rest } = route;
      return rest;
    }
    return route;
  };

  const routes      = (state.routes ?? []).map(fix);
  const cargoRoutes = (state.cargoRoutes ?? []).map(fix);
  if (!changed) return state;

  const next = { ...state, routes, cargoRoutes };
  if (newly.length === 0) return next;

  next.newsLog = appendNews(state.newsLog,
    rangeStrandNews(newly, { absWeek, year: state.year ?? 1, week: state.week ?? 1 }));
  // Direct callers get the toast here. ADVANCE_WEEK passes toast:false and
  // takes it from rangeStrandToasts inside its own list (see that function).
  if (toast) next.pendingToasts = [...(state.pendingToasts ?? []), ...rangeStrandToasts(next, absWeek)];
  return next;
}

/**
 * Starter crew (labor.js starterCrewTopUp): whenever an action grows the fleet
 * of a crew-pipeline airline, top every group up to its starter floor — hired
 * instantly, at the normal training cost, with a toast saying so. Runs as a
 * wrapper so every route into the fleet (lease, purchase, delivery, used
 * market) is covered by one rule instead of one copy per case.
 */
function withStarterCrew(prev, next) {
  if (!next || next === prev || !next.crewPipeline) return next;
  const before = prev?.fleet?.length ?? 0;
  const after  = next.fleet?.length ?? 0;
  if (after <= before) return next;
  const typeOf = (a) => getAircraftType(a.typeId);
  const { hires, cost } = starterCrewTopUp(next.labor, next.fleet, typeOf, next.cash ?? 0);
  const groups = Object.keys(hires);
  if (groups.length === 0) return next;
  const labor = { ...next.labor };
  for (const id of groups) {
    labor[id] = { ...labor[id], headcount: (Number(labor[id]?.headcount) || 0) + hires[id] };
  }
  // The first top-up is the one a new player needs explained; later ones (the
  // second aircraft) are small and say the same thing again, so stay quiet.
  const firstCrew = LABOR_GROUPS.every(g => !(Number(prev?.labor?.[g.id]?.headcount) > 0));
  return {
    ...next,
    cash: next.cash - cost,
    labor,
    pendingToasts: firstCrew
      ? [...(next.pendingToasts ?? []), {
          type: 'info', title: '👩‍✈️ Starter crew hired',
          message: `Your first crew are on the payroll (${formatMoney(cost)} training). Your first ${CREW_INSTANT_AIRCRAFT} aircraft are crewed for you; `
            + `every one after that needs crew hired in Company ▸ Operations, and pilots take ${CREW_LEAD_WEEKS.pilots} weeks to train.`,
          duration: 12000,
        }]
      : next.pendingToasts,
  };
}

const PAIR_MEMORY_SKIP = new Set(['START_GAME', 'RESET', 'LOAD_STATE']);

// ── The weekly tick off the main thread ────────────────────────────────────
// The page asks for a week with REQUEST_ADVANCE_WEEK. Where a tick worker is
// available (setAsyncTick, from the provider), that only marks the tick as
// pending: the provider posts the state to the worker (utils/tickWorkerCore.js),
// which runs this same rootReducer(state, ADVANCE_WEEK), and TICK_RESULT swaps
// the answer in. While a tick is pending every other action is queued and then
// replayed on top of the new week, in order, so a click made mid-tick is never
// lost and never applied to a state the result then overwrites. A second
// request for a week is ignored. TICK_FAILED (no worker, an error, a timeout)
// runs the tick here instead, so the week is the same either way.
// Without a worker (Node, tests, server render) REQUEST_ADVANCE_WEEK is simply
// ADVANCE_WEEK, and ADVANCE_WEEK itself is unchanged everywhere.
//
// `tickPending` (a token) and `tickQueue` exist only between request and
// result; they are never saved (the autosave skips pending states) and a load
// drops them (reconcileState).
let _asyncTick = false;
let _tickToken = 0;
export function setAsyncTick(on) { _asyncTick = on === true; }
export function asyncTickOn() { return _asyncTick; }
/** The state without the pending-tick fields: what the worker ticks, and what a load keeps. */
export function stripTick(state) {
  if (!state || (state.tickPending == null && state.tickQueue == null)) return state;
  const { tickPending: _p, tickQueue: _q, ...rest } = state;
  return rest;
}
const TICK_CANCELS = new Set(['START_GAME', 'RESET', 'LOAD_STATE']);

function replayQueue(next, queue) {
  let s = next;
  for (const a of queue ?? []) {
    if (a?.type === 'ADVANCE_WEEK' || a?.type === 'REQUEST_ADVANCE_WEEK') continue;
    s = rootReducer(s, a);
  }
  return s;
}

function pendingTickReducer(state, action) {
  switch (action?.type) {
    case 'TICK_RESULT':
      if (action.token !== state.tickPending || !action.state) return state;   // a stale answer
      return replayQueue(action.state, state.tickQueue);
    case 'TICK_FAILED':
      if (action.token !== state.tickPending) return state;
      return replayQueue(rootReducer(stripTick(state), { type: 'ADVANCE_WEEK' }), state.tickQueue);
    case 'ADVANCE_WEEK':
    case 'REQUEST_ADVANCE_WEEK':
      return state;   // one week at a time
    default:
      // A new game, a reset or a load abandons the week in flight.
      if (TICK_CANCELS.has(action?.type)) return rootReducer(stripTick(state), action);
      return { ...state, tickQueue: [...(state.tickQueue ?? []), action] };
  }
}

// Actions that only touch the pop-up queue or the debrief flag, which the
// next-week projection never reads. The projection the screens already have
// (keyed on the hydrated state) carries over to the new state instead of being
// worked out again: a full simulated week, ~0.45 s on a phone-speed CPU at ~500
// routes, which ran straight after every week because the page clears the
// week's pop-ups (CLEAR_TOASTS) as soon as it shows them.
const PROJECTION_NEUTRAL = new Set(['CLEAR_TOASTS', 'DISMISS_DEBRIEF', 'PUSH_TOAST']);

function rootReducer(state, action) {
  const out = rootReducerCore(state, action);
  // A pending tick's states (the request itself, and each action queued behind
  // it) are the same game plus tickPending / tickQueue, which nothing projects.
  if (out && out !== state && (PROJECTION_NEUTRAL.has(action?.type) || out.tickPending != null)) {
    try { carryProjectWeek(hydrateState(state), hydrateState(out)); } catch { /* the page projects it itself */ }
  }
  return out;
}

function rootReducerCore(state, action) {
  if (state?.tickPending != null) return pendingTickReducer(state, action);
  if (action?.type === 'TICK_RESULT' || action?.type === 'TICK_FAILED') return state;   // nothing pending
  if (action?.type === 'REQUEST_ADVANCE_WEEK') {
    if (!_asyncTick) return rootReducer(state, { type: 'ADVANCE_WEEK' });
    return { ...state, tickPending: ++_tickToken, tickQueue: [] };
  }
  const next0 = withStarterCrew(state, reducer(state, action));
  // A pair this action stopped flying (a close, a sale, a lease running out) is
  // remembered for a few weeks so reopening it on another tail is a swap, not a
  // launch (models/pairMaturity.js). Not across a new or loaded game.
  const next = PAIR_MEMORY_SKIP.has(action?.type) ? next0 : rememberClosedPairs(state, next0);
  // Fleet renewal before crew auto-replace, so the crew plan sees the fleet
  // after any old tail has been sold.
  // Release before hiring, so the hiring pass sees the airline it will staff.
  if (action?.type === 'ADVANCE_WEEK') return withAutoReplace(state, withAutoRelease(withFleetRenewal(state, next)));
  // Sandbox instant deliveries arrive mid-week, so a frame that replaces a tail
  // swaps in now rather than waiting for the tick (then is crewed below).
  if (action?.type === 'ORDER_AIRCRAFT' && instantDeliveryOn(next)) {
    const renewed = withFleetRenewal(state, next);
    return renewed.crewAutoStaff && renewed.crewPipeline && renewed !== state ? withAutoStaff(renewed) : renewed;
  }
  // Switching release on, or lowering a reserve level with it on, acts at once.
  if (next && next !== state && next.crewAutoRelease && next.crewPipeline
      && (action?.type === 'SET_AUTO_RELEASE' || action?.type === 'SET_RESERVE_TARGET')) {
    const released = withAutoRelease(next);
    return next.crewAutoStaff ? withAutoStaff(released) : released;
  }
  // "Keep me fully staffed" also acts the moment there is something new to
  // staff — an aircraft leased or bought, an order placed, an airline acquired,
  // the switch or a reserve level changed — rather than a week later.
  if (next && next !== state && next.crewAutoStaff && next.crewPipeline && (
       action?.type === 'SET_AUTO_STAFF' || action?.type === 'SET_RESERVE_TARGET'
    || (next.fleet?.length ?? 0) > (state?.fleet?.length ?? 0)
    || (next.pendingOrders?.length ?? 0) > (state?.pendingOrders?.length ?? 0))) {
    return withAutoStaff(next);
  }
  return next;
}

// One delivered tail from one order: the weekly tick's deliveries and a
// sandbox's instant deliveries (models/sandbox.js) both build it here, so an
// instant aircraft is exactly the aircraft the order would have become.
// `fleet` is the airline's fleet, for the name of a tail being replaced.
function aircraftFromOrder(order, { tailNumber, fleet, calYear }) {
  const ordType = getAircraftType(order.typeId);
  const DELIVERY_LEASE_TERMS = { 'Turboprop': 52, 'Regional Jet': 78, 'Narrow Body': 104, 'Wide Body': 156 };
  const deliveredLeaseTerm = order.ownershipType === 'lease'
    ? (DELIVERY_LEASE_TERMS[ordType?.category] ?? 104)
    : undefined;
  return {
    id:            uid(),
    typeId:        order.typeId,
    name:          order.name,
    tailNumber,
    status:        'idle',
    ageWeeks:      eraDeliveredAgeWeeks(ordType, calYear),
    config:        order.config ?? (ordType ? newAircraftConfig(ordType) : defaultConfig(100)),
    ownershipType: order.ownershipType,
    weeklyLease:        order.weeklyLease ?? 0,
    // Carry the security deposit onto the tail. Without this the money
    // paid at order time had no record attached to the aircraft, so
    // nothing downstream — redelivery, early return — could give it back.
    leaseDeposit:       order.leaseDeposit ?? 0,
    leaseTermWeeks:     deliveredLeaseTerm,
    leaseRemainingWeeks: deliveredLeaseTerm,
    fuelMod:       order.fuelMod   ?? 1.0,
    rangeMod:      order.rangeMod  ?? 1.0,
    maintMod:      order.maintMod  ?? 1.0,
    engineId:      order.engineId  ?? null,
    engineLabel:   order.engineLabel ?? null,
    hasWingtips:   order.hasWingtips ?? false,
    // An order placed BEFORE the airframe gate existed can still be
    // carrying hasWifi on a Constellation. Gate it at delivery too, or a
    // pre-change order arrives fitted and pays WIFI_WEEKLY_OPEX forever
    // on a tail the fleet page says can never be fitted.
    hasWifi:       (order.hasWifi ?? false) && canFitWifi(ordType),
    // Fleet renewal: the swap itself runs right after the tick
    // (withFleetRenewal). Absent on an ordinary delivery.
    ...(order.replacesAircraftId ? { replacing: {
      aircraftId: order.replacesAircraftId,
      name:       (fleet ?? []).find(a => a.id === order.replacesAircraftId)?.name ?? order.replacesName ?? null,
      disposal:   replaceDisposalOf(order.replaceDisposal),
    } } : {}),
  };
}

// Delivered tails carrying `replacing` take over their predecessor's routes
// right after the tick — an ordinary TRANSFER_ROUTES, then an ordinary sale or
// lease return. Outside the tick it needs no P&L row of its own: it is exactly
// what the player would have clicked the moment the week closed.
function withFleetRenewal(prev, next) {
  if (!next || next === prev || !(next.fleet ?? []).some(a => a?.replacing)) return next;
  const toasts = [];
  let s = next;
  for (const id of next.fleet.filter(a => a?.replacing).map(a => a.id)) s = renewOne(s, id, toasts);
  return toasts.length ? { ...s, pendingToasts: [...(s.pendingToasts ?? []), ...toasts] } : s;
}

function renewOne(state, newId, toasts) {
  const nu = state.fleet.find(a => a.id === newId);
  if (!nu?.replacing) return state;
  const tag = nu.replacing;
  const setTag = (st, t) => ({
    ...st,
    fleet: st.fleet.map(a => {
      if (a.id !== newId) return a;
      if (t) return { ...a, replacing: t };
      const { replacing: _done, ...rest } = a;
      return rest;
    }),
  });
  const old = state.fleet.find(a => a.id === tag.aircraftId && a.status !== 'retired');
  const oldName = old?.name ?? tag.name ?? 'the aircraft it was replacing';
  if (!old) {
    toasts.push({
      type: 'info', icon: '✈', duration: 9000,
      title: `${nu.name}: nothing to replace`,
      message: `${oldName} has already left your fleet, so ${nu.name} is idle and ready for routes.`,
    });
    return setTag(state, null);
  }
  const wait = replacementWait(state, old);
  if (wait) {
    if (tag.waiting !== wait) {
      toasts.push({
        type: 'info', icon: '⏳', duration: 9000,
        title: `${nu.name} is waiting to replace ${oldName}`,
        message: `${wait}. ${nu.name} will take over its routes as soon as it is free.`,
      });
    }
    return setTag(state, { ...tag, waiting: wait });
  }

  let s = endCoversFor(state, old.id);
  // Scheduled routes only — no charter can be on it (replacementWait above).
  const moving = [...(s.routes ?? []), ...(s.cargoRoutes ?? [])].filter(r => r.aircraftId === old.id).length;
  if (moving > 0) {
    const c = transferCompatibility(s, old.id, nu.id);
    if (!c.ok) {
      toasts.push({
        type: 'warning', icon: '⚠', duration: 12000,
        title: `${nu.name} can't take over from ${oldName}`,
        message: `${c.reason}. ${nu.name} is idle and ${oldName} keeps its routes — move them by hand from the Fleet page.`,
      });
      return setTag(state, null);   // covers left as they were
    }
    s = reducer(s, { type: 'TRANSFER_ROUTES', fromAircraftId: old.id, toAircraftId: nu.id });
  }
  s = setTag(s, null);

  // A reserve's job is its standby slot, not routes (it flies none of its own),
  // so the replacement takes over the slot: same base, through SET_RESERVE's own
  // checks (idle, in service, base still a hub). The old tail leaves standby so
  // a kept spare does not double the readiness bill (port of Headwinds b75a305;
  // Discord: "replacing reserve aircraft doesn't place them on reserve").
  let standby = null;
  if (old.reserveBase && moving === 0) {
    const stationed = reducer(s, { type: 'SET_RESERVE', aircraftId: nu.id, baseCode: old.reserveBase });
    if (stationed.fleet?.find(a => a.id === nu.id)?.reserveBase === old.reserveBase) {
      s = reducer(stationed, { type: 'CLEAR_RESERVE', aircraftId: old.id });
      standby = old.reserveBase;
    }
  }

  let fate;
  if (tag.disposal === 'keep') {
    fate = `${oldName} is idle as a spare.`;
  } else if (old.ownershipType === 'owned') {
    if (isPledged(s, old.id)) {
      fate = `${oldName} is pledged against an aircraft loan, so it was not sold and is idle as a spare.`;
    } else {
      const sold = reducer(s, { type: 'SELL_AIRCRAFT', aircraftId: old.id });
      if (sold !== s && !(sold.error && sold.error !== s.error)) {
        fate = `${oldName} was sold for ${formatMoney(sold.cash - s.cash)}.`;
        s = sold;
      } else {
        fate = `${oldName} could not be sold and is idle.`;
      }
    }
  } else {
    const back = reducer(s, { type: 'RETIRE_AIRCRAFT', aircraftId: old.id });
    if (back !== s && !(back.error && back.error !== s.error)) {
      const net = back.cash - s.cash;
      fate = `${oldName} went back to the lessor`
        + (net < 0 ? ` (early return: ${formatMoney(-net)} net of deposit).` : net > 0 ? ` (deposit back: ${formatMoney(net)}).` : '.');
      s = back;
    } else {
      fate = `${oldName} could not be returned and is idle.`;
    }
  }
  toasts.push({
    type: 'success', icon: '✈', duration: 9000,
    title: `${nu.name} replaces ${oldName}`,
    message: (moving > 0
      ? `${nu.name} takes over ${moving} route${moving !== 1 ? 's' : ''} from ${oldName}. `
      : standby
        ? `${nu.name} takes over ${oldName}'s reserve slot at ${standby}. `
        : `${oldName} was flying nothing, so there were no routes to move. `) + fate,
  });
  return s;
}

// Groups with "replace leavers automatically" on rehire the week's leavers as
// an ordinary HIRE_CREW right after the tick — same cost, same training wait,
// same accounting as the player clicking Hire. (Inside the tick it would need
// its own P&L row; outside it, it is simply a hire.) See autoReplacePlan.
//
// Two things keep the replacements ahead of the leavers (2026-10-30, Discord
// 2026-10-21 "I regularly see 1-2 weeks where I am short"): the plan is told
// what is on order, so crew training for a delivery are not mistaken for spare
// people; and the hire is marked `replace`, so it starts training ahead of any
// growth hire waiting in the recruiting queue instead of behind it.
// "Keep me fully staffed" (labor.js autoStaffPlan): bring every group to its
// reserve level — leavers replaced, aircraft on order crewed in time — as
// ordinary HIRE_CREW actions, at the normal cost and training wait. A hire the
// airline cannot afford is cut to what it can; the rest is tried again next week.
function withAutoRelease(next) {
  if (!next?.crewPipeline || !next.crewAutoRelease || !next.labor) return next;
  const typeOf = (a) => getAircraftType(a.typeId);
  const plan = autoReleasePlan(next.labor, next.fleet ?? [], typeOf, next.pendingOrders ?? [],
    (id) => relativePay(next, id, next.labor?.[id]?.payMultiplier ?? 1.0));
  if (plan.length === 0) return next;
  let s = next;
  const let_go = [];
  let paid = 0;
  for (const { group, bodies } of plan) {
    // Severance per person, from the reducer itself, so the cap below and the
    // charge can never disagree. A release the airline cannot pay for waits.
    const one = reducer(s, { type: 'RELEASE_CREW', group, bodies: 1 });
    const each = s.cash - one.cash;
    const n = each > 0 ? Math.min(bodies, Math.floor(Math.max(0, s.cash) / each)) : bodies;
    if (n < 1) continue;
    const after = reducer(s, { type: 'RELEASE_CREW', group, bodies: n });
    if (after === s) continue;
    paid += s.cash - after.cash;
    s = after;
    let_go.push(`${n.toLocaleString()} ${LABOR_GROUP_MAP[group].name.toLowerCase()}`);
  }
  if (let_go.length === 0) return next;
  return {
    ...s,
    pendingToasts: [...(s.pendingToasts ?? []), {
      type: 'info', title: '🧑‍✈️ Spare staff released',
      message: `Released ${let_go.join(', ')} above your reserve level (${formatMoney(paid)} severance). `
        + 'Aircraft on order keep their crews. Switch this off in Company ▸ Operations to keep spare staff for growth.',
      duration: 9000,
    }],
  };
}

function withAutoStaff(next) {
  if (!next?.crewPipeline || !next.crewAutoStaff || !next.labor) return next;
  const typeOf = (a) => getAircraftType(a.typeId);
  const plan = autoStaffPlan(next.labor, next.fleet ?? [], typeOf,
    (id) => relativePay(next, id, next.labor?.[id]?.payMultiplier),
    { pendingOrders: next.pendingOrders ?? [], absWeek: absoluteWeek(next.year ?? 1, next.week ?? 1) });
  if (plan.length === 0) return next;
  let s = next;
  const growth = [];
  let growthCost = 0, deliveries = 0;
  for (const { group, bodies, replaceBodies, forDeliveries } of plan) {
    const each = crewHireCost(group, crewUnitsForBodies(group, 1));
    const hire = (n, replace) => {
      const afford = each > 0 ? Math.floor(Math.max(0, s.cash) / each) : n;
      const m = Math.min(n, afford);
      if (m < 1) return 0;
      const before = s.cash;
      const hired = reducer(s, { type: 'HIRE_CREW', group, bodies: m, ...(replace ? { replace: true } : {}) });
      if (hired === s) return 0;
      s = hired;
      if (!replace) growthCost += before - s.cash;
      return m;
    };
    hire(replaceBodies, true);
    const grown = hire(bodies - replaceBodies, false);
    // Worth telling the player about only when it is a real hire: more than a
    // person or two of routine cover.
    if (grown >= 3) {
      growth.push(`${grown.toLocaleString()} ${LABOR_GROUP_MAP[group].name.toLowerCase()}`);
      deliveries = Math.max(deliveries, forDeliveries);
    }
  }
  if (growth.length === 0) return s;
  return {
    ...s,
    pendingToasts: [...(s.pendingToasts ?? []), {
      type: 'info', title: '🧑‍✈️ Crew hired for you',
      message: `Keep me fully staffed hired ${growth.join(', ')} (${formatMoney(growthCost)} training)`
        + (deliveries > 0 ? ` for ${deliveries} aircraft arriving soon.` : '.')
        + ' They join the line as they finish training — see Company ▸ Operations.',
      duration: 9000,
    }],
  };
}

function withAutoReplace(prev, next) {
  if (!next || next === prev || !next.crewPipeline || !next.labor) return next;
  // "Keep me fully staffed" replaces leavers AND hires for growth, so it takes
  // over from the per-group boxes entirely.
  if (next.crewAutoStaff) return withAutoStaff(next);
  const plan = autoReplacePlan(next.labor, next.fleet ?? [], (a) => getAircraftType(a.typeId),
    (id) => relativePay(next, id, next.labor?.[id]?.payMultiplier),
    { pendingOrders: next.pendingOrders ?? [], absWeek: absoluteWeek(next.year ?? 1, next.week ?? 1) });
  if (plan.length === 0) return next;
  let s = next;
  for (const { group, bodies, owedAfter } of plan) {
    let owed = owedAfter;
    if (bodies >= 1) {
      const hired = reducer(s, { type: 'HIRE_CREW', group, bodies, replace: true });
      // Couldn't afford it: keep owing the whole amount, try again next week.
      if (hired === s) owed += crewUnitsForBodies(group, bodies);
      else s = hired;
    }
    s = { ...s, labor: { ...s.labor, [group]: { ...s.labor[group], replaceOwed: owed } } };
  }
  return s;
}


// Cancel several orders at once (CANCEL_ORDER with orderIds). Every order goes
// on its own orderCancelTerms (models/lineBook.js), the function the single
// cancel and every dialog use; firm launch frames stay on the book and the
// toast says how many.
function cancelOrdersBulk(state, ids) {
  const want = new Set(ids);
  const targets = (state.pendingOrders ?? []).filter(o => want.has(o.id));
  if (targets.length === 0) return state;
  const absWeek = absoluteWeek(state.year, state.week);
  const gone = new Set();
  let refund = 0, forfeit = 0, firm = 0, lines = false;
  for (const o of targets) {
    const t = orderCancelTerms(state, o, absWeek);
    if (!t.allowed) { firm++; continue; }
    gone.add(o.id);
    refund += t.refund;
    forfeit += t.forfeit;
    lines = lines || t.rule === 'line' || t.rule === 'staged';
  }
  const firmNote = firm > 0
    ? ` ${firm} launch-customer order${firm === 1 ? ' is' : 's are'} firm and stay${firm === 1 ? 's' : ''} on the book.`
    : '';
  if (gone.size === 0) {
    return {
      ...state,
      pendingToasts: [...(state.pendingToasts ?? []),
        { type: 'warning', icon: '🔒', title: 'Orders are firm', message: firmNote.trim() }],
    };
  }
  const n = gone.size;
  const money = forfeit > 0
    ? `Refunded ${formatMoney(refund)}; ${formatMoney(forfeit)} lost to fees and forfeits.`
    : `Refunded ${formatMoney(refund)}${refund > 0 ? ' in full' : ''}.`;
  return {
    ...state,
    cash:          state.cash + refund,
    pendingOrders: (state.pendingOrders ?? []).filter(o => !gone.has(o.id)),
    pendingToasts: [...(state.pendingToasts ?? []), {
      type: 'info', icon: '↩', title: 'Orders cancelled',
      message: `${n} order${n === 1 ? '' : 's'} off the book. ` + money
        + (lines ? ` The slot${n === 1 ? ' is' : 's are'} back on the line.` : '') + firmNote,
    }],
  };
}

function reducer(state, action) {
  setEraModuleState(state?.startYear ?? null, calendarYear(state));
  // Randomized-demand world (data/demandWorld.js): idempotent, cheap when unchanged.
  applyDemandWorld(state?.demandWorld ?? null);
  // Demand model (utils/market.js "Demand model v2"): this game's, never the last one's.
  setDemandModel(state?.demandModel);
  setPlayerTurnTimes(state?.turnTimes ?? null);   // this game's turn times (models/turnTimes.js)
  setSeasonalFares(state);   // this airline's seasonal fares (models/seasonalFares.js)
  // The business cycle's demand and lease knobs (models/economyCycle.js; identity outside v4).
  syncCycleKnobs(state);
  // Market development (models/marketDev.js): this state's D table, or none.
  setMarketDev(state);
  setFuelStationsEnabled(fuelStationsOn(state));   // station fuel pricing (FUEL_OPERATIONS_PLAN.md §7)
  setJetAgeEnabled(jetAgeOn(state));   // the jet age: new era games only (models/jetAge.js)
  setFuelStationDiscounts(fuelStationsOn(state)    // this airline's fuel farms (§8)
    ? farmDiscountsOf(state, absoluteWeek(state?.year ?? 1, state?.week ?? 1)) : null);
  switch (action.type) {

    case 'START_GAME': {
      // Startup capital: $10M of founders' EQUITY (see STARTING_CASH in freshState).
      // It is not a loan — there is no debt to service at launch, giving new airlines
      // breathing room to reach profitability. Players can borrow from the bank later.
      // Era game: startYear pins year 1 to a real calendar year. The module
      // state is set from it BEFORE freshState() so the competitor sample that
      // freshState() builds already picks era-appropriate aircraft; the
      // starting cash scales with the era's capital scale (§4) — a 1950 airline
      // is a smaller business in constant dollars, and so is its seed money.
      const _startYear = isLegalEraStartYear(action.startYear) && action.startYear != null
        ? action.startYear : null;
      setEraModuleState(_startYear, _startYear);
      // Demand world (Realistic unless the player rolled one). Applied BEFORE
      // freshState() for the same reason as the era: the rival sample it builds
      // sizes networks and picks starter routes off tiers and demand.
      const _demandWorld = isDemandWorld(action.demandWorld) ? action.demandWorld : null;
      applyDemandWorld(_demandWorld);
      // The latest demand model (v3 — utils/market.js) is the model for NEW
      // games; a game keeps the one it started on. Set before freshState() for the same reason as
      // the world: the rival sample sizes its networks off demand. Existing
      // saves carry no stamp and price on the classic model for their whole life.
      // `demandModel: 1` on the action starts a classic game (no setup UI —
      // fixtures built on classic demand use it).
      // A fixture may name an older model (`demandModel: 2`); anything else is the latest.
      const _demandModel = action.demandModel === DEMAND_MODEL_CLASSIC ? DEMAND_MODEL_CLASSIC
        : isDemandModel(action.demandModel) ? action.demandModel : DEMAND_MODEL_LATEST;
      setDemandModel(_demandModel);
      setPlayerTurnTimes(null);   // a new game starts on standard turns
      setSeasonalFares(null);     // …and one fare all year
      // Sandbox (models/sandbox.js): the player chose the starting money. It is
      // era-scaled exactly like the usual $10M. Outside a sandbox a startCash
      // on the action is ignored.
      const _sandbox = action.sandbox === true;
      const _startCash = eraSeedCapital(_sandbox && action.startCash != null
        ? sandboxStartCash(action.startCash) : STARTING_CASH, _startYear);
      const _fresh = freshState();
      // Custom rival set (models/rivalSets.js), pasted in at setup. Re-checked
      // here: a set with any error is ignored and the game gets the random
      // field. Built AFTER the era module state is set, like the random field,
      // so its carriers fly era-appropriate aircraft. In an era game a rival
      // founded after the start year waits as an entrant (the weekly AI tick
      // founds it when its year comes, if the field has room).
      const _setParse = action.rivalSet ? parseRivalSet(action.rivalSet) : null;
      const _rivalSet = _setParse?.ok ? _setParse.set : null;
      // Rival count (setup option): a smaller or bigger random field. Normal
      // keeps the field freshState() already drew, so a default game is
      // unchanged. Random start-ups then refill to the same proportion of it.
      const _rivalCount = RIVAL_COUNT_OPTIONS[action.rivalCount] ?? null;
      // Smart rivals (rivalBrain.js, below): a new game's field is founded on
      // aircraft sized to its routes, so it is drawn here rather than taken
      // from freshState()'s.
      const _randomField = sampleAndInitializeCompetitors(_rivalCount ?? 25, { smart: true });
      let _competitors = _randomField;
      let _entrants = null;
      const _setToasts = [];
      if (_rivalSet) {
        // Rivals with a chance are rolled in here, against the field as it
        // fills: the player's hub, the random field when the set adds to it,
        // and each rival already placed (rivalSets.js drawRivals). A set of
        // only chance rivals still gets at least one when it is the whole field.
        const _adding = action.rivalMode === 'add';
        const { starters, entrants, byChance, missed } = splitRivalSet(_rivalSet, _startYear, {
          hubs: [action.hub, ...(_adding ? _randomField.map(c => c.homeHub) : [])],
          keepOne: !_adding,
        });
        const skipped = [];
        let viaStops = 0;
        // "random" logos are drawn from the ones the field uses least.
        const _logosInUse = _adding ? _randomField.map(c => c.logoId) : [];
        const built = starters.map((r, i) => {
          // New games fly listed routes through a refuelling stop when nothing
          // of the era reaches nonstop (rivalStopsWorld, below).
          const { _skippedRoutes, _viaStop, ...c } = buildRivalFromSpec(r, { idSeed: i, takenLogos: _logosInUse, stops: true, smart: true });
          _logosInUse.push(c.logoId);
          if (_skippedRoutes?.length) skipped.push(`${c.name}: ${_skippedRoutes.join(', ')}`);
          viaStops += _viaStop?.length ?? 0;
          return c;
        });
        if (byChance > 0) {
          const made = byChance - missed;
          _setToasts.push({ type: 'info', title: 'Your rival set rolled the dice', duration: 10000,
            message: `${made} of the ${byChance} airline${byChance === 1 ? '' : 's'} with a chance to appear ${made === 1 ? 'is' : 'are'} in this game${missed > 0 ? `; ${missed} sat it out` : ''}.` });
        }
        if (skipped.length || viaStops > 0) {
          const viaLine = viaStops > 0
            ? `${viaStops} listed route${viaStops === 1 ? '' : 's'} start${viaStops === 1 ? 's' : ''} with a refuelling stop on the way, and go${viaStops === 1 ? 'es' : ''} nonstop once an aircraft can.`
            : '';
          const waitLine = skipped.length
            ? `Nothing of the era can reach ${skipped.length === 1 ? 'these' : 'some'} listed routes yet, even with a stop; each airline opens them once an aircraft can. ${skipped.slice(0, 4).join(' · ')}${skipped.length > 4 ? ' …' : ''}`
            : '';
          _setToasts.push({ type: 'info', title: skipped.length ? 'Some rival routes are waiting on aircraft' : 'Some rival routes stop to refuel', duration: 12000,
            message: [viaLine, waitLine].filter(Boolean).join(' ') });
        }
        if (action.rivalMode === 'add') {
          const taken = new Set(built.map(c => c.name.toLowerCase()));
          const room  = Math.max(0, RIVAL_SET_MAX_START - built.length);
          _competitors = [..._randomField.filter(c => !taken.has(c.name.toLowerCase())).slice(0, room), ...built];
        } else {
          _competitors = built;
        }
        _entrants = entrants;
      }
      // "No rival based at my hub": the starting field only. Rivals still fly
      // in, and later startups and entrants may still base there.
      if (action.emptyHub === true) _competitors = _competitors.filter(c => c.homeHub !== action.hub);
      const _pressure = RIVAL_PRESSURE[action.rivalPressure] ? action.rivalPressure : null;
      const _startups = ['off', 'rare', 'frequent'].includes(action.rivalStartups) ? action.rivalStartups : null;
      const _started = {
        ..._fresh,
        startYear:   _startYear,
        // Era: no global alliances before 1997 — AI carriers start unallied.
        competitors: applyAllianceEra(_competitors, _startYear).competitors,
        ...(_rivalSet ? {
          rivalSetName:   _rivalSet.name || 'Custom rivals',
          // A custom field may start bigger than the usual roster; entrants
          // can refill it to its starting size.
          rivalRosterCap: _competitors.length,
          rivalEntrants:  _entrants,
        } : {}),
        // Sandbox: fixed for the life of the game (no action switches it).
        ...(_sandbox ? { sandbox: true } : {}),
        ...(_sandbox && action.sandboxInstantDelivery === true ? { sandboxInstantDelivery: true } : {}),
        ...(action.noRandomStartups === true ? { noRandomStartups: true } : {}),
        ...(action.emptyHub === true ? { emptyHubStart: true } : {}),
        // Field options (setup screen → Rivals). Absent = the usual behaviour.
        ...(_rivalCount != null ? { rivalCount: action.rivalCount, rivalStartupCap: Math.round(_rivalCount * 28 / 25) } : {}),
        ...(_pressure ? { rivalPressure: _pressure } : {}),
        ...(action.rivalMergers === false ? { rivalMergers: false } : {}),
        ...(_startups ? { rivalStartups: _startups } : {}),
        // Rivals fly freight (competitorCargo.js). On for every new game unless
        // switched off at setup; saves from before it existed carry no flag and
        // keep their uncontested freight market.
        ...(action.rivalFreight === false ? {} : { rivalFreight: true }),
        // Era: the fuel walk opens at the decade's scripted mean (0.43 in 1950),
        // not the modern 1.0 it would otherwise take years to drift down from.
        ...(_startYear != null && eraFuelMean(_startYear) != null
          ? { fuelPrice: { index: eraFuelMean(_startYear), history: [] } } : {}),
        cash:        _startCash,
        paidInCapital: _startCash,
        marketCap:   _startCash * 1.5,
        sharePrice:  _startCash * 1.5 / TOTAL_SHARES,
        // Fuel-ops rule version (FUEL_OPERATIONS_PLAN.md §7.4): every NEW game
        // starts on station fuel pricing. Saves that predate this keep no key
        // (world-flat fuel) until explicitly opted in.
        fuelOpsV: FUEL_OPS_VERSION,
        airlineName: action.airlineName,
        logoId:      action.logoId    ?? 'horizon',
        logoColor:   action.logoColor ?? '#f5a623',
        customLogo:  action.customLogo ?? null,
        ...(cleanHex(action.logoBg) ? { logoBg: cleanHex(action.logoBg) } : {}),
        ...(normalizeAirlineCode(action.airlineCode) ? { airlineCode: normalizeAirlineCode(action.airlineCode) } : {}),
        hub:         action.hub,
        homeCountry: getAirport(action.hub)?.country ?? '',
        // Pax or Cargo, chosen at setup (subsidiaries design §3). A START_GAME
        // without a kind (headless harnesses, older callers) keeps today's
        // mixed airline.
        brands:      reconcileBrands([{ id: 'main', origin: 'start',
                       kind: action.airlineKind === 'pax' || action.airlineKind === 'cargo' ? action.airlineKind : 'mixed' }]),
        gates:       { [action.hub]: 1 },
        hubs:        { [action.hub]: { tier: 1 } },
        loans:       [],
        phase:             'playing',
        ...(_demandWorld ? { demandWorld: _demandWorld, pendingToasts: demandWorldToasts(_demandWorld, action.hub) } : {}),
        ...(isDemandModel(_demandModel) ? { demandModel: _demandModel } : {}),
        objectives:        action.enableObjectives !== false ? initialObjectives() : [],
        objectivesEnabled: action.enableObjectives !== false,
        // Crew pipeline (A7) is the model for NEW games: crew are hired and
        // trained rather than conjured. Existing saves carry no flag and stay on
        // the classic instant-crew model for their whole life — and if one is
        // ever brought across, reconcileState seeds it fully staffed for the
        // fleet it already flies (see ensureCrewSeeded), never with nobody.
        crewPipeline: true,
        // "Keep me fully staffed" (labor.js autoStaffPlan) starts ON in a new
        // game: crew are hired to each group's reserve level, including for
        // aircraft on order, without the player sizing each hire. Existing
        // saves carry no flag and keep hiring by hand until they switch it on.
        crewAutoStaff: true,
        // Realistic utilisation: aircraft schedule up to 100 block hours a week
        // (maxWeeklyBlockHoursFor), not the classic 140. New games only, like
        // the crew pipeline — saves without the flag keep 140h for life.
        realisticUtilization: true,
        // Travel partnerships (data/travelPartners.js): new games only, like the
        // crew pipeline. Existing saves carry no flag and never offer partners.
        partnershipsWorld: true,
        // City loyalty (models/loyaltyPools.js): new games only, like the crew
        // pipeline. Existing saves keep the budget-and-tier program for life.
        loyaltyPoolsWorld: true,
        // The jet age (models/jetAge.js): once jets are flying, props lose
        // demand on longer sectors. New games only, like the crew pipeline —
        // an era save without the flag keeps its propliners' demand for life.
        // Inert in a classic game (no era calendar).
        jetAgeWorld: true,
        // Belly cargo (models/bellyCargo.js): freight in the holds of passenger
        // flights, for the player and the rivals, sharing each lane with the
        // freighters. New games only — a save without the flag keeps freight
        // on freighters alone, and its freighter lanes keep their whole market.
        ...(action.bellyCargo !== false ? { bellyCargoWorld: true } : {}),
        // Hub banks (models/schedule.js): designated hubs run on waves, the
        // automatic timetable aims flights at them, and a connection sells only
        // when the timetable makes it. New games only — a save without the flag
        // keeps the old rule (every flight connects, 1.5 h) for life.
        ...(action.hubBanks !== false ? { hubBanksWorld: true } : {}),
        // Peak hours (models/peakHours.js): every flight is scored by when it
        // leaves and lands and every landing priced by the hour; the automatic
        // timetable keeps to waking hours, and the player may hold an aircraft
        // at the far end of a route. New games only — a save without the flag
        // keeps the clock out of the tick for life.
        ...(action.peakHours !== false ? { peakHours: true } : {}),
        // Connection seats (models/network.js seatItineraries): a connection
        // boards on both of its flights or neither, best fares first, and a
        // full flight gives a local seat to a connection worth more, up to the
        // share the hub's tier holds. New games only — a save without the flag
        // keeps nonstop-first seating for life.
        connectionSeatsWorld: true,
        // Borrowing limits from earnings and equity (data/credit.js
        // borrowingLimits): a loan's payments must fit within half of operating
        // cash flow, and total debt within four times book equity. New games
        // only — a save without the flag borrows on revenue and metal alone,
        // for life.
        creditCeilingsWorld: true,
        // Production lines (data/productionLines.js, models/lineBook.js): every
        // aircraft comes off a factory line shared with the rivals, who order
        // and wait too; era games add launch customers. Staged purchase
        // payments (order book package 1, models/orderPayments.js) switch on
        // with it. Both are fixed for the life of the game: existing saves
        // carry neither flag and keep private queues and pay-on-order.
        ...(action.productionLines !== false ? {
          productionLinesWorld: true,
          productionLineScale:  SOLO_LINE_SCALE,
          orderBook:            true,
        } : {}),
        // Rival one-stop itineraries (HUB_CONNECTIVITY_PLAN.md Phase 1b): every
        // airline in the world sells connections over its hubs, not just you.
        // Always on in Tailwinds — new games here, old saves in reconcileState.
        rivalItineraries: true,
        // Rival refuelling stops (models/rivalStops.js): AI carriers fly an
        // out-of-range route through one stop, go nonstop when an aircraft
        // can, and keep a rival set's listed routes as goals. NEW games only —
        // existing saves carry no flag and never route through a stop.
        rivalStopsWorld: true,
        // Smart rivals (models/rivalBrain.js, the 2026-11-11 audit): AI carriers
        // cost a route before opening it, fly aircraft that suit it and are
        // still built, stay in their home market, price sold-out routes up,
        // win and lose passengers on what they and you offer, serve regional
        // airports, pay for old fleets, and are restructured before they
        // close. NEW games only — existing saves carry no flag and keep the
        // rivals they started with.
        smartRivalsWorld: true,
        // Market development (docs/market-development-design.md): a city pair's
        // market grows with the service it gets and fades slowly when that
        // service leaves. NEW games only — existing saves carry no flag and keep
        // fixed gravity markets for their whole life. Every pair the starting
        // field serves opens at its equilibrium, so the world starts settled.
        ...(action.marketDev !== false ? {
          marketDevWorld: true,
          marketDev:      prewarmMarketDev({ competitors: _competitors }),
        } : {}),
        // TRACKED FROM BIRTH. ensureCrewSeeded only fills groups with no headcount
        // recorded — that is the migration path for saves older than the pipeline.
        // A new game must not take it, or an airline that buys its whole fleet
        // before its first tick would have the lot crewed for free.
        labor: Object.fromEntries(LABOR_GROUPS.map(g => [g.id, {
          payMultiplier: 1.0, morale: 80, headcount: 0, pipeline: [],
        }])),
      };
      return _setToasts.length
        ? { ..._started, pendingToasts: [...(_started.pendingToasts ?? []), ..._setToasts] }
        : _started;
    }

    case 'LEASE_AIRCRAFT': {
      const leaseBrand = actionBrand(state, action.brandId);
      if (orderDenial(state, action.typeId, leaseBrand)) return state;   // era gate (§3.2)
      if (leaseDenial(state, action.typeId)) return state;   // vintage: buy-only
      const type       = getAircraftType(action.typeId);
      const count      = nextAircraftNumber(action.typeId, state.fleet, state.pendingOrders);
      const name       = action.name ?? `${type?.name ?? action.typeId} #${count}`;
      const usedTails  = state.fleet.map(a => a.tailNumber).filter(Boolean);
      const tailNumber = generateTailNumber(state.hub, state.airlineName, usedTails);
      // Default lease term by aircraft category
      const LEASE_TERM_BY_CATEGORY = {
        'Turboprop':    52,   // 1 year
        'Regional Jet': 78,   // 1.5 years
        'Narrow Body':  104,  // 2 years
        'Wide Body':    156,  // 3 years
      };
      const leaseTermWeeks = action.leaseTermWeeks ?? (LEASE_TERM_BY_CATEGORY[type?.category] ?? 104);
      const newAircraft = {
        id:                 uid(),
        typeId:             action.typeId,
        name,
        tailNumber,
        status:             'idle',
        ageWeeks:           eraDeliveredAgeWeeks(type, calendarYear(state)),
        config:             type ? newAircraftConfig(type) : defaultConfig(100),
        ownershipType:      'lease',
        // Lock the rate at signing. Without this the tail carried no weeklyLease
        // at all, so every cost site fell through to `type.weeklyLease` — which
        // means a rebalance of the aircraft table silently repriced leases
        // ALREADY IN SERVICE. ORDER_AIRCRAFT deliveries were immune because they
        // do stamp the rate (a real lease fixes rent for its term; only a renewal
        // reprices). Same value as the fallback it replaces, so no existing save
        // changes behaviour on the week this ships.
        weeklyLease:        eraWeeklyLease(type),
        leaseTermWeeks,
        leaseRemainingWeeks: leaseTermWeeks,
        // This path charges no deposit, so the tail must say so explicitly. An
        // absent field would let the refund sites fall through to a rate-derived
        // default and hand back money that was never paid.
        leaseDeposit:        0,
        ...brandTag(leaseBrand),
      };
      return { ...state, fleet: [...state.fleet, newAircraft] };
    }

    case 'BUY_AIRCRAFT': {
      const type         = getAircraftType(action.typeId);
      if (!type) return state;
      const buyBrand = actionBrand(state, action.brandId);
      if (orderDenial(state, action.typeId, buyBrand)) return state;   // era gate (§3.2)
      // Instant single-unit buy — no bulk-order discount (that requires a
      // multi-unit ORDER_AIRCRAFT). Price at the single-frame tier.
      const price        = effectivePurchasePrice(type, 1);
      if (state.cash < price) return state;  // can't afford — ignore silently
      const count      = nextAircraftNumber(action.typeId, state.fleet, state.pendingOrders);
      const name       = action.name ?? `${type.name} #${count}`;
      const usedTails  = state.fleet.map(a => a.tailNumber).filter(Boolean);
      const tailNumber = generateTailNumber(state.hub, state.airlineName, usedTails);
      const newAircraft = {
        id:            uid(),
        typeId:        action.typeId,
        name,
        tailNumber,
        status:        'idle',
        ageWeeks:      eraDeliveredAgeWeeks(type, calendarYear(state)),
        config:        newAircraftConfig(type),
        ownershipType: 'owned',
        ...brandTag(buyBrand),
      };
      return {
        ...state,
        cash:  state.cash - price,
        fleet: [...state.fleet, newAircraft],
      };
    }

    // ─── Ordered aircraft with staggered delivery ────────────────────────────────
    // Lead times live in data/delivery.js (one table for the reducer AND every
    // screen that quotes a date). The FIRST delivery of a type takes 2× the lead;
    // subsequent deliveries in the same queue stack at +lead after the last.
    case 'ORDER_AIRCRAFT': {
      const type = getAircraftType(action.typeId);
      if (!type) return state;
      if (action.config) {
        const refusedProduct = refuseCabinProducts(state, action.config, type);
        if (refusedProduct) return refusedProduct;
      }
      // Era gate: not yet in service = not orderable, buy or lease. The UI
      // shows the same denial; this is the authoritative check. A launch_only
      // denial is the one refusal that is really a different kind of order: a
      // not-yet-flying type on launch-customer terms.
      const orderBrand = actionBrand(state, action.brandId);
      const eraDenial = orderDenial(state, action.typeId, orderBrand);
      const isLaunch  = eraDenial?.code === 'launch_only';
      if (eraDenial && !isLaunch) return state;
      if (!isLaunch && action.ownershipType === 'lease' && leaseDenial(state, action.typeId)) return state;   // vintage: buy-only
      // Production-line games: deliveries come off a line shared with every
      // rival, one of your frames per class gap, priced by how early
      // (data/productionLines.js; the rivals' orders: models/lineBook.js).
      const linesWorld = state.productionLinesWorld === true;

      const quantity = Math.max(1, Math.min(100, action.quantity ?? 1));

      if (isLaunch) {
        const refuse = (message) => ({
          ...state,
          pendingToasts: [...(state.pendingToasts ?? []),
            { type: 'warning', icon: '🚀', title: 'Launch order not placed', message }],
        });
        if (action.ownershipType !== 'owned') {
          return refuse(`Launch customers buy outright — no lessor carries the ${type.name} before it has flown.`);
        }
        if (quantity < eraDenial.minQty) {
          return refuse(`A launch order for the ${type.name} is at least ${eraDenial.minQty} aircraft.`);
        }
      }

      const currentAbsWeek = absoluteWeek(state.year, state.week);

      // Resolve engine and wingtip modifiers (same for all aircraft in the batch)
      const engineOptions  = type.configOptions?.engines ?? [];
      const engineOpt      = engineOptions.find(e => e.id === action.engineId)
                          ?? engineOptions.find(e => e.default)
                          ?? engineOptions[0];
      const engineFuelMod  = engineOpt?.fuelMod  ?? 1.0;
      const enginePriceMod = engineOpt?.priceMod ?? 1.0;
      const engineMaintMod = engineOpt?.maintMod ?? 1.0;
      const wingtipDef     = type.configOptions?.wingtips;
      const wingtipFuelMod  = (action.hasWingtips && wingtipDef) ? (wingtipDef.fuelMod  ?? 1.0) : 1.0;
      const wingtipRangeMod = (action.hasWingtips && wingtipDef) ? (wingtipDef.rangeMod ?? 1.0) : 1.0;
      const wingtipCost     = (action.hasWingtips && wingtipDef) ? (wingtipDef.cost     ?? 0)   : 0;
      // Onboard connectivity, fitted on the production line. Cheaper than the
      // retrofit (see data/wifi.js), which is the entire reason this is a
      // decision at order time rather than something you get round to later.
      // ...on an airframe that can carry it. A line that closed in 1950 cannot
      // line-fit an antenna in 2026 (Discord 2026-09-03): the option is hidden
      // on the order form, and dropped here too so a stale client cannot buy
      // connectivity the aircraft will never have.
      // Two gates, and the order path had neither. The WORLD has to have
      // onboard internet in it (INSTALL_WIFI checked this; ORDER_AIRCRAFT did
      // not, so a 1950 world would line-fit a brand-new DC-6), and the
      // AIRFRAME has to be able to carry it. Refusing quietly rather than
      // rejecting the whole order: the player asked for an aeroplane, and the
      // option is already hidden on the form that dispatches this.
      const wantsWifi       = action.hasWifi === true
                            && canFitWifi(type)
                            && featureLive('wifi', calendarYear(state));
      const wifiFitCost     = wantsWifi ? wifiInstallCost() : 0;
      // Seat products fitted on the line (lie-flats, suites, screens, a bar —
      // data/seatProducts.js). Owned: part of the contract, like the Wi-Fi
      // package. Leased: due at signing with the deposit. The same figure a
      // refit to this cabin would charge, so ordering it is not a free refit.
      const productFitCost  = lineFitCost(action.config);
      const fuelMod  = Math.round(engineFuelMod  * wingtipFuelMod  * 10000) / 10000;
      const rangeMod = Math.round(                  wingtipRangeMod * 10000) / 10000;
      const maintMod = Math.round(engineMaintMod                    * 10000) / 10000;

      // Build all N orders, updating the running pendingOrders list so each order
      // can see the previous ones when computing its staggered delivery week.
      let runningPending = [...(state.pendingOrders ?? [])];
      let cashBalance    = state.cash;
      const newOrders    = [];

      // Order book, package 1 (docs/order-book-design.md §2): under the
      // `orderBook` world flag an OWNED order is paid on a staged schedule —
      // deposit at signing, instalments before delivery, the balance on the
      // delivery week — instead of in full now. Signing needs cash for the
      // deposit and every pre-delivery instalment, this order's and the unpaid
      // ones already on the book (models/orderPayments.js). Leases, and every
      // world without the flag, take the classic path below unchanged.
      // Launch orders are bought outright, whatever the world: the deal is cash
      // up front for the discount and the first slots on the line.
      // Sandbox instant deliveries (models/sandbox.js): the frames arrive at
      // signing, so they take no slot on the line and an owned frame is paid in
      // full now. A launch order still waits for entry into service.
      const instant = instantDeliveryOn(state) && !isLaunch;
      const staged = action.ownershipType === 'owned' && state.orderBook === true && !isLaunch && !instant;

      // Bulk-order discount (owned purchases only) — resolve the affordable quantity
      // first so requesting 100 can't grab the 20% tier on a few affordable frames.
      let orderQty  = quantity;
      let orderDisc = 0;
      if (action.ownershipType === 'owned') {
        const unitCostAt = (disc) => Math.round(Math.round(eraPurchasePrice(type) * (1 - disc)) * enginePriceMod) + wingtipCost + wifiFitCost + productFitCost;
        const discountFor = (q) => isLaunch ? launchOrderDiscount(state, type, q) : orderDiscount(q);
        while (orderQty > 0) {
          orderDisc = discountFor(orderQty);
          const need = staged
            ? committedPreDelivery(runningPending) + preDeliveryTotal(unitCostAt(orderDisc)) * orderQty
            : unitCostAt(orderDisc) * orderQty;
          if (cashBalance >= need) break;
          orderQty--;
        }
        // A launch order is all-or-nothing: trimming it below the minimum would
        // make it something the manufacturer never offered.
        if (isLaunch && orderQty < quantity) {
          const need = unitCostAt(discountFor(quantity)) * quantity;
          return {
            ...state,
            pendingToasts: [...(state.pendingToasts ?? []), {
              type: 'warning', icon: '💸', title: 'Not enough cash',
              message: `A launch order for ${quantity} ${type.name}s costs ${formatMoney(need)}. You have ${formatMoney(cashBalance)}.`,
            }],
          };
        }
        if (orderQty === 0) return state;
      }

      // Production lines: one allocator per order, over the line as it stands
      // (your orders + every rival's), so each frame lands on its own week and
      // later frames move on. Default start is the standard week (no premium);
      // an earlier slotFromWeek buys an early slot. Launch frames start at
      // entry into service.
      const allocator = linesWorld && !instant ? makeSlotAllocator(withLineBook(state, currentAbsWeek), type, {
        absWeek:   currentAbsWeek,
        fromWeek:  isLaunch ? null : (Number.isFinite(action.slotFromWeek) ? action.slotFromWeek : null),
        notBefore: isLaunch ? eraDenial.eisAbs : null,
      }) : null;

      for (let i = 0; i < orderQty; i++) {
        const deliverAbsWeek = instant ? currentAbsWeek
          : allocator
            ? allocator.peek()
            : deliverySchedule(type, runningPending, currentAbsWeek, 1)[0];
        // Early-slot premium on list price: part of an owned frame's price (and
        // so of a staged contract), or a one-off fee on a lease.
        const premiumPct  = allocator ? slotPremiumPct(type, deliverAbsWeek, currentAbsWeek) : 0;
        const slotPremium = premiumPct > 0 ? Math.round(eraPurchasePrice(type) * enginePriceMod * premiumPct) : 0;

        // Price: uniform bulk-order discount (orderDisc) applied to every frame.
        const unitBasePrice  = action.ownershipType === 'owned'
          ? Math.round(eraPurchasePrice(type) * (1 - orderDisc))
          : 0;
        const unitTotalPrice = action.ownershipType === 'owned'
          ? Math.round(unitBasePrice * enginePriceMod) + wingtipCost + slotPremium
          : 0;

        // Lease: 3-month (12-week) upfront deposit required at order time
        const baseWeeklyLease   = eraWeeklyLease(type);   // era new-build premium while the line is open (× 1 in classic)
        const engineLeaseAdj    = Math.round(baseWeeklyLease * (enginePriceMod - 1));
        const wingtipLeaseAdj   = (action.hasWingtips && wingtipDef) ? Math.round((wingtipDef.cost ?? 0) / 200) : 0;
        // A lessor recovers a factory-fitted connectivity package through the
        // rate, on the same amortisation the wingtip surcharge uses.
        const wifiLeaseAdj      = wantsWifi ? wifiLeaseSurcharge() : 0;
        const unitWeeklyLease   = baseWeeklyLease + engineLeaseAdj + wingtipLeaseAdj + wifiLeaseAdj;
        const leaseDeposit      = action.ownershipType === 'lease' ? unitWeeklyLease * LEASE_DEPOSIT_WEEKS : 0;

        // Stop if we can't afford this unit (buy price or lease deposit)
        // Owned aircraft pay the connectivity capex up front; leased ones have
        // already had it amortised into unitWeeklyLease above, so charging it
        // here as well would bill for the same antenna twice.
        // Staged: the contract covers the airframe AND the line-fitted
        // connectivity package, and only the signing-week payments leave now.
        const contractPrice   = unitTotalPrice + wifiFitCost + productFitCost;
        const schedule        = staged ? buildPaymentSchedule(contractPrice, currentAbsWeek, deliverAbsWeek) : null;
        const unitUpfrontCost = staged
          ? signingAmount(schedule, currentAbsWeek)
          : action.ownershipType === 'owned'
            ? contractPrice
            : leaseDeposit + slotPremium + productFitCost;
        const canSign = staged
          ? cashBalance >= committedPreDelivery(runningPending) + preDeliveryTotal(contractPrice)
          : cashBalance >= unitUpfrontCost;
        if (!canSign) break;
        if (allocator) allocator.take();

        const serialNum = nextAircraftNumber(action.typeId, state.fleet, runningPending);
        const customName = (action.name ?? '').trim();
        const orderName = customName
          ? (quantity > 1 ? `${customName} #${i + 1}` : customName)
          : `${type.name} #${serialNum}`;
        const order = {
          id:            uid(),
          ...brandTag(orderBrand),
          typeId:        action.typeId,
          ownershipType: action.ownershipType,
          name:          orderName,
          engineId:      engineOpt?.id    ?? null,
          engineLabel:   engineOpt?.label ?? null,
          hasWingtips:   action.hasWingtips ?? false,
          hasWifi:       wantsWifi,
          fuelMod,
          rangeMod,
          maintMod,
          config:        action.config ?? null,  // cabin layout chosen at order time
          deliverAbsWeek,
          totalPrice:    unitTotalPrice,
          leaseDeposit:  leaseDeposit,
          weeklyLease:   action.ownershipType === 'lease' ? unitWeeklyLease : 0,
          orderedWeek:   state.week,
          orderedYear:   state.year,
          ...(staged ? { contractPrice, payments: markPaidThrough(schedule, currentAbsWeek) } : {}),
          // Production lines: the line this slot is on, the premium paid, and
          // whether this is a firm launch-customer frame.
          ...(allocator ? { lineId: allocator.lineId, slotPremium } : {}),
          ...(isLaunch ? { launch: true } : {}),
        };

        newOrders.push(order);
        runningPending = [...runningPending, order];
        cashBalance   -= unitUpfrontCost;
      }

      if (newOrders.length === 0) return state;

      // Fleet renewal: `replaces` names the tails these frames take over from,
      // in delivery order. Each frame takes the first listed tail it can fly;
      // one it cannot fly is skipped (the frame is still bought) — the same
      // check the picker uses, so the form already showed which would fit.
      const replaces = Array.isArray(action.replaces) ? [...new Set(action.replaces.filter(Boolean))] : [];
      if (replaces.length > 0) {
        const disposal = replaceDisposalOf(action.replaceDisposal);
        let probe = { ...state, pendingOrders: runningPending };
        for (const o of newOrders) {
          const idx = replaces.findIndex(id => replacementCompatibility(probe, o, id).ok);
          if (idx < 0) continue;
          const [oldId] = replaces.splice(idx, 1);
          const oldName = probe.fleet.find(a => a.id === oldId)?.name ?? null;
          probe = { ...probe, pendingOrders: probe.pendingOrders.map(p => p.id === o.id
            ? { ...p, replacesAircraftId: oldId, replacesName: oldName, replaceDisposal: disposal } : p) };
        }
        runningPending = probe.pendingOrders;
      }

      // Instant: this batch leaves the book for the fleet now, built exactly as
      // the tick would build it. A frame that replaces a tail swaps in right
      // after this action (rootReducer → withFleetRenewal).
      if (instant) {
        const batch = new Set(newOrders.map(o => o.id));
        const arriving = runningPending.filter(o => batch.has(o.id));
        const fleet = [...state.fleet];
        for (const o of arriving) {
          const tailNumber = generateTailNumber(state.hub, state.airlineName, fleet.map(a => a.tailNumber).filter(Boolean));
          fleet.push(aircraftFromOrder(o, { tailNumber, fleet: state.fleet, calYear: calendarYear(state) }));
        }
        const n = arriving.length;
        return {
          ...state,
          cash:          cashBalance,
          fleet,
          pendingOrders: runningPending.filter(o => !batch.has(o.id)),
          pendingToasts: [...(state.pendingToasts ?? []), {
            type: 'success', icon: '✈', duration: 6000,
            title: n === 1 ? `Aircraft delivered: ${arriving[0].name}` : `${n} ${type.name}s delivered`,
            message: `Sandbox instant delivery: ${n === 1 ? 'it is' : 'they are'} in your fleet and ready for routes.`,
          }],
        };
      }

      return {
        ...state,
        cash:          cashBalance,
        pendingOrders: runningPending,
        // Launch programmes joined, per type: the manufacturer loyalty step
        // counts this airline's earlier programmes with the same maker.
        ...(isLaunch ? {
          launchPrograms: {
            ...(state.launchPrograms ?? {}),
            [type.id]: {
              manufacturer: type.manufacturer,
              frames: (state.launchPrograms?.[type.id]?.frames ?? 0) + newOrders.length,
              absWeek: currentAbsWeek,
            },
          },
          pendingToasts: [...(state.pendingToasts ?? []), {
            type: 'success', icon: '🚀',
            title: `Launch customer: ${type.name}`,
            message: `${newOrders.length} ${type.name}s on firm order at ${Math.round(orderDisc * 100)}% off list, delivering from January ${type.eis}. Launch orders cannot be cancelled.`,
            duration: 9000,
          }],
        } : {}),
      };
    }

    case 'SET_ORDER_REPLACEMENT': {
      // action: { orderId, aircraftId | null, disposal: 'dispose' | 'keep' }
      // Name (or clear) the tail an order on the queue will replace on delivery.
      const ord = (state.pendingOrders ?? []).find(o => o.id === action.orderId);
      if (!ord) return state;
      if (!action.aircraftId) {
        if (!('replacesAircraftId' in ord)) return state;
        const { replacesAircraftId: _a, replacesName: _n, replaceDisposal: _d, ...rest } = ord;
        return { ...state, pendingOrders: state.pendingOrders.map(o => (o.id === ord.id ? rest : o)) };
      }
      if (!replacementCompatibility(state, ord, action.aircraftId).ok) return state;
      const oldName = state.fleet.find(a => a.id === action.aircraftId)?.name ?? null;
      return {
        ...state,
        pendingOrders: state.pendingOrders.map(o => (o.id === ord.id
          ? { ...o, replacesAircraftId: action.aircraftId, replacesName: oldName, replaceDisposal: replaceDisposalOf(action.disposal) }
          : o)),
      };
    }

    case 'SET_TYPE_REPLACEMENT': {
      // action: { orderTypeId, fromTypeId | null, disposal: 'dispose' | 'keep' }
      // SET_ORDER_REPLACEMENT across a type: every untagged order of
      // orderTypeId replaces a tail of fromTypeId (planTypeReplacement is the
      // whole rule). fromTypeId null clears every tag on orderTypeId's orders.
      const pending = state.pendingOrders ?? [];
      if (!action.fromTypeId) {
        if (!pending.some(o => o.typeId === action.orderTypeId && 'replacesAircraftId' in o)) return state;
        return {
          ...state,
          pendingOrders: pending.map(o => {
            if (o.typeId !== action.orderTypeId || !('replacesAircraftId' in o)) return o;
            const { replacesAircraftId: _a, replacesName: _n, replaceDisposal: _d, ...rest } = o;
            return rest;
          }),
        };
      }
      const { pairs } = planTypeReplacement(state, action.orderTypeId, action.fromTypeId);
      if (pairs.length === 0) return state;
      const disposal = replaceDisposalOf(action.disposal);
      const target = new Map(pairs.map(p => [p.orderId, p.aircraftId]));
      const nameOf = new Map((state.fleet ?? []).map(a => [a.id, a.name ?? null]));
      return {
        ...state,
        pendingOrders: pending.map(o => (target.has(o.id)
          ? { ...o, replacesAircraftId: target.get(o.id), replacesName: nameOf.get(target.get(o.id)) ?? null, replaceDisposal: disposal }
          : o)),
      };
    }

    case 'CLEAR_FLEET_REPLACEMENT': {
      // action: { aircraftId } — a delivered tail stops waiting to take over.
      const a = state.fleet.find(x => x.id === action.aircraftId);
      if (!a?.replacing) return state;
      const { replacing: _r, ...rest } = a;
      return { ...state, fleet: state.fleet.map(x => (x.id === a.id ? rest : x)) };
    }

    case 'CANCEL_ORDER': {
      // action: { orderId } or { orderIds: [...] }. A list cancels in one move
      // (Discord 2026-11-12, "bulk cancel aircraft orders"): each order on its
      // own orderCancelTerms, firm orders kept, one refund and one toast. A
      // list of one is the single cancel below, word for word.
      let orderId = action.orderId;
      if (Array.isArray(action.orderIds)) {
        const ids = [...new Set(action.orderIds.filter(id => typeof id === 'string' && id))];
        if (ids.length === 0) return state;
        if (ids.length > 1) return cancelOrdersBulk(state, ids);
        orderId = ids[0];
      }
      const order = (state.pendingOrders ?? []).find(o => o.id === orderId);
      if (!order) return state;
      // Refund purchase price with a 5% cancellation fee. A lease order refunds
      // its security deposit in FULL: nothing was delivered, so there is nothing
      // for the lessor to secure. This used to refund 0 while the Fleet and
      // Marketplace screens both promised "Lease orders are free to cancel
      // before delivery" — ordering and cancelling a lease quietly destroyed
      // twelve weeks of rent.
      // Under the order book (models/orderPayments.js) the deposit is kept
      // and paid instalments come back at 80%; the screens quote the same
      // function, so the dialog and the refund cannot disagree.
      // Production-line games: the slot goes back on the line, launch frames
      // are firm, and the forfeit follows models/lineBook.js orderCancelTerms
      // — the function every cancel dialog quotes.
      const terms = orderCancelTerms(state, order, absoluteWeek(state.year, state.week));
      if (!terms.allowed) {
        return {
          ...state,
          pendingToasts: [...(state.pendingToasts ?? []),
            { type: 'warning', icon: '🔒', title: 'Order is firm', message: terms.reason }],
        };
      }
      return {
        ...state,
        cash:          state.cash + terms.refund,
        pendingOrders: (state.pendingOrders ?? []).filter(o => o.id !== orderId),
      };
    }

    case 'RENAME_ORDER': {
      const name = (action.name ?? '').trim();
      if (!name) return state;
      return {
        ...state,
        pendingOrders: (state.pendingOrders ?? []).map(o =>
          o.id === action.orderId ? { ...o, name } : o
        ),
      };
    }

    case 'SET_ORDER_CABIN': {
      // action: { orderIds: [...], config }
      // Change the cabin an order still on the queue will be delivered with:
      // layout, seat grade, service and seat products are fitted on the line,
      // so the frame arrives ready to fly — no refit, no shop time. Orders
      // placed before the cabin designer reached the order form (Discord
      // 2026-11-11: "have to reconfigure everything immediately after each
      // delivery") were otherwise stuck with a post-delivery refit.
      // Each order pays the difference in line fitting (orderCabinChangeCost);
      // taking things out is free, as on a refit. A used-market order delivers
      // the tail as it was sold, and a freighter has no cabin: neither changes.
      const ids = new Set((Array.isArray(action.orderIds) ? action.orderIds : [action.orderId]).filter(Boolean));
      const cfg = action.config;
      if (ids.size === 0 || !cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return state;
      const pending = state.pendingOrders ?? [];
      const targets = pending.filter(o => ids.has(o.id) && !o.used);
      if (targets.length === 0) return state;
      const typeId = targets[0].typeId;
      if (targets.some(o => o.typeId !== typeId)) return state;
      const type = getAircraftType(typeId);
      if (!type || type.freighter) return state;
      const countsOk = ['firstClass', 'businessClass', 'premiumEconomy', 'economy']
        .every(k => cfg[k] == null || (Number.isInteger(cfg[k]) && cfg[k] >= 0));
      if (!countsOk || configSeatUnits(cfg) > (type.seats ?? 0) + 0.001) {
        return { ...state, error: `That cabin does not fit a ${type.name}.` };
      }
      const refused = refuseCabinProducts(state, cfg, type);
      if (refused) return refused;
      const cost = targets.reduce((sum, o) => sum + orderCabinChangeCost(o.config ?? newAircraftConfig(type), cfg), 0);
      if (cost > state.cash) {
        return { ...state, error: `Not enough cash to fit ${targets.length === 1 ? 'this cabin' : `${targets.length} cabins`} (${formatMoney(cost)}).` };
      }
      const changed = new Set(targets.map(o => o.id));
      let next = {
        ...state,
        cash: state.cash - cost,
        pendingOrders: pending.map(o => (changed.has(o.id) ? { ...o, config: cfg } : o)),
      };
      // A denser or lighter cabin moves range, so an order named to replace a
      // tail may no longer be able to take over its routes. Drop those tags
      // (the replacement picker will say why) rather than fail at delivery.
      const unfit = next.pendingOrders.filter(o =>
        changed.has(o.id) && o.replacesAircraftId && !replacementCompatibility(next, o, o.replacesAircraftId).ok);
      if (unfit.length > 0) {
        const drop = new Set(unfit.map(o => o.id));
        next = {
          ...next,
          pendingOrders: next.pendingOrders.map(o => {
            if (!drop.has(o.id)) return o;
            const { replacesAircraftId: _a, replacesName: _n, replaceDisposal: _d, ...rest } = o;
            return rest;
          }),
          pendingToasts: [...(next.pendingToasts ?? []), {
            type: 'warning', icon: '🔁', title: 'Replacement cleared',
            message: `${unfit.length === 1 ? `${unfit[0].name} can no longer` : `${unfit.length} orders can no longer`} take over the routes of the aircraft ${unfit.length === 1 ? 'it was' : 'they were'} replacing with this cabin.`,
          }],
        };
      }
      return next;
    }

    case 'RETIRE_AIRCRAFT': {
      const aircraft      = state.fleet.find(a => a.id === action.aircraftId);
      // Same reasoning as SELL_AIRCRAFT: retiring pledged metal would destroy
      // the security while the debt survives.
      if (isPledged(state, action.aircraftId)) {
        const why = 'This aircraft is pledged against an aircraft loan. Repay the loan to release it.';
        return {
          ...state,
          error: why,
          pendingToasts: [...(state.pendingToasts ?? []), {
            type: 'warning', title: '🔒 Pledged as collateral', message: why, duration: 9000,
          }],
        };
      }
      // Settle any live reserve covers involving this tail before removal.
      const settled       = settleCoversForRemoval(state, action.aircraftId);
      const updatedRoutes = settled.routes.filter(r => r.aircraftId !== action.aircraftId);
      const updatedCargo  = settled.cargoRoutes.filter(r => r.aircraftId !== action.aircraftId);
      const updatedFleet  = settled.fleet.filter(a => a.id !== action.aircraftId);
      const routeAircraftIds = new Set([...updatedRoutes, ...updatedCargo].map(r => r.aircraftId));
      const reStatusFleet = updatedFleet.map(a => ({
        ...a,
        // Preserve out-of-service statuses — a retirement elsewhere in the fleet
        // must not yank another tail out of its repair bay or heavy check.
        status: (a.status === 'retired' || isOutOfService(a))
          ? a.status
          : (routeAircraftIds.has(a.id) ? 'assigned' : 'idle'),
      }));
      // Early termination penalty: 50 % of remaining weekly lease × weeks left
      const type    = aircraft ? getAircraftType(aircraft.typeId) : null;
      const weeksLeft = aircraft?.leaseRemainingWeeks ?? 0;
      // Price off the rate this tail signed at, not today's table (Headwinds'
      // engine already did this; Tailwinds' copy had drifted).
      const leaseRate = aircraft?.weeklyLease ?? type?.weeklyLease ?? 0;
      const penalty = (aircraft?.ownershipType === 'lease' && weeksLeft > 0)
        ? Math.round(leaseRate * weeksLeft * 0.5)
        : 0;
      // The security deposit comes back when the aircraft does. It is a deposit,
      // not a fee: the termination penalty above is what makes an early return
      // expensive, and it is charged in full and unchanged. Tails that never
      // paid a deposit (the instant LEASE_AIRCRAFT path) carry 0 and get 0.
      const depositBack = aircraft?.ownershipType === 'lease'
        ? (aircraft.leaseDeposit ?? 0)
        : 0;
      return {
        ...state,
        cash:        state.cash - penalty + depositBack,
        fleet:       reStatusFleet,
        routes:      updatedRoutes,
        cargoRoutes: updatedCargo,
      };
    }

    case 'SCHEDULE_CHECK': {
      // action: { aircraftId, checkType: 'C'|'D', startNow?, startWeek? (absolute week) }
      const a = state.fleet.find(x => x.id === action.aircraftId);
      if (!a || a.status === 'retired' || isOutOfService(a)) return state;
      const mType = getAircraftType(a.typeId);
      if (!mType) return state;
      const ct     = action.checkType === 'D' ? 'D' : 'C';
      const curAbs = absoluteWeek(state.year, state.week);
      if (action.startNow) {
        // Best facility wins: hub discount or a certified jet base on this
        // aircraft's network, whichever is cheaper. They do not stack.
        const mfNow   = mroFactorsFor(resolveBaseFor(a, state.mroBases ?? {}, state.routes, state.cargoRoutes, curAbs));
        const hubFNow = aircraftHubMaintFactor(a.id, state.routes, state.cargoRoutes, state.hubs, state.charters ?? []);
        const facNow  = Math.min(hubFNow, ct === 'D' ? mfNow.dCostMult : mfNow.cCostMult);
        const cost = checkCost(mType, ct, { maintMod: a.maintMod ?? 1, laborMult: laborEffects(state.labor).maintenanceCostMultiplier, hubFactor: facNow });
        if (state.cash < cost) return { ...state, error: 'Not enough cash to start this check.' };
        const savedNow = ct === 'D' ? mfNow.dWeeksSaved : mfNow.cWeeksSaved;
        const dur = Math.max(1, checkDurationWeeks(mType, ct) - savedNow);
        return {
          ...state,
          cash:  state.cash - cost,
          fleet: state.fleet.map(x => x.id === a.id ? startCheck(x, ct, dur) : x),
        };
      }
      const startWeek = Math.max(curAbs, Math.min(curAbs + MAX_SCHEDULE_AHEAD_WEEKS, Math.round(Number(action.startWeek) || curAbs)));
      return {
        ...state,
        fleet: state.fleet.map(x => x.id === a.id ? { ...x, scheduledCheck: { type: ct, startWeek } } : x),
      };
    }

    case 'CANCEL_SCHEDULED_CHECK': {
      return { ...state, fleet: state.fleet.map(x => x.id === action.aircraftId ? { ...x, scheduledCheck: null } : x) };
    }

    // ─── Jet bases (MRO network) ─────────────────────────────────────────────
    // ─── Fuel farms (FUEL_OPERATIONS_PLAN.md §8) ─────────────────────
    // canTakeFarm() is the check the Stations table and Airport Detail show,
    // so the button's capex and reasons are the reducer's. A stake upgrades
    // to a farm for the difference.
    case 'BUY_FUEL_STAKE':
    case 'BUILD_FUEL_FARM': {
      const level = action.type === 'BUILD_FUEL_FARM' ? 2 : 1;
      const code  = action.code;
      const check = canTakeFarm(state, code, level);
      if (!check.ok) {
        return {
          ...state,
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            { type: 'warning', icon: '⛽', title: `${check.def?.name ?? 'Fuel farm'} at ${code} not taken`, message: check.reasons[0] },
          ],
        };
      }
      const abs = absoluteWeek(state.year, state.week);
      const farm = makeFarm(code, level, abs, check.fullCapex);
      return {
        ...state,
        cash: state.cash - check.capex,
        fuelFarms: { ...(state.fuelFarms ?? {}), [code]: farm },
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          {
            type: 'success', icon: '⛽',
            title: level === 2 ? `You own the fuel farm at ${code}` : `Consortium seat at ${code}`,
            message: level === 2
              ? `${formatMoney(check.capex)} spent. Your uplift here is ${Math.round(FARM_LEVELS[2].discount * FARM_LEVELS[2].rampFloor * 100)}% cheaper now, ${Math.round(FARM_LEVELS[2].discount * 100)}% once it beds in.`
              : `${formatMoney(check.capex)} spent. Your uplift here is ${Math.round(FARM_LEVELS[1].discount * 100)}% cheaper from next week.`,
            duration: 7000,
          },
        ],
      };
    }

    case 'CLOSE_FUEL_FARM': {
      const farms = state.fuelFarms ?? {};
      const farm  = farms[action.code];
      if (!farm) return state;
      const { [action.code]: _gone, ...rest } = farms;
      return {
        ...state,
        cash: state.cash + farmCloseRefund(farm),
        fuelFarms: rest,
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          { type: 'info', icon: '⛽', title: `${farmLevelDef(farm.level)?.name ?? 'Fuel farm'} at ${action.code} sold`,
            message: `${formatMoney(farmCloseRefund(farm))} recovered (${Math.round(farmCloseRefund(farm) / Math.max(1, farm.capex) * 100)}% of what you put in).` },
        ],
      };
    }

    // ─── Refinery (FUEL_OPERATIONS_PLAN.md §9) ──────────────────────
    // The endgame tier: a slice of the fuel bill moves off the jet index and
    // onto crude plus a refining cost. Capacity is fixed in litres at purchase
    // and never grows, so the share it covers falls as the airline does — and
    // the crack walk is seeded here, which is why an airline that never buys
    // one carries no crack index at all.
    case 'BUY_REFINERY': {
      const check = canBuyRefinery(state);
      if (!check.ok) {
        return {
          ...state,
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            { type: 'warning', icon: '🛢', title: 'Refinery not bought', message: check.reasons[0] },
          ],
        };
      }
      const abs = absoluteWeek(state.year, state.week);
      return {
        ...state,
        cash: state.cash - check.capex,
        refinery: makeRefinery(abs, weeklyLitresOf(state) * REFINERY_CAPACITY_SHARE),
        fuelPrice: { ...(state.fuelPrice ?? { index: 1.0, history: [] }), crack: state.fuelPrice?.crack ?? CRACK_BASE_INDEX },
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          {
            type: 'success', icon: '🛢',
            title: 'Refinery bought',
            message: `${formatMoney(check.capex)} spent. It commissions in ${REFINERY_BUILD_WEEKS} weeks and will refine about `
                   + `${Math.round(REFINERY_CAPACITY_SHARE * 100)}% of the fuel you burn today — priced off crude, not jet, `
                   + `so it wins when the crack spread is wide and loses when it collapses.`,
            duration: 9000,
          },
        ],
      };
    }

    case 'SELL_REFINERY': {
      const r = state.refinery;
      if (!r) return state;
      const proceeds = refinerySaleValue(r);
      const { refinery: _gone, ...rest } = state;
      return {
        ...rest,
        cash: state.cash + proceeds,
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          { type: 'info', icon: '🛢', title: 'Refinery sold',
            message: `${formatMoney(proceeds)} recovered of the ${formatMoney(r.capex)} you put in. Your whole fuel bill is back on the jet market.` },
        ],
      };
    }

    case 'BUILD_MRO_BASE': {
      // action: { code, level, families: [familyId] }
      const code  = action.code;
      const level = Math.max(1, Math.min(MRO_MAX_LEVEL, Math.round(Number(action.level) || 1)));
      const bases = state.mroBases ?? {};
      if (!code || bases[code]) return state;
      // Certifications are counted BEFORE the cash check, not clamped after it:
      // a base may be built certified for more families than its level includes,
      // at extraCertCapex each, so the count is an input to the quote.
      const fams = [...new Set((action.families ?? []).filter(Boolean))].slice(0, MRO_MAX_CERTS_PER_BASE);
      if (fams.length === 0) return { ...state, error: 'Certify at least one aircraft family.' };
      const check = canBuildBase(code, level, { bases, gates: state.gates ?? {}, cash: state.cash }, fams.length);
      if (!check.ok) return { ...state, error: check.reasons[0] };
      return {
        ...state,
        cash:     state.cash - check.capex,
        mroBases: { ...bases, [code]: makeBase(code, level, fams, absoluteWeek(state.year, state.week)) },
      };
    }

    case 'UPGRADE_MRO_BASE': {
      // Upgrades build IN PLACE — the existing level keeps working throughout.
      const code     = action.code;
      const bases    = state.mroBases ?? {};
      const existing = bases[code];
      if (!existing) return state;
      const level = Math.max(1, Math.min(MRO_MAX_LEVEL, Math.round(Number(action.level) || existing.level + 1)));
      const check = canBuildBase(code, level, { bases, gates: state.gates ?? {}, cash: state.cash });
      if (!check.ok) return { ...state, error: check.reasons[0] };
      const def = mroLevelDef(level);
      return {
        ...state,
        cash:     state.cash - check.capex,
        mroBases: { ...bases, [code]: { ...existing, upgradeTo: level, upgradeWeeksLeft: def.buildWeeks } },
      };
    }

    case 'ADD_BASE_CERTIFICATION': {
      // action: { code, familyId }
      const bases = state.mroBases ?? {};
      const base  = bases[action.code];
      const famId = action.familyId;
      if (!base || !famId) return state;
      const fams = base.families ?? [];
      if (fams.includes(famId)) return state;
      if (fams.length >= MRO_MAX_CERTS_PER_BASE) return { ...state, error: 'This base is certified for as many families as it can hold.' };
      const def = mroLevelDef(base.level);
      if (!def) return state;
      // Certifications beyond the level's included allowance cost capex + weekly opex.
      const capex = fams.length >= def.certsIncluded ? def.extraCertCapex : 0;
      if (state.cash < capex) return { ...state, error: 'Not enough cash to certify this family.' };
      return {
        ...state,
        cash:     state.cash - capex,
        mroBases: { ...bases, [action.code]: { ...base, families: [...fams, famId] } },
      };
    }

    case 'REMOVE_BASE_CERTIFICATION': {
      // action: { code, familyId }
      // The mirror of ADD_BASE_CERTIFICATION, and deliberately not its inverse:
      // certification capex is SUNK, so a drop refunds nothing. What it buys is
      // the extra-cert opex back (only past the level's included allowance —
      // see removeCertOpexSaved) and a slot under MRO_MAX_CERTS_PER_BASE.
      //
      // It is NOT blocked when aircraft still fly the family through this base.
      // Walking away from a family you no longer want to pay for is a legitimate
      // move, and a base whose fleet has been sold is exactly the case this
      // exists for; the UI quotes baseRelianceMap and asks before dispatching.
      // A base may legally end up certified for nothing: it covers no aircraft
      // and still pays its level opex, which is the player's call to make.
      const bases = state.mroBases ?? {};
      const base  = bases[action.code];
      const famId = action.familyId;
      if (!base || !famId) return state;
      const fams = base.families ?? [];
      if (!fams.includes(famId)) return state;
      return {
        ...state,
        mroBases: { ...bases, [action.code]: { ...base, families: fams.filter(f => f !== famId) } },
      };
    }

    case 'SET_BASE_PARTS_POOL': {
      const bases = state.mroBases ?? {};
      const base  = bases[action.code];
      if (!base) return state;
      return {
        ...state,
        mroBases: { ...bases, [action.code]: { ...base, partsPool: clampPartsPool(action.pool) } },
      };
    }

    case 'CLOSE_MRO_BASE': {
      const bases = state.mroBases ?? {};
      const base  = bases[action.code];
      if (!base) return state;
      const rest = { ...bases };
      delete rest[action.code];
      return { ...state, cash: state.cash + closeRefund(base), mroBases: rest };
    }

    // ─── Onboard connectivity (Wi-Fi retrofit) ───────────────────────────────
    // The only per-tail RETROFIT in the game besides a cabin reconfigure. Bulk
    // by design: nobody fits connectivity one aircraft at a time, and the Fleet
    // page applies it to a selection. Aircraft already fitted are silently
    // skipped rather than charged again, which is why the quote comes from
    // canRetrofitWifi() — the same function the UI shows the player, so the
    // number on the button is the number the reducer takes.
    case 'INSTALL_WIFI': {
      { const refused = refuseEraFeature(state, 'wifi'); if (refused) return refused; }
      const ids = [...new Set((action.aircraftIds ?? (action.aircraftId ? [action.aircraftId] : [])).filter(Boolean))];
      if (ids.length === 0) return state;
      const targets = (state.fleet ?? []).filter(a => ids.includes(a.id));
      if (targets.length === 0) return state;

      // Unfittable airframes are filtered inside canRetrofitWifi, so `capex`
      // and `eligible` here already exclude them and the refusal message
      // explains why rather than quoting a price for the impossible.
      const check = canRetrofitWifi(targets, state.cash);
      if (!check.ok) {
        return {
          ...state,
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            {
              type: 'warning', icon: '📶',
              title: 'Wi-Fi not fitted',
              // Only quote a price when there is something to buy. When every
              // selected tail is already fitted the capex is 0, and "costs $0;
              // you have $X" reads as a bug rather than as "nothing to do".
              message: check.eligible.length === 0
                ? check.reasons[0]
                : `${check.reasons[0]} Fitting ${check.eligible.length} aircraft costs `
                  + `${formatMoney(check.capex)}; you have ${formatMoney(state.cash)}.`,
            },
          ],
        };
      }

      const fitted = new Set(check.eligible.map(a => a.id));
      return {
        ...state,
        cash:  state.cash - check.capex,
        fleet: state.fleet.map(a => (fitted.has(a.id) ? { ...a, hasWifi: true } : a)),
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          {
            type: 'success', icon: '📶',
            title: fitted.size === 1 ? 'Wi-Fi fitted' : `Wi-Fi fitted to ${fitted.size} aircraft`,
            message: `${formatMoney(check.capex)} spent. Set what you charge for it on the `
                   + `Ancillaries tab — the fee is airline-wide.`,
            duration: 6000,
          },
        ],
      };
    }

    // ─── Airport lounges ─────────────────────────────────────────────────────
    // ─── Fuel-efficiency programme (FUEL_OPERATIONS_PLAN.md §6) ──────────
    // Airline-wide burn levers. canActivateProgramme() is the same check the
    // Fuel tab shows, so the capex on the toggle is the capex taken here.
    // Switching off is free and immediate; switching on again pays the
    // one-off again. The burn itself is applied by tickPrep through
    // utils/fuelOps.js — nothing here touches fuel numbers.
    case 'SET_FUEL_PROGRAMME': {
      const def = FUEL_PROGRAMME_MAP[action.id];
      if (!def) return state;
      const current = state.fuelProgrammes ?? {};
      const wantOn  = action.active === true;
      const isOn    = current[def.id]?.active === true;
      if (wantOn === isOn) return state;
      if (!wantOn) {
        const { [def.id]: _off, ...rest } = current;
        return { ...state, fuelProgrammes: rest };
      }
      const check = canActivateProgramme(state, def.id);
      if (!check.ok) {
        return {
          ...state,
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            { type: 'warning', icon: '⛽', title: `${def.label} not started`, message: check.reason },
          ],
        };
      }
      return {
        ...state,
        cash: state.cash - check.capex,
        fuelProgrammes: {
          ...current,
          [def.id]: { active: true, sinceAbsWeek: absoluteWeek(state.year, state.week), paid: check.capex },
        },
        ...(check.capex > 0 ? {
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            { type: 'success', icon: '⛽', title: `${def.label} started`,
              message: `${formatMoney(check.capex)} spent. Burn falls ${(def.burn * 100).toFixed(1)}% from next week.`, duration: 6000 },
          ],
        } : {}),
      };
    }

    // ─── Winglet retrofit (FUEL_OPERATIONS_PLAN.md §6.2) ──────────────
    // The INSTALL_WIFI shape: bulk ids, one quote helper shared with the UI,
    // capex taken once, the tail's fuelMod/rangeMod folded exactly as an
    // order-time fit would have folded them.
    case 'RETROFIT_WINGTIPS': {
      const ids = [...new Set((action.aircraftIds ?? (action.aircraftId ? [action.aircraftId] : [])).filter(Boolean))];
      if (ids.length === 0) return state;
      const targets = (state.fleet ?? []).filter(a => ids.includes(a.id));
      if (targets.length === 0) return state;
      const check = canRetrofitWingtips(targets, state.cash);
      if (!check.ok) {
        return {
          ...state,
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            {
              type: 'warning', icon: '🪶',
              title: 'Wingtips not fitted',
              message: check.eligible.length === 0
                ? check.reasons[0]
                : `${check.reasons[0]} Fitting ${check.eligible.length} aircraft costs `
                  + `${formatMoney(check.capex)}; you have ${formatMoney(state.cash)}.`,
            },
          ],
        };
      }
      const fitted = new Set(check.eligible.map(a => a.id));
      return {
        ...state,
        cash:  state.cash - check.capex,
        fleet: state.fleet.map(a => (fitted.has(a.id) ? fitWingtips(a) : a)),
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          {
            type: 'success', icon: '🪶',
            title: fitted.size === 1 ? 'Wingtips fitted' : `Wingtips fitted to ${fitted.size} aircraft`,
            message: `${formatMoney(check.capex)} spent. Burn on those tails falls from next week.`,
            duration: 6000,
          },
        ],
      };
    }

    // Freighter conversion of owned passenger frames (data/conversions.js,
    // claude/p2f-conversion.md). canConvertToFreighter is the Fleet screen's
    // quote: the same capex, the same slot weeks. A tail still flying routes is
    // refused unless the player chose "close its routes and convert"
    // (closeRoutes) — then they go exactly as SELL_AIRCRAFT takes them, covers
    // handed back to their originals first.
    case 'CONVERT_TO_FREIGHTER': {
      const ids = [...new Set((action.aircraftIds ?? (action.aircraftId ? [action.aircraftId] : [])).filter(Boolean))];
      if (ids.length === 0) return state;
      const targets = (state.fleet ?? []).filter(a => ids.includes(a.id));
      if (targets.length === 0) return state;
      // A passenger airline can't turn its aircraft into freighters.
      if (startingKind(state) === 'pax') return state;
      const closeRoutes = action.closeRoutes === true;
      // Production-line games: the rivals' line bookings, as every order sees them.
      const quote = canConvertToFreighter(withLineBook(state, absoluteWeek(state.year ?? 1, state.week ?? 1)), targets, { closeRoutes });
      if (!quote.ok) {
        return {
          ...state,
          pendingToasts: [
            ...(state.pendingToasts ?? []),
            {
              type: 'warning', icon: '📦',
              title: 'Conversion not started',
              message: quote.eligible.length === 0
                ? quote.reasons[0]
                : `${quote.reasons[0]} Converting ${quote.eligible.length} aircraft costs `
                  + `${formatMoney(quote.capex)}; you have ${formatMoney(state.cash)}.`,
            },
          ],
        };
      }
      const absWeek = absoluteWeek(state.year ?? 1, state.week ?? 1);
      let working = state;
      if (closeRoutes) {
        for (const a of quote.eligible) {
          const settled = settleCoversForRemoval(working, a.id);
          working = {
            ...working,
            fleet:       settled.fleet,
            routes:      settled.routes.filter(r => r.aircraftId !== a.id),
            cargoRoutes: settled.cargoRoutes.filter(r => r.aircraftId !== a.id),
          };
        }
      }
      const converting = new Set(quote.eligible.map(a => a.id));
      const n = converting.size;
      const latest = Math.max(...quote.eligible.map(a => quote.byId[a.id].readyInWeeks));
      return {
        ...working,
        cash:  state.cash - quote.capex,
        fleet: working.fleet.map(a => (converting.has(a.id) ? startConversion(a, quote.byId[a.id], absWeek) : a)),
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          {
            type: 'success', icon: '📦',
            title: n === 1 ? `Conversion started: ${quote.eligible[0].name}` : `${n} aircraft into freighter conversion`,
            message: `${formatMoney(quote.capex)} spent. `
              + (n === 1 ? `Back as a freighter in ${latest} weeks.` : `The last is back as a freighter in ${latest} weeks.`)
              + (quote.routesToClose > 0 ? ` ${quote.routesToClose} route${quote.routesToClose === 1 ? '' : 's'} closed.` : ''),
            duration: 7000,
          },
        ],
      };
    }

    case 'BUILD_LOUNGE': {
      { const refused = refuseEraFeature(state, 'lounges'); if (refused) return refused; }
      const code    = action.code;
      const lounges = state.lounges ?? {};
      const check   = canBuildLounge(code, { lounges, gates: state.gates ?? {}, cash: state.cash });
      if (!check.ok) return { ...state, error: check.reasons[0] };
      return {
        ...state,
        cash:    state.cash - check.capex,
        lounges: { ...lounges, [code]: makeLounge(code, absoluteWeek(state.year, state.week)) },
        // Building your first lounge activates the access policy with both doors
        // shut — free access is a decision, not a default, and switching it on
        // costs servicing on every guest who walks in.
        loungePolicy: state.loungePolicy ?? normalizeLoungePolicy(null),
      };
    }

    case 'CLOSE_LOUNGE': {
      const lounges = state.lounges ?? {};
      const lounge  = lounges[action.code];
      if (!lounge) return state;
      const rest = { ...lounges };
      delete rest[action.code];
      return { ...state, cash: state.cash + loungeCloseRefund(lounge), lounges: rest };
    }

    // ─── Ground handling stations ───────────────────────────────────────────
    // Self-handling at ONE airport (data/groundStation.js). No era lock: airlines
    // have loaded their own bags since the first DC-3.
    case 'BUILD_GROUND_STATION': {
      // action: { code, level }
      const code     = action.code;
      const level    = Math.max(1, Math.min(GROUND_STATION_MAX_LEVEL, Math.round(Number(action.level) || 1)));
      const stations = state.groundStations ?? {};
      if (!code || stations[code]) return state;
      const check = canBuildStation(code, level, { stations, gates: state.gates ?? {}, cash: state.cash });
      if (!check.ok) return { ...state, error: check.reasons[0] };
      return {
        ...state,
        cash:           state.cash - check.capex,
        groundStations: { ...stations, [code]: makeStation(code, level, absoluteWeek(state.year, state.week)) },
      };
    }

    case 'UPGRADE_GROUND_STATION': {
      // Upgrades build IN PLACE — the existing level keeps handling throughout.
      const code     = action.code;
      const stations = state.groundStations ?? {};
      const existing = stations[code];
      if (!existing) return state;
      const level = Math.max(1, Math.min(GROUND_STATION_MAX_LEVEL, Math.round(Number(action.level) || existing.level + 1)));
      const check = canBuildStation(code, level, { stations, gates: state.gates ?? {}, cash: state.cash });
      if (!check.ok) return { ...state, error: check.reasons[0] };
      const def = stationLevelDef(level);
      return {
        ...state,
        cash:           state.cash - check.capex,
        groundStations: { ...stations, [code]: { ...existing, upgradeTo: level, upgradeWeeksLeft: def.buildWeeks } },
      };
    }

    case 'CLOSE_GROUND_STATION': {
      const stations = state.groundStations ?? {};
      const station  = stations[action.code];
      if (!station) return state;
      const rest = { ...stations };
      delete rest[action.code];
      return { ...state, cash: state.cash + stationCloseRefund(station), groundStations: rest };
    }

    // ─── Catering contracts ─────────────────────────────────────────────────
    // A commitment, not a building: no capex, no construction. Signing locks
    // this week's book rate for the term; breaking early costs 35% of the
    // remaining spend (data/cateringContracts.js). The state key is written
    // only when non-empty, like groundStations, for golden parity with HW.
    case 'SIGN_CATERING_CONTRACT': {
      // action: { supplierId, years }
      const contracts = state.cateringContracts ?? {};
      const years = Math.round(Number(action.years) || 0);
      const check = canSignCatering(action.supplierId, years, contracts);
      if (!check.ok) return { ...state, error: check.reasons[0] };
      const c = makeCateringContract(action.supplierId, years, absoluteWeek(state.year, state.week));
      if (!c) return state;
      return { ...state, cateringContracts: { ...contracts, [c.id]: c } };
    }

    case 'BREAK_CATERING_CONTRACT': {
      const contracts = state.cateringContracts ?? {};
      const c = contracts[action.id];
      if (!c) return state;
      const spend = state.lastReport?.cateringContractSpend?.[c.id] ?? 0;
      const penalty = cateringBreakCost(c, absoluteWeek(state.year, state.week), spend);
      const rest = { ...contracts };
      delete rest[c.id];
      const { cateringContracts: _drop, ...without } = state;
      return {
        ...(Object.keys(rest).length > 0 ? { ...state, cateringContracts: rest } : without),
        cash: state.cash - penalty,
      };
    }

    // ─── Travel partnerships (data/travelPartners.js) ───────────────────────
    // New games only (state.partnershipsWorld, set at START_GAME). A signing records the contract; the first
    // instalment is charged by the week's tick so it lands on the P&L. Keys are
    // written only when non-empty, like cateringContracts, for golden parity.
    case 'SIGN_TRAVEL_PARTNER': {
      const id = action.partnerId;
      const absWeek = absoluteWeek(state.year, state.week);
      const partners = state.travelPartners ?? {};
      // Fees already signed for but not yet charged are spoken for.
      const pending = dueTravelInstalments(partners, absWeek).reduce((s, d) => s + d.amount, 0);
      const check = canSignTravelPartner(id, {
        partners, memory: state.travelPartnerMemory, absWeek,
        reputation: state.lastReport?.reputationScore ?? 0,
        cash: (state.cash ?? 0) - pending,
        worldOn: state.partnershipsWorld === true,
      });
      if (!check.ok) return { ...state, error: check.reasons[0] };
      const c = makeTravelPartnerContract(id, absWeek, {
        annualFee: check.fee, happiness: travelSignHappiness(state.travelPartnerMemory, id),
      });
      if (!c) return state;
      const memory = { ...(state.travelPartnerMemory ?? {}) };
      delete memory[id];
      const { travelPartnerMemory: _m, ...rest } = state;
      return {
        ...rest,
        ...(Object.keys(memory).length > 0 ? { travelPartnerMemory: memory } : {}),
        travelPartners: { ...partners, [id]: c },
      };
    }

    case 'RENEW_TRAVEL_PARTNER': {
      // Inside the renewal window only. Locks today's offer (priced by today's
      // happiness); the new 2-year term starts when the current one ends.
      const c = state.travelPartners?.[action.partnerId];
      if (!c) return state;
      const absWeek = absoluteWeek(state.year, state.week);
      if (!inTravelRenewalWindow(c, absWeek)) {
        return { ...state, error: 'Renewals open 8 weeks before the contract ends.' };
      }
      const offer = travelRenewalOffer(c, absWeek);
      if (offer.refuses) {
        return { ...state, error: `${TRAVEL_PARTNER_MAP[c.partnerId]?.name ?? 'The partner'} won’t renew.` };
      }
      return {
        ...state,
        travelPartners: { ...state.travelPartners,
          [action.partnerId]: { ...c, renewal: { annualFee: offer.annualFee, tighten: offer.tighten } } },
      };
    }

    case 'BREAK_TRAVEL_PARTNER': {
      // Half the unpaid instalment(s), a reputation hit weighted by prominence,
      // and the partner remembers (re-signing starts at 40). Breaking is the
      // airline's choice, so no 5-year cooldown — that is for a partner that
      // leaves YOU.
      const c = state.travelPartners?.[action.partnerId];
      if (!c) return state;
      const p = TRAVEL_PARTNER_MAP[c.partnerId];
      const cost = travelBreakCost(c);
      const rest = { ...state.travelPartners };
      delete rest[action.partnerId];
      const { travelPartners: _drop, ...without } = state;
      return {
        ...(Object.keys(rest).length > 0 ? { ...state, travelPartners: rest } : without),
        cash: state.cash - cost,
        reputationPenalty: Math.min(REP_PENALTY_MAX,
          (state.reputationPenalty ?? 0) + TP_REP_BREAK_PER_PROM * (p?.prominence ?? 1)),
        travelPartnerMemory: {
          ...(state.travelPartnerMemory ?? {}),
          [action.partnerId]: { rejoinHappiness: Math.min(TP_REJOIN_HAPPINESS, Math.round(c.happiness ?? TP_REJOIN_HAPPINESS)) },
        },
      };
    }

    case 'SET_TRAVEL_PARTNER_AUTORENEW': {
      // { partnerId | 'all', on }
      const partners = state.travelPartners;
      if (!partners) return state;
      const on = action.on !== false;
      const ids = action.partnerId === 'all' ? Object.keys(partners) : [action.partnerId];
      const next = { ...partners };
      for (const id of ids) if (next[id]) next[id] = { ...next[id], autoRenew: on };
      return { ...state, travelPartners: next };
    }

    case 'SET_LOUNGE_POLICY': {
      // Partial updates: the UI toggles one switch at a time.
      const current = normalizeLoungePolicy(state.loungePolicy);
      return {
        ...state,
        loungePolicy: normalizeLoungePolicy({
          loyaltyAccess:  action.loyaltyAccess  ?? current.loyaltyAccess,
          allianceAccess: action.allianceAccess ?? current.allianceAccess,
        }),
      };
    }

    case 'SET_RESERVE': {
      // Station an idle aircraft as a reserve at one of YOUR hubs/focus cities.
      // While stationed it pays a readiness premium + weekly parking fee (see
      // data/reserve.js) and the weekly tick auto-dispatches it onto the routes
      // of any same-type aircraft that goes out of service at that base.
      const a = state.fleet.find(x => x.id === action.aircraftId);
      const code = action.baseCode;
      if (!a || a.status !== 'idle' || isOutOfService(a)) return state;
      if ((state.hubs ?? {})[code] == null) return state;   // must be an own hub or focus city (tier 0 valid)
      return {
        ...state,
        fleet: state.fleet.map(x => x.id === a.id ? { ...x, reserveBase: code } : x),
      };
    }

    case 'CLEAR_RESERVE': {
      // Free. If the tail is mid-cover, the cover simply runs to its natural
      // end (route markers are the source of truth); it just won't be
      // dispatched again.
      return {
        ...state,
        fleet: state.fleet.map(x => x.id === action.aircraftId ? { ...x, reserveBase: null } : x),
      };
    }

    case 'SELL_AIRCRAFT': {
      // Sell an owned aircraft at NAV minus 5% selling & admin fee.
      const aircraft      = state.fleet.find(a => a.id === action.aircraftId);
      // Only OWNED aircraft can be sold — leased tails go back via
      // RETIRE_AIRCRAFT, which charges the early-termination penalty. Without
      // this, selling a leased plane pays out the full purchase-price NAV of an
      // aeroplane that was never bought.
      if (!aircraft || aircraft.ownershipType !== 'owned') return state;
      // A tail pledged against aircraft finance is the lender's security. Selling
      // it would hand the player the cash AND leave the loan standing against
      // nothing — the oldest trick in asset-backed lending.
      if (isPledged(state, action.aircraftId)) {
        const loan = loanSecuredOn(state, action.aircraftId);
        const why = `This aircraft is pledged against ${loan ? `a $${loan.principal.toLocaleString()} aircraft loan` : 'an aircraft loan'}. Repay the loan to release it.`;
        // A toast as well as state.error: solo has no consumer for `error`, and
        // this is a refusal a player can walk straight into from the Fleet screen.
        return {
          ...state,
          error: why,
          pendingToasts: [...(state.pendingToasts ?? []), {
            type: 'warning', title: '🔒 Pledged as collateral', message: why, duration: 9000,
          }],
        };
      }
      const type          = aircraft ? getAircraftType(aircraft.typeId) : null;
      const sellAbsWeek   = absoluteWeek(state.year, state.week);
      // tailBookValue: price × valueRemaining, plus a freighter conversion's
      // capex (data/overhead.js) — the same book airframeNAV reads.
      const nav           = Math.round(tailBookValue(aircraft, type) * maintNavMultiplier(aircraft, sellAbsWeek));
      const fee           = Math.round(nav * 0.05);
      const proceeds      = nav - fee;
      const settled       = settleCoversForRemoval(state, action.aircraftId);
      const updatedRoutes = settled.routes.filter(r => r.aircraftId !== action.aircraftId);
      const updatedCargo  = settled.cargoRoutes.filter(r => r.aircraftId !== action.aircraftId);
      const updatedFleet  = settled.fleet.filter(a => a.id !== action.aircraftId);
      const routeAircraftIds = new Set([...updatedRoutes, ...updatedCargo].map(r => r.aircraftId));
      const reStatusFleet = updatedFleet.map(a => ({
        ...a,
        // Preserve out-of-service statuses (see RETIRE_AIRCRAFT note).
        status: (a.status === 'retired' || isOutOfService(a))
          ? a.status
          : (routeAircraftIds.has(a.id) ? 'assigned' : 'idle'),
      }));
      return {
        ...state,
        cash:        state.cash + proceeds,
        fleet:       reStatusFleet,
        routes:      updatedRoutes,
        cargoRoutes: updatedCargo,
      };
    }

    case 'TRANSFER_ROUTES': {
      // Move EVERY route (pax + cargo) from one aircraft to an idle compatible
      // tail — routes keep their identity (weeksOpen ramp, pricing, season), so
      // swapping a new delivery in for a leased plane costs nothing but the click.
      const { fromAircraftId, toAircraftId } = action;
      if (!transferCompatibility(state, fromAircraftId, toAircraftId).ok) return state;
      // transferCompatibility has range-checked every leg against the new tail,
      // so any out-of-range flag on the moved routes is resolved — drop it now
      // rather than leaving the badge up until the next tick.
      const move = r => {
        if (r.aircraftId !== fromAircraftId) return r;
        const { rangeStranded: _fixed, ...rest } = r;
        return { ...rest, aircraftId: toAircraftId };
      };
      return {
        ...state,
        routes:      state.routes.map(move),
        cargoRoutes: (state.cargoRoutes ?? []).map(move),
        fleet: state.fleet.map(a =>
          a.id === toAircraftId   ? withRouteStatus(a, 'assigned', { reserveBase: null }) :
          a.id === fromAircraftId ? withRouteStatus(a, 'idle')                            : a),
      };
    }

    case 'REASSIGN_ROUTE': {
      // Move ONE route to another tail. The route keeps its identity — id,
      // weeksOpen ramp, pricing, season, catering — so the pair does not
      // re-enter its maturity ramp and no launch cost is charged. That is the
      // whole point: closing and re-opening cost both.
      const { routeId, toAircraftId } = action;
      if (!reassignCompatibility(state, routeId, toAircraftId).ok) return state;
      // A route joining a tail that already flies something (a route, freight
      // or a charter) drops its pinned timetable (models/schedule.js) and goes
      // back to automatic: its times were fitted round another aircraft's week,
      // and kept they'd knock the new tail's own pins back to automatic.
      // Cosmetic only.
      const targetBusy = [...(state.routes ?? []), ...(state.cargoRoutes ?? []), ...activeCharterOps(state.charters ?? [])]
        .some(r => r.aircraftId === toAircraftId && r.id !== routeId);
      // reassignCompatibility has already refused a tail that cannot reach every
      // leg, so the destination is known-good: drop any out-of-range flag now
      // rather than leaving the badge up until the next tick.
      const move = r => {
        if (r.id !== routeId) return r;
        const { rangeStranded: _fixed, ...kept } = r;
        const { schedule: _times, ...rest } = kept;
        // A hold (peak-hour games) belongs to the route, not to the old week.
        const held = kept.schedule?.hold != null ? { schedule: { hold: kept.schedule.hold } } : {};
        return { ...(targetBusy ? { ...rest, ...held } : kept), aircraftId: toAircraftId };
      };
      const nextRoutes = (state.routes ?? []).map(move);
      const nextCargo  = (state.cargoRoutes ?? []).map(move);
      const stillFlying = (id) =>
        nextRoutes.some(r => r.aircraftId === id) || nextCargo.some(r => r.aircraftId === id);
      const fromId = ((state.routes ?? []).find(r => r.id === routeId)
                   ?? (state.cargoRoutes ?? []).find(r => r.id === routeId))?.aircraftId;
      return {
        ...state,
        routes:      nextRoutes,
        cargoRoutes: nextCargo,
        fleet: state.fleet.map(a => {
          // Taking a route puts a reserve back into normal service — it is no
          // longer standing by for anyone.
          if (a.id === toAircraftId) return withRouteStatus(a, 'assigned', { reserveBase: null });
          // The donor only goes idle if it gave up its last route.
          if (a.id === fromId) return withRouteStatus(a, stillFlying(a.id) ? 'assigned' : 'idle');
          return a;
        }),
      };
    }

    // ─── Bulk fleet actions ─────────────────────────────────────────────────
    // One decision, one write. The Fleet page used to loop a single action per
    // aircraft, which in multiplayer is N authoritative round-trips — slow, and
    // a failure partway leaves a partly-applied result underneath a dialog that
    // promised one outcome ("Sell 18 aircraft — proceeds $X"). CLOSE_ROUTES was
    // batched for exactly this reason; these follow it.
    //
    // Each FOLDS the single-aircraft case rather than reimplementing it, so
    // reserve settlement, lease penalties, cover teardown and status
    // recomputation cannot drift from the one-at-a-time path.
    // ── Tankering (FUEL_OPERATIONS_PLAN.md §7.2) ─────────────────────
    // action: { routeId, mode: 'auto' | 'off' } — passenger or cargo route.
    // 'auto' lets the sims carry return fuel out of the cheap end whenever the
    // spread beats the carrying penalty and the tanks allow; the decision is
    // re-made every tick. No cash changes hands; the setting is the whole act.
    case 'SET_ROUTE_TANKERING': {
      const mode = action.mode === 'auto' ? 'auto' : 'off';
      const apply = (r) => (r.id === action.routeId ? { ...r, tankering: mode } : r);
      const inPax   = (state.routes ?? []).some(r => r.id === action.routeId);
      const inCargo = (state.cargoRoutes ?? []).some(r => r.id === action.routeId);
      if (!inPax && !inCargo) return state;
      return {
        ...state,
        ...(inPax   ? { routes:      state.routes.map(apply) } : {}),
        ...(inCargo ? { cargoRoutes: state.cargoRoutes.map(apply) } : {}),
      };
    }

    case 'SELL_AIRCRAFT_BULK':
    case 'RETIRE_AIRCRAFT_BULK':
    case 'SCHEDULE_CHECKS':
    case 'BUY_OUT_LEASES':
    case 'EXTEND_LEASES': {
      const singleOf = {
        SELL_AIRCRAFT_BULK:   'SELL_AIRCRAFT',
        RETIRE_AIRCRAFT_BULK: 'RETIRE_AIRCRAFT',
        SCHEDULE_CHECKS:      'SCHEDULE_CHECK',
        BUY_OUT_LEASES:       'BUY_OUT_LEASE',
        EXTEND_LEASES:        'EXTEND_LEASE',
      };
      const single = singleOf[action.type];
      const ids = [...new Set(action.aircraftIds ?? [])].filter(Boolean);
      if (ids.length === 0) return state;
      let next = state;
      let applied = 0, skipped = 0;
      const sales = [];
      for (const aircraftId of ids) {
        const res = reducer(next, { ...action, type: single, aircraftId });
        // A refusal is either "nothing changed" or "an error was raised" (the
        // check case reports insufficient cash that way). Neither aborts the
        // batch: 7 of 12 checks starting before the money runs out is the
        // honest outcome, and the count comes back so the UI can say so. The
        // error itself is dropped — state.error is sticky, and one skipped
        // aircraft must not leave a permanent banner.
        if (res === next || (res.error && res.error !== next.error)) { skipped += 1; continue; }
        next = res;
        applied += 1;
        if (single === 'SELL_AIRCRAFT' && next.lastSale) sales.push(next.lastSale);
      }
      if (applied === 0) return state;
      return {
        ...next,
        // Every tail that actually sold. The used-market listing hook reads
        // `lastSale`, which alone would list only the final one of a batch.
        ...(sales.length ? { lastSales: sales, lastSale: sales[sales.length - 1] } : {}),
        bulkResult: { action: action.type, requested: ids.length, applied, skipped },
      };
    }

    case 'CONFIGURE_AIRCRAFT': {
      // action: { aircraftId, config, reconfCost }
      // A refit is shop work: the cabin is stripped and refitted with the tail
      // out of service, which is what the modal has always promised and what
      // nothing here used to do. Downtime is priced by refitWeeks() from the
      // size of the change and the airframe; the cost is re-derived here from
      // the SAME function the modal quotes, so the two cannot drift.
      const target = state.fleet.find(a => a.id === action.aircraftId);
      if (!target || !action.config || typeof action.config !== 'object') return state;
      // Already in a heavy check or grounded by a failure: taking the hangar
      // slot for a cabin job would cancel the check (or wipe the AOG clock) and
      // hand the player back an airframe that never had the work done.
      if (isOutOfService(target)) {
        return { ...state, error: `${target.name ?? 'That aircraft'} is out of service — it cannot start a cabin refit until it is back.` };
      }
      const cfgType    = getAircraftType(target.typeId);
      const refusedProduct = refuseCabinProducts(state, action.config, cfgType);
      if (refusedProduct) return refusedProduct;
      const cfgCurrent = target.config ?? defaultConfig(cfgType?.seats ?? 100);
      const cost       = calcReconfCost(cfgCurrent, action.config);
      if (cost > state.cash) {
        return { ...state, error: `Not enough cash for that refit (${formatMoney(cost)}).` };
      }
      const refitDown = refitWeeks(cfgType, cfgCurrent, action.config);
      return {
        ...state,
        cash:  state.cash - cost,
        fleet: state.fleet.map(a => (
          a.id === action.aircraftId
            ? {
                ...a,
                config: action.config,
                ...(refitDown > 0
                  ? { status: 'grounded', groundedWeeksLeft: refitDown, groundedReason: 'refit' }
                  : {}),
              }
            : a
        )),
      };
    }

    case 'SAVE_CABIN_TEMPLATE': {
      // action: { name, typeId, config }
      const name = (action.name ?? '').trim();
      if (!name || !action.typeId || !action.config) return state;
      const templates = state.cabinTemplates ?? [];
      // Same name + same type overwrites the existing template
      const existing = templates.find(t => t.typeId === action.typeId && t.name.toLowerCase() === name.toLowerCase());
      const template = {
        id:     existing?.id ?? uid(),
        name,
        typeId: action.typeId,
        config: { ...action.config },
      };
      return {
        ...state,
        cabinTemplates: existing
          ? templates.map(t => (t.id === existing.id ? template : t))
          : [...templates, template],
      };
    }

    case 'DELETE_CABIN_TEMPLATE': {
      return {
        ...state,
        cabinTemplates: (state.cabinTemplates ?? []).filter(t => t.id !== action.templateId),
      };
    }

    case 'RENAME_AIRCRAFT': {
      return {
        ...state,
        fleet: state.fleet.map(a =>
          a.id === action.aircraftId ? { ...a, name: action.name } : a
        ),
      };
    }

    case 'SET_BRANDING': {
      // Update airline name / logo / accent colour mid-game. Only fields that
      // are provided are changed; customLogo may be explicitly set to null to
      // clear an uploaded image and fall back to the chosen preset.
      const next = { ...state };
      if (typeof action.airlineName === 'string' && action.airlineName.trim()) {
        next.airlineName = action.airlineName.trim();
      }
      if (typeof action.logoId === 'string')   next.logoId    = action.logoId;
      if (typeof action.logoColor === 'string') next.logoColor = action.logoColor;
      if ('customLogo' in action)              next.customLogo = action.customLogo ?? null;
      // Uploaded tail (components/TailPicker.jsx): same contract — null clears
      // back to the designed fin.
      if ('customTail' in action)              next.customTail = action.customTail ?? null;
      // Tile colour and airline code: null clears back to the default (dark
      // tile / code derived from the name); anything invalid is ignored.
      if ('logoBg' in action) {
        if (action.logoBg == null) next.logoBg = null;
        else if (cleanHex(action.logoBg)) next.logoBg = cleanHex(action.logoBg);
      }
      if ('airlineCode' in action) {
        if (action.airlineCode == null || action.airlineCode === '') next.airlineCode = null;
        else if (normalizeAirlineCode(action.airlineCode)) next.airlineCode = normalizeAirlineCode(action.airlineCode);
      }
      // Livery (data/livery.js): a whole paint scheme at a time, normalised so
      // the save only ever holds valid colours/styles. `livery: null` clears it
      // back to the default derived from the logo colour (liveryFor). Absent →
      // untouched, so a name-only rebrand keeps the paint.
      if ('livery' in action) {
        if (action.livery === null) delete next.livery;
        else if (isLiveryShaped(action.livery)) next.livery = normalizeLivery(action.livery, next.logoColor);
      }
      return next;
    }

    case 'SET_CUSTOM_LIVERY': {
      // A painted side view for one aircraft template (data/customLivery.js):
      // { templateId, image } sets it, image null removes it. One template per
      // action so a request never carries more than one image. A refused
      // upload (bad image, too many types) leaves the state as it was.
      const { templateId, image = null } = action;
      if (customLiveryDenial(state.customLiveries, templateId, image)) return state;
      return { ...state, customLiveries: withCustomLivery(state.customLiveries, templateId, image) };
    }

    case 'ADD_ROUTE': {
      // ── Every rejection lives in addRouteBlockReason() ────────────────────────
      // Single source of truth for "can this route open?", shared with the UI so a
      // blocked click always gets an explanation instead of a silent no-op. Range,
      // regulation, block-hours, connectivity, gates, slots and cash are all there.
      if (addRouteBlockReason(state, action)) return state;

      // Frequency must be a positive integer.
      const weeklyFrequency = Math.max(1, Math.round(Number(action.weeklyFrequency) || 0));

      const dist = routeDistanceKm(action.origin, action.destination);

      // ── Seasonal window ──────────────────────────────────────────────────────
      // action.season = { months:[1..12] } | null (year-round).
      const newSeason = (Array.isArray(action.season?.months) && action.season.months.length > 0)
        ? { months: [...action.season.months].sort((a, b) => a - b) }
        : null;
      const newMonths = routeActiveMonths({ origin: action.origin, destination: action.destination, season: newSeason });
      const pairKey = [action.origin, action.destination].sort().join('-');

      // ── Consolidate: merge only when the same aircraft flies the same O&D with
      // the SAME season window (different windows must stay separate routes). ──
      const sameSeason = (r) => {
        const a = routeActiveMonths(r), b = newMonths;
        return a.length === b.length && a.every((m, i) => m === b[i]);
      };
      const existingRoute = state.routes.find(r =>
        r.aircraftId === action.aircraftId && sameSeason(r) &&
        ((r.origin === action.origin && r.destination === action.destination) ||
         (r.origin === action.destination && r.destination === action.origin))
      );
      if (existingRoute) {
        return {
          ...state,
          routes: state.routes.map(r =>
            r.id === existingRoute.id
              ? { ...r, weeklyFrequency: r.weeklyFrequency + weeklyFrequency }
              : r
          ),
        };
      }

      // ── Route launch cost (affordability already checked above) ────────────────
      const launchCost = routeLaunchCost(dist);

      const basePrice = Math.max(1, Math.round(Number(action.ticketPrice) || 0));
      // Full per-cabin fares set in the planner's fare editor. Each fare is
      // sanitized and clamped to its own class ceiling; missing cabins fall back
      // to the standard multipliers off the economy fare, which is exactly what
      // the old economy-only path produced — so a caller that sends no
      // classPrices behaves as before.
      const addRefP = mktReferencePrice(action.origin, action.destination);
      const requestedFares = defaultClassPrices(basePrice);
      if (action.classPrices && typeof action.classPrices === 'object') {
        for (const cls of Object.keys(requestedFares)) {
          const v = Number(action.classPrices[cls]);
          if (!isNaN(v) && v > 0) requestedFares[cls] = clampClassPrice(v, addRefP, cls);
        }
      }
      const newRoute = {
        id:              uid(),
        origin:          action.origin,
        destination:     action.destination,
        stops:           [action.origin, action.destination],
        aircraftId:      action.aircraftId,
        weeklyFrequency: weeklyFrequency,
        // Another tail on a pair you already fly (or left a moment ago) is not
        // a launch: it joins at the pair's maturity (models/pairMaturity.js), so
        // swapping the aircraft by hand no longer re-ramps the market.
        weeksOpen:       inheritedWeeksOpen(state, action.origin, action.destination),
        launchCost,
        hub:             state.hub,
        // Seasonal flights: null = year-round. seasonState tracks dormant↔active so
        // ADVANCE_WEEK only charges the reactivation fee when a season resumes.
        season:          newSeason,
        seasonState:     newSeason
          ? (isRouteActive({ season: newSeason }, weekToGameDate(state.week).monthIndex) ? 'active' : 'dormant')
          : 'active',
        // Station pricing worlds: a new route tankers when it pays, from day
        // one. Routes that predate the flag stay 'off' until the player says
        // otherwise, so nothing already flying changes on its own.
        ...(fuelStationsOn(state) ? { tankering: 'auto' } : {}),
      };
      const updatedFleet = state.fleet.map(a =>
        a.id === action.aircraftId ? withRouteStatus(a, 'assigned', { reserveBase: null }) : a
      );
      // Price and catering are per-route (O&D pair). The first aircraft on a pair sets
      // them; additional aircraft inherit whatever the route already uses.
      const routePricing = state.routePricing ?? {};
      const newRoutePricing = routePricing[pairKey]
        ? routePricing
        : { ...routePricing, [pairKey]: requestedFares };
      const routeCatering = state.routeCatering ?? {};
      const newRouteCatering = routeCatering[pairKey]
        ? routeCatering
        : { ...routeCatering, [pairKey]: normalizeCateringRef(action.cateringLevel ?? state.defaultCateringLevel, state.cateringPlans) };
      return {
        ...state,
        cash:          state.cash - launchCost,
        routes:        [...state.routes, newRoute],
        routePricing:  newRoutePricing,
        routeCatering: newRouteCatering,
        fleet:         updatedFleet,
      };
    }

    // ─── Tag (multi-stop) passenger routes ──────────────────────────────────────
    // One aircraft flying A→B→C(→…). Mirrors ADD_ROUTE's guards but applies them
    // per LEG (range, restrictions, block hours) and per STOP (gates, slots), and
    // stores directional per-segment fares on the route (route.segmentPrices).
    case 'ADD_TAG_ROUTE': {
      const aircraft = state.fleet.find(a => a.id === action.aircraftId);
      const type     = aircraft ? getAircraftType(aircraft.typeId) : null;
      if (!aircraft || !type) return state;
      if (type.freighter) return state;   // freighters fly cargo routes only

      // Stop list: need 3–MAX_ROUTE_STOPS distinct airports (use ADD_ROUTE for a
      // single leg; the cap is the gameplay limit on intermediate stops).
      const stops = (Array.isArray(action.stops) ? action.stops : []).filter(Boolean);
      if (stops.length < 3 || stops.length > MAX_ROUTE_STOPS) return state;
      if (new Set(stops).size !== stops.length) return state;   // no repeated airports

      const proto = { stops, origin: stops[0], destination: stops[stops.length - 1] };
      const legs  = routeLegs(proto);
      for (const l of legs) {
        if (l.from === l.to) return state;
        if (!getAirport(l.from) || !getAirport(l.to)) return state;
      }

      const weeklyFrequency = Math.max(1, Math.round(Number(action.weeklyFrequency) || 0));

      // ── Range: the LONGEST leg must be reachable (a stop extends total reach) ──
      if (routeMaxLegKm(proto) > effectiveRangeKm(aircraft, type)) return state;

      // ── Regulatory restrictions: evaluate EACH leg independently ──
      const ownKey = routePairKey(proto.origin, proto.destination);
      const legPairFreq = (pk) => state.routes.reduce((s, r) =>
        routeLegs(r).some(rl => routePairKey(rl.from, rl.to) === pk) ? s + (r.weeklyFrequency ?? 0) : s, 0);
      for (const l of legs) {
        const pk = routePairKey(l.from, l.to);
        if (checkRouteRestrictions(l.from, l.to, routeDistanceKm(l.from, l.to),
              legPairFreq(pk) + weeklyFrequency, freighterBodyClass(type),
              { routes: state.routes, excludeKey: ownKey, aircraftType: type,
                marketFreq: peakMarketFreqOn(state.routes, pk, ALL_MONTHS) })) return state;
      }
      // ── And the market the rotation SELLS ──
      // Legs alone made a one-stop the way around a market rule: DCA–LAX is
      // beyond DCA's perimeter, DCA–ORD and ORD–LAX are both inside it, so
      // DCA–ORD–LAX opened at any frequency and the frequency stepper then
      // refused to move it — an airline parked in a state its own guard called
      // illegal.
      if (checkRouteRestrictions(proto.origin, proto.destination,
            routeDistanceKm(proto.origin, proto.destination),
            weeklyFrequency, freighterBodyClass(type),
            { routes: state.routes, excludeKey: ownKey, aircraftType: type,
              marketFreq: peakMarketFreqOn(state.routes, ownKey, ALL_MONTHS) + weeklyFrequency })) return state;

      // ── Block hours: cumulative across this aircraft's COMMITTED routes,
      //    legs-aware (and including any a reserve is covering for it) ──
      const existingBlockHrs = routesCommittedTo(action.aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? [])
        .reduce((s, r) => s + routeBlockHours(r, type, r.weeklyFrequency), 0);
      if (existingBlockHrs + routeBlockHours(proto, type, weeklyFrequency) > maxWeeklyBlockHoursFor(state)) return state;

      // ── Connectivity: a plane already flying can only extend from a served stop ──
      const aircraftRoutes = routesCommittedTo(action.aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? []);
      if (aircraftRoutes.length > 0) {
        const served = new Set(aircraftRoutes.flatMap(r => routeStops(r)));
        if (!stops.some(c => served.has(c))) return state;
      }

      // ── Gates + slots at EVERY stop (interior stops see two departures/cycle) ──
      const gates = state.gates ?? {};
      const tagAllOps = [...state.routes, ...(state.cargoRoutes ?? [])];
      const slotsAtStop = (code) => slotsUsedAt(tagAllOps, code);
      const addIncident = {};
      for (const l of legs) {
        addIncident[l.from] = (addIncident[l.from] ?? 0) + 1;
        addIncident[l.to]   = (addIncident[l.to]   ?? 0) + 1;
      }
      for (const code of stops) {
        if (!(gates[code] > 0)) return state;   // no gate at this stop
        if (slotsAtStop(code) + addIncident[code] * weeklyFrequency > gates[code] * SLOTS_PER_GATE) return state;
      }

      // ── Launch cost (priced on total ground distance covered) ──
      const totalDist  = legs.reduce((s, l) => s + routeDistanceKm(l.from, l.to), 0);
      const launchCost = routeLaunchCost(totalDist);
      if (state.cash < launchCost) return state;

      // ── Default directional per-segment fares (player can edit via SET_SEGMENT_PRICE) ──
      const segmentPrices = {};
      for (const seg of routeSegments(proto)) {
        const key = routeSegmentKey(seg.from, seg.to);
        const eco = Math.max(1, Math.round(routeReferencePrice(seg.from, seg.to)));
        segmentPrices[key] = action.segmentPrices?.[key] ?? defaultClassPrices(eco);
      }

      const newRoute = {
        id:              uid(),
        origin:          stops[0],
        destination:     stops[stops.length - 1],
        stops:           [...stops],
        aircraftId:      action.aircraftId,
        weeklyFrequency,
        weeksOpen:       0,
        launchCost,
        hub:             state.hub,
        segmentPrices,
        cateringLevel:   normalizeCateringRef(action.cateringLevel ?? state.defaultCateringLevel, state.cateringPlans),
      };
      const updatedFleet = state.fleet.map(a =>
        a.id === action.aircraftId ? withRouteStatus(a, 'assigned', { reserveBase: null }) : a
      );
      return {
        ...state,
        cash:   state.cash - launchCost,
        routes: [...state.routes, newRoute],
        fleet:  updatedFleet,
      };
    }

    // Update one directional segment fare on a tag route.
    case 'SET_SEGMENT_PRICE': {
      const { routeId, from, to, classPrices } = action;
      const key = routeSegmentKey(from, to);
      return {
        ...state,
        routes: state.routes.map(r => {
          if (r.id !== routeId || !r.segmentPrices?.[key]) return r;
          const eco = Math.max(1, Math.round(Number(classPrices?.economy) || r.segmentPrices[key].economy || 1));
          return {
            ...r,
            segmentPrices: {
              ...r.segmentPrices,
              [key]: { ...r.segmentPrices[key], ...classPrices, economy: eco },
            },
          };
        }),
      };
    }

    case 'ADD_GATE': {
      const { airportCode } = action;
      const current = (state.gates ?? {})[airportCode] ?? 0;
      return {
        ...state,
        gates: { ...(state.gates ?? {}), [airportCode]: current + 1 },
      };
    }

    case 'REMOVE_GATE': {
      const { airportCode } = action;
      const gates   = state.gates ?? {};
      const current = gates[airportCode] ?? 0;
      if (current === 0) return state;
      // Prevent removal if existing routes need the capacity
      const usedSlots = state.routes
        .filter(r => r.origin === airportCode || r.destination === airportCode)
        .reduce((s, r) => s + r.weeklyFrequency, 0);
      if (usedSlots > (current - 1) * SLOTS_PER_GATE) return state;
      const newGates = { ...gates };
      if (current === 1) delete newGates[airportCode];
      else newGates[airportCode] = current - 1;
      return { ...state, gates: newGates };
    }

    case 'CLOSE_ROUTE': {
      const route = state.routes.find(r => r.id === action.routeId);
      const updatedRoutes = state.routes.filter(r => r.id !== action.routeId);
      const updatedFleet = state.fleet.map(a => {
        if (a.id !== route?.aircraftId) return a;
        // Only idle the aircraft if it has no remaining routes (passenger or cargo)
        const stillActive = updatedRoutes.some(r => r.aircraftId === a.id)
          || (state.cargoRoutes ?? []).some(r => r.aircraftId === a.id);
        return withRouteStatus(a, stillActive ? 'assigned' : 'idle');
      });
      return { ...state, routes: updatedRoutes, fleet: updatedFleet };
    }

    // ─── Cargo routes ───────────────────────────────────────────────────────────
    // Freighters fly a parallel cargo network. Mirrors ADD_ROUTE's guards (range,
    // gates, slots, block-hours, regulatory, connectivity) but with no cabins,
    // pricing in $/tonne-km yield instead of ticket fares, and no catering.
    case 'ADD_CARGO_ROUTE': {
      // Every refusal lives in cargoRouteDenial — the planner's button reads the
      // same function, so a click the engine would drop can't look live.
      if (cargoRouteDenial(state, action)) return state;
      const aircraft = state.fleet.find(a => a.id === action.aircraftId);
      const weeklyFrequency = Math.max(1, Math.round(Number(action.weeklyFrequency) || 0));
      const dist = routeDistanceKm(action.origin, action.destination);

      // Consolidate onto an existing identical cargo route for this freighter.
      const existingRoute = (state.cargoRoutes ?? []).find(r =>
        r.aircraftId === action.aircraftId &&
        ((r.origin === action.origin && r.destination === action.destination) ||
         (r.origin === action.destination && r.destination === action.origin))
      );
      if (existingRoute) {
        return {
          ...state,
          cargoRoutes: state.cargoRoutes.map(r =>
            r.id === existingRoute.id
              ? { ...r, weeklyFrequency: r.weeklyFrequency + weeklyFrequency }
              : r
          ),
        };
      }

      const launchCost = routeLaunchCost(dist);
      if (state.cash < launchCost) return state;

      const refYield   = cargoReferenceYield(action.origin, action.destination);
      const yieldPrice = action.yieldPrice != null
        ? Math.max(0.01, Number(action.yieldPrice))
        : refYield;

      const newRoute = {
        id:              uid(),
        origin:          action.origin,
        destination:     action.destination,
        aircraftId:      action.aircraftId,
        yieldPrice,
        weeklyFrequency,
        // A freighter added to a lane you fly (or left a moment ago) joins at its
        // maturity, as passenger routes do (models/pairMaturity.js).
        weeksOpen:       inheritedWeeksOpen(state, action.origin, action.destination, { kind: 'cargo' }),
        launchCost,
        hub:             state.hub,
        cargo:           true,
        ...(fuelStationsOn(state) ? { tankering: 'auto' } : {}),
      };
      const updatedFleet = state.fleet.map(a =>
        a.id === action.aircraftId ? withRouteStatus(a, 'assigned', { reserveBase: null }) : a
      );
      return {
        ...state,
        cash:        state.cash - launchCost,
        cargoRoutes: [...(state.cargoRoutes ?? []), newRoute],
        fleet:       updatedFleet,
      };
    }

    case 'CLOSE_CARGO_ROUTE': {
      const route = (state.cargoRoutes ?? []).find(r => r.id === action.routeId);
      const updatedCargo = (state.cargoRoutes ?? []).filter(r => r.id !== action.routeId);
      const updatedFleet = state.fleet.map(a => {
        if (a.id !== route?.aircraftId) return a;
        const stillActive = updatedCargo.some(r => r.aircraftId === a.id)
          || state.routes.some(r => r.aircraftId === a.id);
        return withRouteStatus(a, stillActive ? 'assigned' : 'idle');
      });
      return { ...state, cargoRoutes: updatedCargo, fleet: updatedFleet };
    }

    case 'UPDATE_CARGO_FREQUENCY': {
      const targetRoute = (state.cargoRoutes ?? []).find(r => r.id === action.routeId);
      if (!targetRoute) return state;
      const ac   = state.fleet.find(a => a.id === targetRoute.aircraftId);
      const type = ac ? getAircraftType(ac.typeId) : null;
      const newFreq = Math.max(1, Math.round(Number(action.weeklyFrequency) || 0));

      // Guards only on INCREASES — reductions are always allowed, so a tail that
      // is somehow already over the cap can always ratchet its hours DOWN.
      if (type && newFreq > targetRoute.weeklyFrequency) {
        const otherBlockHrs = routesCommittedTo(targetRoute.aircraftId, state.routes, state.cargoRoutes ?? [], state.charters ?? [])
          .filter(r => r.id !== targetRoute.id)
          .reduce((s, r) => s + routeBlockHours(r, type, r.weeklyFrequency), 0);
        if (otherBlockHrs + routeBlockHours(targetRoute, type, newFreq) > maxWeeklyBlockHoursFor(state)) return state;

        const gates = state.gates ?? {};
        const allOps = [...state.routes, ...(state.cargoRoutes ?? []), ...activeCharterOps(state.charters ?? [])];
        const otherOps = allOps.filter(r => r.id !== targetRoute.id);
        if (slotsUsedAt(otherOps, targetRoute.origin)      + newFreq > (gates[targetRoute.origin]      ?? 0) * SLOTS_PER_GATE) return state;
        if (slotsUsedAt(otherOps, targetRoute.destination) + newFreq > (gates[targetRoute.destination] ?? 0) * SLOTS_PER_GATE) return state;
      }

      return {
        ...state,
        cargoRoutes: state.cargoRoutes.map(r =>
          r.id === action.routeId ? { ...r, weeklyFrequency: newFreq } : r
        ),
      };
    }

    case 'UPDATE_CARGO_YIELD': {
      // action: { routeId, yieldPrice } — $/tonne-km, clamped positive
      const yieldPrice = Math.max(0.01, Number(action.yieldPrice) || 0.01);
      return {
        ...state,
        cargoRoutes: (state.cargoRoutes ?? []).map(r =>
          r.id === action.routeId ? { ...r, yieldPrice } : r
        ),
      };
    }

    // Belly cargo rates (models/bellyCargo.js). One rate per city pair, like
    // fares; a pair with no entry follows the market reference.
    // action: { origin, destination, rate } — rate null/0 returns the pair to the market.
    case 'SET_BELLY_RATE': {
      if (!bellyCargoOn(state) || !action.origin || !action.destination) return state;
      const rate = clampBellyRate(action.origin, action.destination, action.rate);
      return { ...state, bellyRates: applyBellyRates(state.bellyRates,
        [[action.origin, action.destination]], rate == null ? { mode: 'reference' } : { mode: 'set', value: rate }) };
    }
    // action: { routeIds?: [...], mode: 'pct' | 'set' | 'reference', value } — every
    // nonstop passenger route when routeIds is absent.
    case 'BULK_SET_BELLY_RATES': {
      if (!bellyCargoOn(state)) return state;
      const ids = Array.isArray(action.routeIds) ? new Set(action.routeIds) : null;
      const pairs = (state.routes ?? [])
        .filter(r => (!ids || ids.has(r.id)) && !(Array.isArray(r.stops) && r.stops.length > 2))
        .map(r => [r.origin, r.destination]);
      const seen = new Set();
      const unique = pairs.filter(([a, b]) => { const k = routePairKey(a, b); if (seen.has(k)) return false; seen.add(k); return true; });
      return { ...state, bellyRates: applyBellyRates(state.bellyRates, unique, { mode: action.mode, value: action.value }) };
    }

    // Freight mass pricing: many freighters repriced in one action (Routes ▸
    // Freight selection bar and Bulk Pricing modal). Port from Headwinds.
    // action: { routeIds: [...], mode: 'pct' | 'delta' | 'reference' | 'set', value }
    // models/cargoYieldBulk.js is the whole rule; the preview calls it too.
    case 'BULK_SET_CARGO_YIELD':
      return applyCargoYields(state, action.routeIds, { mode: action.mode, value: action.value });

    // action: { schedules: { [routeId]: number[] | null } } — passenger or cargo.
    // The player's pinned departures (minutes into the week, UTC) for each
    // route; null or [] puts the route back on the automatic timetable.
    // Cosmetic: the departure board and the schedule editor read it; nothing
    // in the tick does. Charters can't be pinned (they aren't in either list).
    // See models/schedule.js.
    case 'SET_ROUTE_SCHEDULES': {
      const want = action.schedules;
      if (!want || typeof want !== 'object') return state;
      let changed = false;
      // Only a real change makes a new state — a no-op (clearing a route with
      // no pins, re-sending the same pins) must not recompute every memo on
      // routes or trigger an autosave.
      const apply = (r) => {
        if (!Object.prototype.hasOwnProperty.call(want, r.id)) return r;
        const starts = normalizeStarts(want[r.id], r.weeklyFrequency ?? 0);
        const before = r.schedule?.starts ?? [];
        if (starts.length === before.length && starts.every((v, i) => v === before[i])) return r;
        changed = true;
        // A hold (peak-hour games) is the route's, not one flight's: it stays.
        const hold = r.schedule?.hold != null ? { hold: r.schedule.hold } : {};
        if (!starts.length) {
          const { schedule, ...rest } = r;
          return r.schedule?.hold != null ? { ...rest, schedule: hold } : rest;
        }
        return { ...r, schedule: { starts, ...hold } };
      };
      const routes = (state.routes ?? []).map(apply);
      const cargoRoutes = (state.cargoRoutes ?? []).map(apply);
      if (!changed) return state;
      return {
        ...state,
        routes: routes.some((r, i) => r !== state.routes[i]) ? routes : state.routes,
        cargoRoutes: cargoRoutes.some((r, i) => r !== (state.cargoRoutes ?? [])[i]) ? cargoRoutes : state.cargoRoutes,
      };
    }

    // action: { holds: { [routeId]: minutes after local midnight | null } } —
    // peak-hour games only. Holds the route's aircraft on the ground at its far
    // end (its last stop) until that local time, every rotation; null goes back
    // to the minimum turnaround. Free and instant to set; the tick charges
    // parking for the time held and the tail's week carries the wait
    // (models/schedule.js, models/peakHours.js). Charters can't be held.
    case 'SET_ROUTE_HOLDS': {
      if (state.peakHours !== true) return state;
      const want = action.holds;
      if (!want || typeof want !== 'object') return state;
      let changed = false;
      const apply = (r) => {
        if (!Object.prototype.hasOwnProperty.call(want, r.id)) return r;
        const hold = normalizeHold(want[r.id]);
        if (hold === (r.schedule?.hold ?? null)) return r;
        changed = true;
        const { hold: _old, ...sched } = r.schedule ?? {};
        if (hold == null) {
          if (Object.keys(sched).length) return { ...r, schedule: sched };
          const { schedule: _s, ...rest } = r;
          return rest;
        }
        return { ...r, schedule: { ...sched, hold } };
      };
      const routes = (state.routes ?? []).map(apply);
      const cargoRoutes = (state.cargoRoutes ?? []).map(apply);
      if (!changed) return state;
      return {
        ...state,
        routes: routes.some((r, i) => r !== state.routes[i]) ? routes : state.routes,
        cargoRoutes: cargoRoutes.some((r, i) => r !== (state.cargoRoutes ?? [])[i]) ? cargoRoutes : state.cargoRoutes,
      };
    }

    // action: { byClass: { [classKey]: minutes | null } } — the fleet-wide
    // standard turn per aircraft class (models/turnTimes.js). Merged into the
    // current settings; null (or the standard) puts a class back on standard.
    // Free and instant; the tick reads it (block hours, on-time rate, morale).
    // Refused when it would push any tail past its weekly block-hour cap — the
    // Operations card names those tails before the player can press Save.
    case 'SET_TURN_TIMES': {
      const want = action.byClass;
      if (!want || typeof want !== 'object' || Array.isArray(want)) return state;
      const merged = { ...(state.turnTimes?.byClass ?? {}) };
      for (const [k, v] of Object.entries(want)) {
        if (v == null) delete merged[k]; else merged[k] = v;
      }
      const next = cleanTurnTimes({ byClass: merged });
      if (JSON.stringify(next) === JSON.stringify(state.turnTimes ?? null)) return state;
      if (turnTimeBreaches(state, { turnTimes: next }).length) return state;
      setPlayerTurnTimes(next);
      if (next) return { ...state, turnTimes: next };
      const { turnTimes: _old, ...rest } = state;
      return rest;
    }

    // action: { routeId, turnMin: minutes | null } — one route's own turn,
    // overriding its class's setting (route.schedule.turnMin). Passenger or
    // freight route; charters can't be overridden. null goes back to the
    // fleet setting. Refused when it would push the tail past its cap.
    case 'SET_ROUTE_TURN': {
      const fleet = state.fleet ?? [];
      const apply = (r) => {
        if (r.id !== action.routeId || r.charter) return r;
        const type = getAircraftType(fleet.find(a => a.id === r.aircraftId)?.typeId);
        if (!type) return r;
        const v = action.turnMin == null ? null : clampTurnForClass(turnClassKey(type), action.turnMin);
        if (v === (r.schedule?.turnMin ?? null)) return r;
        const { turnMin: _old, ...sched } = r.schedule ?? {};
        if (v == null) {
          if (Object.keys(sched).length) return { ...r, schedule: sched };
          const { schedule: _s, ...rest } = r;
          return rest;
        }
        return { ...r, schedule: { ...sched, turnMin: v } };
      };
      const routes = (state.routes ?? []).map(apply);
      const cargoRoutes = (state.cargoRoutes ?? []).map(apply);
      const changedPax = routes.some((r, i) => r !== state.routes[i]);
      const changedCargo = cargoRoutes.some((r, i) => r !== (state.cargoRoutes ?? [])[i]);
      if (!changedPax && !changedCargo) return state;
      if (turnTimeBreaches(state, { routes, cargoRoutes }).length) return state;
      return {
        ...state,
        routes: changedPax ? routes : state.routes,
        cargoRoutes: changedCargo ? cargoRoutes : state.cargoRoutes,
      };
    }

    // action: { peakPct?, offPeakPct? } — the airline-wide seasonal fares
    // (models/seasonalFares.js): the percentage every pair without its own
    // setting charges above its fare in peak months / below it off-peak.
    // Stepped and clamped; 0/0 removes the default. Free and instant.
    case 'SET_SEASONAL_FARES': {
      const cur = state.seasonalFares ?? {};
      const next = cleanSeasonalFares({
        ...cur,
        peakPct:    action.peakPct    !== undefined ? action.peakPct    : cur.peakPct,
        offPeakPct: action.offPeakPct !== undefined ? action.offPeakPct : cur.offPeakPct,
      });
      if (JSON.stringify(next) === JSON.stringify(state.seasonalFares ?? null)) return state;
      setSeasonalFares({ ...state, seasonalFares: next });
      if (next) return { ...state, seasonalFares: next };
      const { seasonalFares: _old, ...rest } = state;
      return rest;
    }

    // action: { routeIds: [...], setting: { peakPct, offPeakPct } | null } —
    // seasonal fares for the PAIRS those routes fly (fares belong to the pair),
    // overriding the airline's. null puts the pairs back on the airline setting.
    case 'SET_PAIR_SEASONAL_FARES': {
      const ids = new Set(action.routeIds ?? []);
      const keys = new Set();
      for (const r of state.routes ?? []) if (ids.has(r.id)) keys.add(routePairKey(r.origin, r.destination));
      if (keys.size === 0) return state;
      const cur = state.seasonalFares ?? {};
      const byPair = { ...(cur.byPair ?? {}) };
      const setting = action.setting == null ? null : cleanSeasonSetting(action.setting);
      for (const k of keys) {
        if (setting) byPair[k] = setting; else delete byPair[k];
      }
      const next = cleanSeasonalFares({ ...cur, byPair });
      if (JSON.stringify(next) === JSON.stringify(state.seasonalFares ?? null)) return state;
      setSeasonalFares({ ...state, seasonalFares: next });
      if (next) return { ...state, seasonalFares: next };
      const { seasonalFares: _old, ...rest } = state;
      return rest;
    }

    // action: { banks: { [hubCode]: setting | null } } — hub-bank games only.
    // How each designated hub runs its waves: { mode: 'rolling' },
    // { mode: 'banks', count: 3|4|6 } or { mode: 'banks', times: [local min] };
    // null puts the hub back on Automatic. Free, instant, and the tick reads
    // it: the automatic week re-aims every flight through the hub, and
    // connections there are counted from the timetable (models/schedule.js).
    case 'SET_HUB_BANKS': {
      if (state.hubBanksWorld !== true) return state;
      const want = action.banks;
      if (!want || typeof want !== 'object' || Array.isArray(want)) return state;
      const cur = state.hubBanks ?? {};
      const next = { ...cur };
      let changed = false;
      for (const code of Object.keys(want)) {
        if (state.hubs?.[code]?.tier == null) continue;   // not one of our hubs
        const set = normalizeHubBankSetting(want[code]);
        const before = normalizeHubBankSetting(cur[code]);
        if (JSON.stringify(set) === JSON.stringify(before)) continue;
        changed = true;
        if (set) next[code] = set; else delete next[code];
      }
      return changed ? { ...state, hubBanks: next } : state;
    }

    // ── Hub management ────────────────────────────────────────────────────────
    // Designations cost one-time capex and (except focus cities) take weeks to
    // build. Prerequisites are validated by hubUpgradeChecklist (shared with the
    // HubManagement UI, so the player sees exactly what's enforced here).

    // ── Charter contracts ────────────────────────────────────────────────────
    // Sign a contract off the board. The offer is re-derived rather than trusted
    // from the action, so nothing expired, dismissed or invented can be signed.
    case 'ACCEPT_CHARTER': {
      if (charterAcceptBlockReason(state, action.offerId, action.aircraftId)) return state;

      const absWeek = absoluteWeek(state.year, state.week);
      const offer = generateCharterBoard(state, absWeek).find(o => o.id === action.offerId);
      const a     = state.fleet.find(x => x.id === action.aircraftId);
      const type  = getAircraftType(a.typeId);
      if (!offer || !a || !type) return state;

      const served  = servedAirportsOf(state);
      const permits = charterPermitFee({
        originCode: offer.origin, destCode: offer.destination,
        originServed: served.has(offer.origin), destServed: served.has(offer.destination),
      });

      // Positioning: where the tail is now (aircraftStationOf) versus where the
      // work starts. An empty leg costs fuel, crew and a week of block hours and
      // earns nothing — which is what makes a contract out of your own hub worth
      // more to you than the same cheque out of a city you have never served.
      const station = aircraftStationOf(a, {
        routes: state.routes, cargoRoutes: state.cargoRoutes ?? [],
        charters: state.charters ?? [], hub: state.hub,
      });
      const needsPositioning = !!station && station !== offer.origin;
      const quote = quoteCharterForAircraft(offer, a, type, {
        fuelIndex: state.fuelPrice?.index ?? 1.0,
        served,
        positionFrom: needsPositioning ? station : null,
      });

      const contract = {
        ...charterOpRecord(offer, a.id),
        id:            uid(),
        offerId:       offer.id,
        templateId:    offer.templateId,
        type:          offer.type,
        name:          offer.name,
        icon:          offer.icon,
        color:         offer.color,
        customer:      offer.customer,
        distanceKm:    offer.distanceKm,
        seatsRequired: offer.seatsRequired,
        tonnesRequired: offer.tonnesRequired,
        freighter:     offer.freighter,
        bizjet:        !!offer.bizjet,
        fee:           offer.fee,
        feePerWeek:    offer.feePerWeek,
        weeksTotal:    offer.weeks,
        weeksRemaining: offer.weeks,
        startWeek:     absWeek,
        // Positioning eats the first week: the tail ferries out, flies nothing,
        // and earns nothing. Already in place and the contract starts at once.
        positioningWeeksRemaining: needsPositioning ? 1 : 0,
        positionFrom:  needsPositioning ? station : null,
        ferryCost:     quote?.ferry ?? 0,
        ferryKm:       quote?.ferryKm ?? 0,
        permitsPaid:   permits,
        originServed:  served.has(offer.origin),
        destServed:    served.has(offer.destination),
        status:        needsPositioning ? 'positioning' : 'active',
        breachPenalty: offer.breachPenalty,
        reputationStake: offer.reputationStake,
      };

      return {
        ...state,
        cash:     state.cash - permits,
        charters: [...(state.charters ?? []), contract],
        fleet:    state.fleet.map(x =>
          x.id === a.id ? withRouteStatus(x, 'assigned', { reserveBase: null }) : x),
      };
    }

    case 'DISMISS_CHARTER_OFFER': {
      const id = action.offerId;
      if (!id) return state;
      const absWeek = absoluteWeek(state.year, state.week);
      const next = pruneDismissed([...(state.charterDismissed ?? []), id], absWeek);
      return { ...state, charterDismissed: next };
    }

    // Walking away from a signed contract. Costs the penalty and the record —
    // deliberately expensive, because a commitment you can drop for free is not
    // a commitment and the whole board would be free money.
    case 'CANCEL_CHARTER': {
      const c = (state.charters ?? []).find(x => x.id === action.charterId);
      if (!c || c.status === 'complete' || c.status === 'breached') return state;
      const remaining = (state.charters ?? []).filter(x => x.id !== c.id);
      const stillFlying = (id) =>
        state.routes.some(r => r.aircraftId === id) ||
        (state.cargoRoutes ?? []).some(r => r.aircraftId === id) ||
        remaining.some(x => x.aircraftId === id && (x.status === 'active' || x.status === 'positioning'));
      return {
        ...state,
        cash:     state.cash - c.breachPenalty,
        charters: remaining,
        charterReliability: applyReliability(state.charterReliability, CHARTER_RELIABILITY_ON_BREACH),
        fleet: state.fleet.map(x =>
          x.id === c.aircraftId ? withRouteStatus(x, stillFlying(x.id) ? 'assigned' : 'idle') : x),
      };
    }

    // Move a running contract onto another tail — the way out of a breach when
    // the assigned aircraft goes into a heavy check. Same requirement checks as
    // signing it, because the customer's requirement has not changed.
    case 'REASSIGN_CHARTER': {
      const c = (state.charters ?? []).find(x => x.id === action.charterId);
      const a = state.fleet.find(x => x.id === action.aircraftId);
      if (!c || !a || c.aircraftId === a.id) return state;
      if (c.status !== 'active' && c.status !== 'positioning') return state;
      const type = getAircraftType(a.typeId);
      if (!type || a.status === 'retired' || isOutOfService(a)) return state;

      if (c.freighter && !type.freighter) return state;
      if (!c.freighter && type.freighter) return state;
      if (c.bizjet && !type.bizjet) return state;
      if (c.seatsRequired  != null && (type.seats ?? 0) < c.seatsRequired) return state;
      if (c.tonnesRequired != null && (type.payloadTonnes ?? 0) < c.tonnesRequired) return state;
      if (c.distanceKm > effectiveRangeKm(a, type)) return state;

      // The new tail must have the hours, counting every other contract it holds.
      const others = (state.charters ?? []).filter(x => x.id !== c.id);
      const fit = blockHourFit({
        aircraftId: a.id, type,
        routes: state.routes, cargoRoutes: state.cargoRoutes ?? [], charters: others,
        hoursPerFlight: routeBlockHours(c, type, c.weeklyFrequency),
        weeklyFrequency: 1,
        ignoreSeason: true,
        capHours: maxWeeklyBlockHoursFor(state),
      });
      if (!fit.fits) return state;

      const oldId = c.aircraftId;
      const nextCharters = (state.charters ?? []).map(x =>
        x.id === c.id ? { ...x, aircraftId: a.id } : x);
      const stillFlying = (id) =>
        state.routes.some(r => r.aircraftId === id) ||
        (state.cargoRoutes ?? []).some(r => r.aircraftId === id) ||
        nextCharters.some(x => x.aircraftId === id && (x.status === 'active' || x.status === 'positioning'));
      return {
        ...state,
        charters: nextCharters,
        fleet: state.fleet.map(x => {
          if (x.id === a.id)   return withRouteStatus(x, 'assigned', { reserveBase: null });
          if (x.id === oldId)  return withRouteStatus(x, stillFlying(oldId) ? 'assigned' : 'idle');
          return x;
        }),
      };
    }

    // ─── Subsidiaries (models/brands.js; design §4–§7) ─────────────────────
    // Found a new airline in the group: { name, code, kind: 'pax'|'cargo',
    // homeCountry, positioning }. Needs an unlocked slot and the founding cost.
    case 'FOUND_SUBSIDIARY': {
      const check = checkFounding(state, action, { airports: AIRPORTS, absWeek: absoluteWeek(state.year, state.week) });
      if (!check.ok) {
        return { ...state, pendingToasts: [...(state.pendingToasts ?? []),
          { type: 'warning', title: 'Airline not founded', message: check.reason }] };
      }
      return {
        ...state,
        cash:   state.cash - check.cost,
        brands: reconcileBrands([...groupBrands(state), check.brand]),
        pendingToasts: [...(state.pendingToasts ?? []), {
          type: 'success', icon: '🏢', title: `${check.brand.name} founded`,
          message: `Your group's ${check.brand.kind === 'cargo' ? 'cargo' : 'passenger'} airline is ready for aircraft. Founding cost $${Math.round(check.cost / 1e6).toLocaleString()}M.`,
          duration: 9000,
        }],
      };
    }

    // Move an idle aircraft to another airline in the group: a fee, and a few
    // weeks out of service for repainting (longer across a border).
    case 'TRANSFER_AIRCRAFT': {
      const ac = state.fleet.find(a => a.id === action.aircraftId);
      const type = ac ? getAircraftType(ac.typeId) : null;
      if (transferDenial(state, ac, action.toBrandId, type)) return state;
      const terms = transferTerms(state, ac, action.toBrandId, type ? tailBookValue(ac, type) : 0);
      if (state.cash < terms.fee) return state;
      return {
        ...state,
        cash:  state.cash - terms.fee,
        fleet: state.fleet.map(a => {
          if (a.id !== ac.id) return a;
          const { brandId: _old, ...rest } = a;
          return { ...rest, ...brandTag(action.toBrandId), status: 'transferring', transferWeeksLeft: terms.downtimeWeeks };
        }),
      };
    }

    // Fold one airline of the group into another (models/brands.js): its
    // aircraft are repainted for a fee per tail, its hubs and its own fares
    // move across where the receiving airline doesn't already fly the pair,
    // and its airline slot is freed.
    case 'MERGE_AIRLINE': {
      const from = action.fromBrandId, into = action.intoBrandId;
      const fail = (message) => ({ ...state, pendingToasts: [...(state.pendingToasts ?? []),
        { type: 'warning', title: 'Airlines not merged', message }] });
      const why = mergeDenial(state, from, into, (a) => getAircraftType(a.typeId));
      if (why) return fail(why);
      const terms = mergeTerms(state, from);
      if (state.cash < terms.fee) return fail(`Repainting ${terms.tails} aircraft costs $${Math.round(terms.fee / 1e6).toLocaleString()}M.`);
      const brands = groupBrands(state);
      const fromName = brands.find(b => b.id === from)?.name ?? 'The airline';
      const intoName = brands.find(b => b.id === into)?.name ?? state.airlineName;

      const fleet = state.fleet.map(a => {
        if (brandIdOf(a) !== from) return a;
        const { brandId: _old, ...rest } = a;
        return { ...rest, ...brandTag(into) };
      });
      const hubs = Object.fromEntries(Object.entries(state.hubs ?? {}).map(([code, h]) => {
        if (hubDesignatedBy(h) !== from) return [code, h];
        const { designatedBy: _old, ...rest } = h;
        return [code, { ...rest, ...hubDesignationTag(into) }];
      }));

      // Its own fares carry over on pairs the receiving airline does not fly;
      // where both flew, the receiving airline's fares stand.
      const fleetIdx = new Map(state.fleet.map(a => [a.id, a]));
      const intoPairs = new Set(state.routes
        .filter(r => routeBrandIdIn(fleetIdx, r) === into)
        .map(r => routePairKey(r.origin, r.destination)));
      const { [from]: fromPrices = {}, ...brandPricingRest } = state.brandPricing ?? {};
      let next = { ...state, brandPricing: brandPricingRest };
      for (const [key, prices] of Object.entries(fromPrices)) {
        if (intoPairs.has(key)) continue;
        next = withPairPrices(next, key, into, prices);
      }

      return {
        ...next,
        cash:   state.cash - terms.fee,
        fleet,
        hubs,
        brands: reconcileBrands(brands.filter(b => b.id !== from)),
        pendingToasts: [...(state.pendingToasts ?? []), {
          type: 'success', icon: '🤝', title: `${fromName} merged into ${intoName}`,
          message: `${terms.tails} aircraft repainted for $${Math.round(terms.fee / 1e6).toLocaleString()}M. The airline slot is free again.`,
          duration: 9000,
        }],
      };
    }

    case 'DESIGNATE_FOCUS_CITY': {
      const code = action.airportCode;
      if ((state.hubs ?? {})[code] || (state.hubConstruction ?? {})[code]) return state;
      const focusBrand = actionBrand(state, action.brandId);
      const snap = {
        routes: state.routes, gates: state.gates ?? {}, homeCountry: brandHomeCountry(state, focusBrand),
        hubs: hubsOfBrand(state.hubs ?? {}, focusBrand), hubThroughput: state.hubThroughput ?? {},
        cash: state.cash, absWeek: absoluteWeek(state.year, state.week),
      };
      if (!hubUpgradeChecklist(snap, code, 0).ok) return state;
      // Focus cities are instant (no construction period)
      return {
        ...state,
        cash: state.cash - HUB_TIERS[0].capex,
        hubs: { ...(state.hubs ?? {}), [code]: { tier: 0, tierSince: snap.absWeek, ...hubDesignationTag(focusBrand) } },
      };
    }

    case 'DESIGNATE_HUB':
    case 'UPGRADE_HUB': {
      // One path for fresh hub designation (no entry → T1), focus-city promotion
      // (T0 → T1), and tier upgrades (T1 → T2 → T3). Capex is charged up front;
      // the tier activates when construction completes in ADVANCE_WEEK.
      const code    = action.airportCode;
      const hubs    = state.hubs ?? {};
      const current = hubs[code]?.tier;   // undefined | 0..3
      if ((state.hubConstruction ?? {})[code]) return state;        // already building
      if (current != null && current >= HUB_TIER_COUNT) return state; // maxed out
      const targetTier = current == null ? 1 : current + 1;
      // Each hub has the airline that designated it (subsidiaries §5): a new
      // hub takes the requesting airline, an existing one keeps its own. The
      // country rule is that airline's; the routes and gates are the group's.
      const hubBrand = current == null ? actionBrand(state, action.brandId) : hubDesignatedBy(hubs[code]);
      const snap = {
        routes: state.routes, gates: state.gates ?? {}, homeCountry: brandHomeCountry(state, hubBrand),
        hubs: hubsOfBrand(hubs, hubBrand), hubThroughput: state.hubThroughput ?? {},
        cash: state.cash, absWeek: absoluteWeek(state.year, state.week),
      };
      if (!hubUpgradeChecklist(snap, code, targetTier).ok) return state;
      const tierDef = HUB_TIERS[targetTier];
      if ((tierDef.buildWeeks ?? 0) <= 0) {
        return {
          ...state,
          cash: state.cash - tierDef.capex,
          hubs: { ...hubs, [code]: { tier: targetTier, tierSince: snap.absWeek, ...hubDesignationTag(hubBrand) } },
        };
      }
      return {
        ...state,
        cash: state.cash - tierDef.capex,
        hubConstruction: {
          ...(state.hubConstruction ?? {}),
          [code]: { targetTier, weeksLeft: tierDef.buildWeeks, capex: tierDef.capex, ...hubDesignationTag(hubBrand) },
        },
      };
    }

    case 'DOWNGRADE_HUB': {
      const code = action.airportCode;
      // Cancelling an in-progress construction refunds 50% of capex.
      const construction = state.hubConstruction ?? {};
      if (construction[code]) {
        const { [code]: cancelled, ...rest } = construction;
        return {
          ...state,
          cash: state.cash + Math.round((cancelled.capex ?? 0) * 0.5),
          hubConstruction: rest,
        };
      }
      const hubs    = state.hubs ?? {};
      const hubInfo = hubs[code];
      if (!hubInfo) return state;
      if ((hubInfo.tier ?? 0) <= 0) {
        // Remove focus-city designation entirely. Reserves stationed there lose
        // their base (no hub, no stand) — live covers still run to natural end.
        const newHubs = { ...hubs };
        delete newHubs[code];
        return {
          ...state,
          hubs: newHubs,
          fleet: state.fleet.map(a => a.reserveBase === code ? { ...a, reserveBase: null } : a),
        };
      }
      return {
        ...state,
        hubs: { ...hubs, [code]: { tier: hubInfo.tier - 1, tierSince: absoluteWeek(state.year, state.week) } },
      };
    }

    // ──────────────────────────────────────────────────────────────────────────

    case 'UPDATE_TICKET_PRICE': {
      // Legacy: update economy price only, keep other classes in sync.
      // Clamp to a sane positive fare: a 0 or negative price feeds the elasticity
      // model Math.pow(ref/price, …), producing Infinity/NaN that poisons the
      // whole weekly tick (revenue → cashDelta → cash all become NaN).
      // Price belongs to the O&D pair. Resolve the pair from the route, then update
      // its economy fare in routePricing — every aircraft on the pair shares it.
      const tpTarget = state.routes.find(r => r.id === action.routeId);
      if (!tpTarget) return state;
      // Clamp to [1, cap]: the upper bound (PRICE_CAP_MULTIPLE × reference) stops
      // players exploiting the demand curve's flat tail with absurd fares.
      const tpRefP = mktReferencePrice(tpTarget.origin, tpTarget.destination);
      const price  = clampClassPrice(action.ticketPrice, tpRefP, 'economy');
      const tpKey  = routePairKey(tpTarget.origin, tpTarget.destination);
      const tpBrand = priceBrandOf(state, tpTarget);
      const tpPrev = pairPricesFor(state, tpKey, tpBrand) ?? defaultClassPrices(price);
      return withPairPrices(state, tpKey, tpBrand, { ...tpPrev, economy: price });
    }

    // Set individual class prices without touching others
    case 'UPDATE_CLASS_PRICES': {
      // action: { routeId, updates: { economy?, premiumEconomy?, businessClass?, firstClass? } }
      const cpTarget = state.routes.find(r => r.id === action.routeId);
      if (!cpTarget) return state;
      // Sanitize each provided fare to a positive integer and clamp to its
      // per-class ceiling (PRICE_CAP_MULTIPLE × that class's reference fare).
      const cpRefP = mktReferencePrice(cpTarget.origin, cpTarget.destination);
      const cleanUpdates = {};
      for (const [k, v] of Object.entries(action.updates ?? {})) {
        cleanUpdates[k] = clampClassPrice(v, cpRefP, k);
      }
      // Per-O&D-pair pricing: merge the class updates into the pair's price set.
      const cpKey  = routePairKey(cpTarget.origin, cpTarget.destination);
      const cpBrand = priceBrandOf(state, cpTarget);
      const cpPrev = pairPricesFor(state, cpKey, cpBrand)
        ?? defaultClassPrices(cleanUpdates.economy ?? mktReferencePrice(cpTarget.origin, cpTarget.destination));
      return withPairPrices(state, cpKey, cpBrand, { ...cpPrev, ...cleanUpdates });
    }

    // Bulk pricing: shift fares by a percentage across many routes at once.
    // action: { routeIds: [...], pct: { economy?, premiumEconomy?, businessClass?, firstClass? } }
    // Each pct value is a percentage delta (e.g. +10 raises that class's fare 10%,
    // -5 cuts it 5%). Pricing belongs to the O&D pair, so we resolve the affected
    // pairs from the route ids and adjust each pair's price set once (covering every
    // aircraft on it). New fares are clamped to each class's [1, cap] range.
    case 'BULK_ADJUST_PRICING': {
      const bulkIds = new Set(action.routeIds ?? []);
      const pct = action.pct ?? {};
      // Only keep classes with a real, non-zero numeric adjustment.
      const activePct = {};
      for (const [k, v] of Object.entries(pct)) {
        const n = Number(v);
        if (!isNaN(n) && n !== 0) activePct[k] = n;
      }
      if (bulkIds.size === 0 || Object.keys(activePct).length === 0) return state;

      // Resolve each affected O&D pair to a representative route (for origin/dest
      // so we can compute the per-class ceiling) — dedupes multi-aircraft pairs.
      // …and per airline of the group: a subsidiary's fares are its own.
      const pairs = new Map(); // key|brand -> { key, brand, origin, destination }
      for (const r of state.routes) {
        if (!bulkIds.has(r.id)) continue;
        const key = routePairKey(r.origin, r.destination);
        const brand = priceBrandOf(state, r);
        const pk = `${key}|${brand}`;
        if (!pairs.has(pk)) pairs.set(pk, { key, brand, origin: r.origin, destination: r.destination });
      }
      if (pairs.size === 0) return state;

      let bulkState = state;
      for (const { key, brand, origin, destination } of pairs.values()) {
        const refP = mktReferencePrice(origin, destination);
        const prev = pairPricesFor(bulkState, key, brand) ?? defaultClassPrices(refP);
        const updated = { ...prev };
        for (const [cls, delta] of Object.entries(activePct)) {
          const base = prev[cls] ?? defaultClassPrices(refP)[cls];
          if (base == null) continue;
          const raw = Math.round(base * (1 + delta / 100));
          updated[cls] = clampClassPrice(raw, refP, cls);
        }
        bulkState = withPairPrices(bulkState, key, brand, updated);
      }
      return bulkState;
    }

    // Bulk "Reset to ref": put every cabin on the selected pairs back to its
    // market reference fare. action: { routeIds: [...] }
    // Reference per cabin is round(economy ref × class multiplier) — the same
    // figure the fare editor shows and its own "Reset to ref" writes, so a bulk
    // reset lands exactly on "ref" rather than a dollar off on premium cabins.
    case 'BULK_RESET_PRICING': {
      const resetIds = new Set(action.routeIds ?? []);
      if (resetIds.size === 0) return state;
      const resetPairs = new Map();
      for (const r of state.routes) {
        if (!resetIds.has(r.id)) continue;
        const key = routePairKey(r.origin, r.destination);
        const brand = priceBrandOf(state, r);
        const pk = `${key}|${brand}`;
        if (!resetPairs.has(pk)) resetPairs.set(pk, { key, brand, origin: r.origin, destination: r.destination });
      }
      if (resetPairs.size === 0) return state;
      let resetState = state;
      for (const { key, brand, origin, destination } of resetPairs.values()) {
        const refP = mktReferencePrice(origin, destination);
        const refs = {};
        for (const [cls, m] of Object.entries(CLASS_FARE_MULTIPLIERS)) {
          refs[cls] = clampClassPrice(Math.round(refP * m), refP, cls);
        }
        resetState = withPairPrices(resetState, key, brand, { ...(pairPricesFor(resetState, key, brand) ?? {}), ...refs });
      }
      return resetState;
    }

    case 'UPDATE_FREQUENCY': {
      const targetRoute = state.routes.find(r => r.id === action.routeId);
      if (!targetRoute) return state;
      const newFreq = Math.max(1, Math.round(Number(action.weeklyFrequency) || 0));
      if (newFreq === targetRoute.weeklyFrequency) return state;
      // Reductions always allowed; increases guarded by the shared predicate
      // (per-month peak block-hours + gate slots + regulatory) — the same logic
      // the Route UI uses to enable/disable and explain the stepper.
      if (frequencyChangeBlockReason(state, action.routeId, newFreq)) return state;
      return {
        ...state,
        routes: state.routes.map(r =>
          r.id === action.routeId ? { ...r, weeklyFrequency: newFreq } : r
        ),
      };
    }

    // Change flights/wk on many routes in one write (Routes ▸ bulk frequency).
    // action: { routeIds: [...], mode: 'delta' | 'set' | 'max', value }
    // planBulkFrequency is the whole rule — the preview uses the same call, and
    // every step is checked by the stepper's own guard. One action rather than an
    // UPDATE_FREQUENCY per route: in multiplayer each dispatch is a separate,
    // version-checked server write, and a loop of them races itself into 409s.
    case 'BULK_ADJUST_FREQUENCY': {
      const { state: next, changed } = planBulkFrequency(state, action.routeIds, { mode: action.mode, value: action.value });
      return changed > 0 ? next : state;
    }

    // Set the catering service level on one route, or several at once
    // (e.g. all routes on a city-pair). action: { routeId? , routeIds?, level }
    case 'SET_ROUTE_CATERING': {
      // A classic level id, or `plan:<id>` for one of the airline's service plans.
      const level = normalizeCateringRef(action.level, state.cateringPlans);
      const ids = new Set(action.routeIds ?? (action.routeId ? [action.routeId] : []));
      if (ids.size === 0) return state;
      // Catering belongs to the O&D pair. Resolve the affected pairs from the routes,
      // then set the level once per pair (covers every aircraft on it).
      const keys = new Set(
        state.routes.filter(r => ids.has(r.id)).map(r => routePairKey(r.origin, r.destination))
      );
      if (keys.size === 0) return state;
      const routeCatering = { ...(state.routeCatering ?? {}) };
      for (const k of keys) routeCatering[k] = level;
      return { ...state, routeCatering };
    }

    // ─── Service plans (data/cateringPlans.js) ──────────────────────────────
    // A plan is a named item menu for the four cabins. Saving one creates or
    // replaces it; every pair pointing at it follows from the next tick. The
    // state key is written only once a plan exists (golden parity).
    // action: { plan, routeIds? } — routeIds also assigns the saved plan.
    case 'SAVE_CATERING_PLAN': {
      const plans = state.cateringPlans ?? {};
      const plan = sanitizeCateringPlan(action.plan);
      const err = cateringPlanSaveError(plan, plans);
      if (err) return { ...state, error: err };
      const next = { ...state, cateringPlans: { ...plans, [plan.id]: plan } };
      const ids = new Set(action.routeIds ?? []);
      if (ids.size === 0) return next;
      const routeCatering = { ...(state.routeCatering ?? {}) };
      for (const r of state.routes) if (ids.has(r.id)) routeCatering[routePairKey(r.origin, r.destination)] = planRef(plan.id);
      return { ...next, routeCatering };
    }

    // A plan routes still use cannot be deleted: say how many and stop.
    case 'DELETE_CATERING_PLAN': {
      const plans = state.cateringPlans ?? {};
      if (!plans[action.id]) return state;
      const use = cateringPlanUsage(action.id, state);
      if (use.count > 0) {
        return { ...state, error: `${plans[action.id].name} is still used on ${use.count} route${use.count !== 1 ? 's' : ''}. Move them to another plan first.` };
      }
      const rest = { ...plans };
      delete rest[action.id];
      const { cateringPlans: _drop, ...without } = state;
      const base = Object.keys(rest).length > 0 ? { ...state, cateringPlans: rest } : without;
      return use.isDefault ? { ...base, defaultCateringLevel: normalizeCateringLevel(plans[action.id].basedOn) } : base;
    }

    // Airline-wide default catering level applied to newly-opened routes.
    case 'SET_DEFAULT_CATERING': {
      return { ...state, defaultCateringLevel: normalizeCateringRef(action.level, state.cateringPlans) };
    }

    // Edit ONE ancillary product's { offered, price }. Touching any product for the
    // first time activates the whole policy from the recommended baseline, then
    // applies this change on top — so partial edits never leave a half-built policy.
    // action: { id, offered?, price? }
    case 'SET_ANCILLARY': {
      { const refused = refuseEraFeature(state, 'ancillaries'); if (refused) return refused; }
      const product = ANCILLARY_MAP[action.id];
      if (!product) return state;
      const base = state.ancillaries ? { ...state.ancillaries } : defaultAncillaries();
      const cur  = base[action.id] ?? { offered: true, price: product.refPrice };
      const next = { ...cur };
      if (action.offered !== undefined) next.offered = !!action.offered;
      if (action.price   !== undefined) {
        const p = Math.round(Number(action.price));
        next.price = Number.isFinite(p) ? Math.max(0, Math.min(product.maxPrice, p)) : cur.price;
      }
      base[action.id] = next;
      return { ...state, ancillaries: normalizeAncillaries(base) };
    }

    // Activate (seed the recommended baseline), reset, or deactivate the whole
    // ancillary policy. action: { active: boolean } or { ancillaries: {...} }
    case 'SET_ANCILLARIES': {
      { const refused = refuseEraFeature(state, 'ancillaries'); if (refused) return refused; }
      if (action.ancillaries !== undefined) {
        return { ...state, ancillaries: normalizeAncillaries(action.ancillaries) };
      }
      return { ...state, ancillaries: action.active ? defaultAncillaries() : null };
    }

    case 'HIRE_CREW': {
      // action: { group, count } — crew pipeline (A7). Inert unless the save
      // has `crewPipeline: true`. Pays the training bill up front and queues a
      // batch that becomes usable after the group's lead time.
      if (!state.crewPipeline) return state;
      const group = action.group;
      if (!LABOR_GROUP_MAP[group]) return state;
      // Two ways to say how many. `bodies` is PEOPLE, which is what the screen
      // asks for and what a player typing a custom number means; `count` is the
      // engine's own narrowbody-equivalent unit and stays the wire format for
      // every existing caller (playbot, older clients, tests). Adding a field
      // rather than changing what `count` means matters in multiplayer: a client
      // on the previous build sending count:5 must keep meaning five UNITS, not
      // five people.
      const count = action.bodies != null
        ? Math.max(0, crewUnitsForBodies(group, Math.floor(Number(action.bodies) || 0)))
        : Math.max(0, Math.round(Number(action.count) || 0));
      if (count <= 0) return state;
      const cost = crewHireCost(group, count);
      if (cost > state.cash) return state;
      // Seed FIRST: an airline that predates the pipeline has no headcount yet,
      // and hiring must not be the thing that books it down to zero staff.
      const current = ensureCrewSeeded(state.labor ?? DEFAULT_LABOR_STATE, state.fleet ?? [], (a) => getAircraftType(a.typeId));
      const g = current[group] ?? { payMultiplier: 1.0, morale: 80 };
      const have = Math.max(0, Number(g.headcount) || 0);
      // Starter crew: while the airline is still crewing up its first couple of
      // aircraft, hires start work immediately. The training cost is charged
      // either way; only the wait is waived.
      // Sandbox instant deliveries (models/sandbox.js): no wait for anything, so
      // every hire starts work now, outside the talent market's intake limit.
      const { instant, trained } = instantDeliveryOn(state)
        ? { instant: count, trained: 0 }
        : splitStarterHire(group, count, have, state.fleet ?? [], (a) => getAircraftType(a.typeId));
      const nowAbsWeek   = absoluteWeek(state.year ?? 1, state.week ?? 1);
      const readyAbsWeek = nowAbsWeek + (CREW_LEAD_WEEKS[group] ?? 1);
      // Talent market (models/talentMarket.js): a group can only take on so many
      // recruits a week, and how many depends on pay RELATIVE to the going rate
      // (1.0x in solo). This week's remaining intake starts training now, exactly
      // as before; anything beyond it is paid for and waits in the recruiting
      // queue, which the tick feeds into training week by week. A queue already
      // waiting goes first — a new hire cannot jump the line.
      const intakeCap  = weeklyIntakeUnits(
        crewRequired(group, state.fleet ?? [], (a) => getAircraftType(a.typeId)),
        relativePay(state, group, g.payMultiplier));
      const usedSoFar  = intakeUsed(g, nowAbsWeek);
      const waiting    = Math.max(0, Number(g.recruiting) || 0);
      // Replacing leavers (`replace`, sent only by "Replace leavers
      // automatically") goes to the FRONT of the line: it fills seats the
      // airline already has, so it must not wait behind a big growth hire in
      // the queue — that wait is exactly how replacements used to land after
      // the people they were replacing had gone. It still has a speed limit:
      // one week's intake of replacements, tracked separately, so an airline
      // paying far under the going rate still cannot backfill at full speed.
      const replaceUsed = g.intake?.absWeek === nowAbsWeek
        ? Math.max(0, Number(g.intake?.replaceUsed) || 0) : 0;
      const room       = action.replace
        ? Math.max(0, intakeCap - replaceUsed)
        : waiting > 1e-9 ? 0 : Math.max(0, intakeCap - usedSoFar);
      const startNow   = Math.min(trained, room);
      const toQueue    = trained - startNow;
      const intakeNext = { absWeek: nowAbsWeek, used: usedSoFar + startNow,
        ...((action.replace || replaceUsed > 0)
          ? { replaceUsed: replaceUsed + (action.replace ? startNow : 0) } : {}) };
      return {
        ...state,
        cash: state.cash - cost,
        labor: {
          ...current,
          [group]: {
            ...g,
            headcount: have + instant,
            pipeline: startNow > 0
              ? [...(g.pipeline ?? []), { count: startNow, readyAbsWeek }]
              : (g.pipeline ?? []),
            ...(startNow > 0 ? { intake: intakeNext } : {}),
            ...(toQueue > 1e-9 ? { recruiting: Math.round((waiting + toQueue) * 10000) / 10000 } : {}),
          },
        },
      };
    }

    case 'CANCEL_RECRUITING': {
      // action: { group } — stop recruiting the people still waiting in the queue
      // and get their training money back. Anyone already in training stays.
      if (!LABOR_GROUP_MAP[action.group]) return state;
      const current = state.labor ?? DEFAULT_LABOR_STATE;
      const g = current[action.group];
      const waiting = Math.max(0, Number(g?.recruiting) || 0);
      if (!g || waiting <= 1e-9) return state;
      return {
        ...state,
        cash: state.cash + crewHireCost(action.group, waiting),
        labor: { ...current, [action.group]: { ...g, recruiting: 0 } },
      };
    }

    case 'SET_AUTO_STAFF': {
      // action: { enabled } — "Keep me fully staffed": hire every group to its
      // reserve level, including for aircraft on order (labor.js autoStaffPlan).
      // The hires themselves are made by withAutoStaff right after this.
      if (!state.crewPipeline) return state;
      return { ...state, crewAutoStaff: action.enabled === true };
    }

    case 'SET_AUTO_RELEASE': {
      // action: { enabled } — release staff above each group's reserve level at
      // the end of every week (labor.js autoReleasePlan; withAutoRelease below).
      if (!state.crewPipeline) return state;
      return { ...state, crewAutoRelease: action.enabled === true };
    }

    case 'SET_RESERVE_TARGET': {
      // action: { group, target } — this group's reserve level, as a fraction of
      // its requirement (0 – RESERVE_TARGET_MAX).
      if (!state.crewPipeline || !LABOR_GROUP_MAP[action.group]) return state;
      const current = state.labor ?? DEFAULT_LABOR_STATE;
      const target = Math.max(0, Math.min(RESERVE_TARGET_MAX, Math.round((Number(action.target) || 0) * 100) / 100));
      return {
        ...state,
        labor: {
          ...current,
          [action.group]: {
            ...(current[action.group] ?? { payMultiplier: 1.0, morale: 80 }),
            reserveTarget: target,
          },
        },
      };
    }

    case 'RELEASE_CREW': {
      // action: { group, bodies } — let spare staff go. Only people ABOVE the
      // requirement can be released (nobody an aircraft needs), and each is
      // owed severance: RELEASE_SEVERANCE_WEEKS of full line pay.
      if (!state.crewPipeline || !LABOR_GROUP_MAP[action.group]) return state;
      const current = state.labor ?? DEFAULT_LABOR_STATE;
      const g = current[action.group];
      if (!g || g.headcount == null) return state;
      const typeOf = (a) => getAircraftType(a.typeId);
      const spare = crewSpare(current, action.group, state.fleet ?? [], typeOf);
      const units = Math.min(spare, Math.max(0, crewUnitsForBodies(action.group, Math.floor(Number(action.bodies) || 0))));
      if (!(units > 1e-9)) return state;
      const severance = Math.round(releaseSeveranceBase(action.group, units) * (g.payMultiplier ?? 1) * getEraCostScale());
      return {
        ...state,
        cash: state.cash - severance,
        labor: { ...current, [action.group]: { ...g, headcount: Math.max(0, Math.round((g.headcount - units) * 100) / 100) } },
      };
    }

    case 'SET_PAY_INDEXED': {
      // action: { group, indexed } — hold this group's pay multiplier where it is
      // instead of letting the premium drift back toward market (~6%/yr,
      // labor.js erodePayPremium). Discord, 2026-10-04: "being able to lock it at x%".
      if (!LABOR_GROUP_MAP[action.group]) return state;
      const current = state.labor ?? DEFAULT_LABOR_STATE;
      return {
        ...state,
        labor: {
          ...current,
          [action.group]: {
            ...(current[action.group] ?? { payMultiplier: 1.0, morale: 80 }),
            indexed: action.indexed === true,
          },
        },
      };
    }

    case 'SET_AUTO_REPLACE': {
      // action: { group, enabled } — rehire this group's leavers every week.
      if (!LABOR_GROUP_MAP[action.group]) return state;
      const current = state.labor ?? DEFAULT_LABOR_STATE;
      return {
        ...state,
        labor: {
          ...current,
          [action.group]: {
            ...(current[action.group] ?? { payMultiplier: 1.0, morale: 80 }),
            autoReplace: !!action.enabled,
            replaceOwed: 0,
          },
        },
      };
    }

    case 'SET_LABOR_PAY': {
      // action: { group: 'pilots' | 'cabinCrew' | 'groundStaff' | 'maintenanceTeam', payMultiplier: number }
      const current = state.labor ?? DEFAULT_LABOR_STATE;
      // A missing group or a non-numeric multiplier would write NaN into the
      // save and poison cash within a week; ignore the action instead.
      if (!action.group || !Number.isFinite(action.payMultiplier)) return state;
      return {
        ...state,
        labor: {
          ...current,
          [action.group]: {
            ...(current[action.group] ?? { payMultiplier: 1.0, morale: 80 }),
            payMultiplier: Math.max(0.5, Math.min(2.0, action.payMultiplier)),
          },
        },
      };
    }

    case 'RESOLVE_NEGOTIATION': {
      // action: { response: 'accept' | 'counter' | 'refuse' }
      // Answers the open union pay demand (state.laborRelations.negotiation).
      const relations   = state.laborRelations ?? DEFAULT_LABOR_RELATIONS;
      const negotiation = relations.negotiation;
      if (!negotiation) return state;

      const group      = negotiation.group;
      const labor      = state.labor ?? DEFAULT_LABOR_STATE;
      const groupState = labor[group] ?? { payMultiplier: 1.0, morale: 80 };
      const absWk      = absoluteWeek(state.year, state.week);

      let newPay   = groupState.payMultiplier;
      let fx;                 // morale/unrest deltas
      let soured   = false;   // sour talks bring the union back sooner
      let outcome;            // 'accepted' | 'counterAccepted' | 'counterRejected' | 'refused'

      if (action.response === 'accept') {
        newPay  = negotiation.demandMultiplier;
        fx      = NEGOTIATION_EFFECTS.accept;
        outcome = 'accepted';
      } else if (action.response === 'counter') {
        // Midpoint offer. The union always pockets the raise; whether it
        // ACCEPTS the deal (or stays angry) depends on current morale.
        newPay = counterOfferMultiplier(groupState.payMultiplier, negotiation.demandMultiplier);
        if (newPay >= negotiation.demandMultiplier - 1e-9) {
          // The midpoint rounded up to (or past) the demand — that isn't a
          // counter, it's the union's own number. It can't be rejected.
          newPay  = negotiation.demandMultiplier;
          fx      = NEGOTIATION_EFFECTS.accept;
          outcome = 'accepted';
        } else if (counterAccepted(groupState.morale)) {
          fx      = NEGOTIATION_EFFECTS.counterAccepted;
          outcome = 'counterAccepted';
        } else {
          fx      = NEGOTIATION_EFFECTS.counterRejected;
          outcome = 'counterRejected';
          soured  = true;
        }
      } else { // refuse
        fx      = NEGOTIATION_EFFECTS.refuse;
        outcome = 'refused';
        soured  = true;
      }

      // What the union carries out of the room. A settlement clears most of it;
      // a refusal adds to it; a collapsed counter adds less, because you did at
      // least put a number on the table.
      const grievDelta =
        outcome === 'refused'         ?  GRIEVANCE_REFUSE
      : outcome === 'counterRejected' ?  GRIEVANCE_COUNTER_REJECTED
      :                                 -GRIEVANCE_SETTLED;
      const prevGriev = relations.grievance ?? DEFAULT_LABOR_RELATIONS.grievance;

      return {
        ...state,
        labor: {
          ...labor,
          [group]: {
            ...groupState,
            payMultiplier: Math.max(0.5, Math.min(MAX_PAY_MULTIPLIER, newPay)),
            morale: Math.max(5, Math.min(100, groupState.morale + fx.morale)),
          },
        },
        laborRelations: {
          ...relations,
          grievance: {
            ...prevGriev,
            [group]: Math.round(Math.max(0, Math.min(1, (prevGriev?.[group] ?? 0) + grievDelta)) * 1000) / 1000,
          },
          negotiation: null,
          unrest: {
            ...relations.unrest,
            [group]: Math.max(0, Math.min(100, (relations.unrest?.[group] ?? 0) + fx.unrest)),
          },
          nextNegotiationAbsWeek: {
            ...(relations.nextNegotiationAbsWeek ?? {}),
            [group]: scheduleNextNegotiation(absWk, soured),
          },
          lastOutcome: {
            group, outcome,
            newPay: Math.max(0.5, Math.min(MAX_PAY_MULTIPLIER, newPay)),
            demand: negotiation.demandMultiplier,
            absWeek: absWk,
          },
        },
      };
    }

    case 'SETTLE_STRIKE': {
      // Capitulate to end an active walkout immediately: 15% raise for the
      // striking group, morale boost, unrest reset, post-strike truce.
      const relations = state.laborRelations ?? DEFAULT_LABOR_RELATIONS;
      const strike    = relations.strike;
      if (!strike) return state;

      const group      = strike.group;
      const labor      = state.labor ?? DEFAULT_LABOR_STATE;
      const groupState = labor[group] ?? { payMultiplier: 1.0, morale: 80 };
      const absWk      = absoluteWeek(state.year, state.week);

      return {
        ...state,
        labor: {
          ...labor,
          [group]: {
            ...groupState,
            payMultiplier: settlementPayMultiplier(groupState.payMultiplier),
            morale: Math.max(5, Math.min(100, groupState.morale + 10)),
          },
        },
        laborRelations: {
          ...relations,
          strike: null,
          strikeCooldownUntilAbsWeek: absWk + STRIKE_COOLDOWN_WEEKS,
          unrest: { ...relations.unrest, [group]: 15 },
        },
      };
    }

    case 'SET_MAINTENANCE_BUDGET': {
      return {
        ...state,
        maintenanceBudget: Number.isFinite(action.multiplier)
          ? Math.max(0.5, Math.min(2.0, action.multiplier))
          : (state.maintenanceBudget ?? 1),
      };
    }

    case 'SET_MARKETING_BUDGET': {
      // action: { amount } — weekly brand spend in dollars, 0 = no marketing.
      // Coerce first: a missing/non-numeric amount would make Math.max(0, NaN)
      // NaN, which then poisons awareness/demand math (and JSON-degrades to null).
      // Choosing a fixed figure leaves % of revenue mode.
      const { marketingPctOfRevenue: _pct, ...rest } = state;
      return {
        ...rest,
        marketingBudget: Math.max(0, Math.round(Number(action.amount) || 0)),
      };
    }

    case 'SET_MARKETING_PCT': {
      // action: { pct } — brand spend as a share of weekly revenue (0.04 = 4%),
      // re-sized every tick so it grows with the airline. null = back to the
      // fixed marketingBudget (which by then holds last week's actual spend).
      // The key is only present in % mode (golden parity for everyone else).
      if (action.pct == null) {
        const { marketingPctOfRevenue: _pct, ...rest } = state;
        return rest;
      }
      const pct = Number(action.pct);
      if (!Number.isFinite(pct)) return state;
      return {
        ...state,
        marketingPctOfRevenue: +Math.max(0, Math.min(MARKETING_PCT_MAX, pct)).toFixed(4),
      };
    }

    case 'SET_TARGETED_MARKETING': {
      // action: { airport, amount } — weekly targeted spend at one airport; 0 removes it.
      const amount = Math.max(0, Math.round(action.amount || 0));
      const next   = { ...(state.targetedMarketing ?? {}) };
      if (amount > 0) next[action.airport] = amount;
      else            delete next[action.airport];
      return { ...state, targetedMarketing: next };
    }

    case 'RENEW_LEASE': {
      // action: { aircraftId } — reset the countdown to a full term (same rate).
      //
      // Superseded by EXTEND_LEASE, which is what every button now dispatches.
      // Kept because it is a cheap alias, but it can no longer take time OFF a
      // lease: resetting to the term shortened any lease that had more than a
      // term left, which is a renew button that punishes you for pressing it.
      return {
        ...state,
        fleet: state.fleet.map(a =>
          a.id === action.aircraftId && a.ownershipType === 'lease'
            ? { ...a, leaseRemainingWeeks: Math.max(a.leaseRemainingWeeks ?? 0, a.leaseTermWeeks ?? 104) }
            : a
        ),
      };
    }

    case 'SET_LEASE_AUTO_RENEW': {
      // action: { enabled, addWeeks } — airline-wide standing order: the tick
      // renews every leased tail (bar opted-out ones) when it reaches
      // LEASE_AUTO_RENEW_AT_WEEKS left, by addWeeks at the signed rate.
      // See models/leaseRenewal.js. An off-menu term falls back to a year.
      const addWeeks = LEASE_AUTO_RENEW_TERMS.includes(action.addWeeks)
        ? action.addWeeks : leaseAutoRenewSetting(state).addWeeks;
      return { ...state, leaseAutoRenew: { enabled: !!action.enabled, addWeeks } };
    }

    case 'SET_LEASE_AUTO_RENEW_OPT_OUT': {
      // action: { aircraftIds, optOut } — mark tails "let it expire" (or clear
      // the mark). Batch-shaped so the Fleet bar does it in one decision.
      if (!Array.isArray(action.aircraftIds) || action.aircraftIds.length === 0) return state;
      const ids = new Set(action.aircraftIds);
      const optOut = !!action.optOut;
      let changed = false;
      const fleet = state.fleet.map(a => {
        if (!ids.has(a.id) || a.ownershipType !== 'lease') return a;
        if (!!a.leaseAutoRenewOff === optOut) return a;
        changed = true;
        if (optOut) return { ...a, leaseAutoRenewOff: true };
        const { leaseAutoRenewOff, ...rest } = a;
        return rest;
      });
      return changed ? { ...state, fleet } : state;
    }

    case 'BUY_OUT_LEASE': {
      // action: { aircraftId } — purchase a leased aircraft outright and keep it.
      //
      // Discord (Lancelotbronner, 2026-08-18): "turning leased aircraft into
      // aircraft you own (at full cost) — I had a stressful 2 in-game years
      // replacing end-of-lease with newly built planes as they were expiring."
      // Renewing and extending were the only ways to keep a leased tail, and
      // neither ever made it yours.
      //
      // Price comes from models/leaseBuyout.js — the same quote the Fleet
      // dialog shows, built on airframeNAV, the exact valuation SELL_AIRCRAFT
      // pays out on. See that module for why it is not computed here.
      const aircraft = state.fleet.find(a => a.id === action.aircraftId);
      if (!aircraft || aircraft.ownershipType !== 'lease') return state;
      const buyoutPrice = leaseBuyoutQuote(state, aircraft).price;
      if (state.cash < buyoutPrice) return state;   // can't afford — no-op
      return {
        ...state,
        cash: state.cash - buyoutPrice,
        fleet: state.fleet.map(a =>
          a.id === action.aircraftId
            ? {
                ...a,
                ownershipType:       'owned',
                weeklyLease:         0,
                // The deposit is credited into the price above, so it must not
                // stay on the tail — a refund site would hand it back twice.
                leaseDeposit:        0,
                leaseTermWeeks:      undefined,
                leaseRemainingWeeks: undefined,
              }
            : a
        ),
      };
    }

    case 'EXTEND_LEASE': {
      // action: { aircraftId, addWeeks } — add weeks onto the CURRENT remaining
      // term at the same weekly rate, free, at any time. Unlike RENEW_LEASE this
      // never throws away remaining time: renewing a lease with 40 weeks left
      // used to reset it to the term and quietly lose whatever was above it. The
      // nominal term grows to match so the remaining bar can't exceed it.
      const addWeeks = Math.max(0, Math.round(Number(action.addWeeks) || 0));
      if (addWeeks === 0) return state;
      return {
        ...state,
        fleet: state.fleet.map(a => {
          if (a.id !== action.aircraftId || a.ownershipType !== 'lease') return a;
          const newRemaining = (a.leaseRemainingWeeks ?? 0) + addWeeks;
          const newTerm      = Math.max(a.leaseTermWeeks ?? 0, newRemaining);
          return { ...a, leaseRemainingWeeks: newRemaining, leaseTermWeeks: newTerm };
        }),
      };
    }

    case 'SET_LOYALTY_GENEROSITY': {
      // Loyalty-pools worlds (models/loyaltyPools.js). action: { generosity }
      // — the share of fare members earn back, 0.03–0.12; 0 switches the
      // program off. Raising is free. A cut is a DEVALUATION: members defect,
      // every city starts shopping around, reputation takes a hit for 12 weeks.
      // Outstanding points keep their value either way. A raise can be taken
      // back within LP_PROMO_GRACE_WEEKS without penalty (a promotion).
      if (!isLoyaltyPoolsWorld(state)) return state;
      const refusedEra = refuseEraFeature(state, 'loyaltyPrograms');
      if (refusedEra) return refusedEra;
      const lo   = state.loyalty ?? { members: 0 };
      const prev = lo.generosity ?? 0;
      const next = normalizeGenerosity(action.generosity);
      if (next === prev) return state;
      const absWk = absoluteWeek(state.year ?? 1, state.week ?? 1);
      const ch = generosityChange(lo, next, absWk);
      const loyaltyNext = { ...lo, generosity: next };
      const toasts = [];
      if (ch.promo) {
        loyaltyNext.promo = lo.promo && (lo.promo.until ?? 0) >= absWk
          ? lo.promo : { from: prev, until: absWk + LP_PROMO_GRACE_WEEKS };
      }
      if (ch.graced) delete loyaltyNext.promo;
      if (ch.off) {
        delete loyaltyNext.promo;
        toasts.push({ type: 'warning', icon: '🎟️', title: 'Loyalty program closed',
          message: 'Members will drift away over the coming months. Points already earned must still be honoured.', duration: 8000 });
      }
      if (ch.cut > 0) {
        const pending = lo.devaluation && !lo.devaluation.applied ? lo.devaluation.cut ?? 0 : 0;
        loyaltyNext.devaluation = {
          cut: +(pending + ch.cut).toFixed(4), absWeek: absWk,
          until: absWk + LP_DEVALUE_REP_WEEKS, maturity: lo.maturity ?? 0, applied: false,
        };
        delete loyaltyNext.promo;
        toasts.push({ type: 'warning', icon: '📉', title: 'Program devalued',
          message: `Members earn ${(next * 100).toFixed(1)}% instead of ${(prev * 100).toFixed(1)}%. Expect defections at next week's tick, and every city you fly to will shop around for a while.`, duration: 9000 });
      }
      if (prev === 0 && next > 0) {
        if (lo.foundedAbsWeek == null) loyaltyNext.foundedAbsWeek = absWk;
        toasts.push({ type: 'success', icon: '🎟️', title: 'Loyalty program open',
          message: 'Frequent flyers in the cities you fly will start joining from next week.', duration: 7000 });
      }
      return {
        ...state,
        loyalty: loyaltyNext,
        ...(toasts.length ? { pendingToasts: [...(state.pendingToasts ?? []), ...toasts] } : {}),
      };
    }

    case 'LOYALTY_STATUS_MATCH': {
      // action: { rivalId } — honour the status of a rival's members after it
      // devalued (models/loyaltyPools.js statusMatchOffer). Priced and sized by
      // loyaltyMatchOffers, never by the payload. Paid and delivered at the next
      // tick; one per rival per devaluation, one pending at a time.
      if (!isLoyaltyPoolsWorld(state)) return state;
      const lo = state.loyalty ?? {};
      const offer = loyaltyMatchOffers(state).find(o => o.rivalId === action.rivalId);
      if (!offer) return { ...state, error: 'That status match is no longer on offer.' };
      if (lo.pendingMatch) return { ...state, error: 'You already have a status match going through this week.' };
      if ((state.cash ?? 0) < offer.cost) return { ...state, error: `A status match costs ${formatMoney(offer.cost)} — not enough cash.` };
      return {
        ...state,
        loyalty: {
          ...lo,
          pendingMatch: { rivalId: offer.rivalId, name: offer.name, cities: offer.cities, members: offer.members, cost: offer.cost },
          matched: { ...(lo.matched ?? {}), [offer.rivalId]: offer.devaluedAbsWeek },
        },
        pendingToasts: [...(state.pendingToasts ?? []), {
          type: 'success', icon: '🎟️', title: 'Status match offered',
          message: `${offer.members.toLocaleString()} of ${offer.name}'s members can keep their status with you. They join at the next tick, for ${formatMoney(offer.cost)}.`,
          duration: 8000,
        }],
      };
    }

    case 'SET_LOYALTY_INVESTMENT': {
      // Loyalty-pools worlds have no budget (SET_LOYALTY_GENEROSITY instead).
      if (isLoyaltyPoolsWorld(state)) return state;
      // action: { amount } — weekly spend in dollars, 0 = no program
      return {
        ...state,
        loyalty: {
          ...(state.loyalty ?? { members: 0 }),
          weeklyInvestment: Math.max(0, Math.round(action.amount)),
        },
      };
    }

    // ─── Alliance & codeshare actions ───────────────────────────────────────

    case 'JOIN_ALLIANCE': {
      { const refused = refuseEraFeature(state, 'globalAlliances'); if (refused) return refused; }
      // action: { allianceId }
      const alliance = getAlliance(action.allianceId);
      if (!alliance) return state;
      if (state.cash < alliance.initiationFee) return state;
      if (state.allianceMembership) return state; // already in one
      return {
        ...state,
        cash: state.cash - alliance.initiationFee,
        allianceMembership: {
          allianceId: alliance.id,
          joinedWeek: state.week,
          weeklyFee:  alliance.weeklyFee,
        },
      };
    }

    case 'LEAVE_ALLIANCE': {
      return { ...state, allianceMembership: null };
    }

    case 'SIGN_CODESHARE': {
      { const refused = refuseEraFeature(state, 'codeshares'); if (refused) return refused; }
      // action: { competitorId }
      const activeAgreements = state.codeshareAgreements ?? [];
      // No cap on the number of codeshare agreements.
      if (activeAgreements.some(a => a.competitorId === action.competitorId)) return state;

      const comp = (state.competitors ?? []).find(c => c.id === action.competitorId);
      if (!comp) return state;

      const weeklyFee = CODESHARE_WEEKLY_FEE_BY_TIER[comp.tier] ?? CODESHARE_WEEKLY_FEE_BY_TIER.legacy;
      const newAgreement = {
        id:              uid(),
        competitorId:    comp.id,
        competitorName:  comp.name,
        competitorTier:  comp.tier,
        weeklyFee,
        signedWeek:      state.week,
        signedYear:      state.year,
        weeksRemaining:  CODESHARE_DURATION_WEEKS,
      };
      return {
        ...state,
        codeshareAgreements: [...activeAgreements, newAgreement],
      };
    }

    case 'CANCEL_CODESHARE': {
      // action: { agreementId }
      return {
        ...state,
        codeshareAgreements: (state.codeshareAgreements ?? []).filter(a => a.id !== action.agreementId),
      };
    }

    // ─── Liquidation sale (models/liquidation.js) ────────────────────────────
    // Buy one airframe a closed rival left behind: owned, delivered now, at
    // the age it was flying at.
    case 'BUY_LIQUIDATION_AIRCRAFT': {
      // action: { lotId }
      const lot  = (state.liquidationLots ?? []).find(l => l.id === action.lotId);
      const type = lot ? getAircraftType(lot.typeId) : null;
      if (!lot || !type || state.cash < lot.price) return state;
      if (!kindAllowsType(startingKind(state), type)) return state;
      const usedTails = state.fleet.map(a => a.tailNumber).filter(Boolean);
      const bought = {
        id:            uid(),
        typeId:        lot.typeId,
        name:          `${type.name} (ex-${lot.airlineName})`,
        tailNumber:    generateTailNumber(state.hub, state.airlineName, usedTails),
        status:        'idle',
        ageWeeks:      lot.ageWeeks ?? 0,
        config:        newAircraftConfig(type),
        ownershipType: 'owned',
        acquired:      true,
      };
      return {
        ...state,
        cash:  state.cash - lot.price,
        fleet: [...state.fleet, bought],
        liquidationLots: state.liquidationLots.filter(l => l.id !== lot.id),
      };
    }

    case 'ACQUIRE_COMPETITOR': {
      // action: { competitorId }
      const target = (state.competitors ?? []).find(c => c.id === action.competitorId);
      if (!target) return state;

      // Value the target. marketCap is only populated after the first weekly tick;
      // fall back to a computed valuation so a fresh-game competitor can never be
      // acquired for $0 (which would also hand the player their cash for free).
      const valuedTarget = target.marketCap != null ? target : {
        ...target,
        marketCap: computeMarketCap(target.profitHistory ?? [], target.cash ?? 0,
                                    target.baseQualityScore ?? 50).marketCap,
      };
      // Priced by the SAME helper the acquisition modal quotes, so the confirmed
      // deal always matches the numbers the player agreed to. The helper applies
      // the fire-sale discount and the cash + fleet break-up floor.
      const acquisitionCost = acquisitionQuote(valuedTarget).price;
      if (state.cash < acquisitionCost) return state;  // can't afford — ignore

      // Keep it as an airline of its own in the group (models/brands.js): its
      // name, its fares and its home base, in a free airline slot.
      let keptBrand = null;
      if (action.asSubsidiary) {
        const why = acquisitionSlotDenial(state);
        if (why) {
          return { ...state, pendingToasts: [...(state.pendingToasts ?? []),
            { type: 'warning', title: `${target.name} not acquired`, message: why }] };
        }
        keptBrand = acquiredBrandRecord(state, target, { airports: AIRPORTS, absWeek: absoluteWeek(state.year, state.week) });
      }

      // ── Inherit the competitor's REAL fleet ────────────────────────────────
      // Each competitor tail becomes an owned player aircraft (kept aged, flagged
      // `acquired`). We remember oldTailId → new player id so routes can be wired
      // to the correct airframe.
      const usedTails    = state.fleet.map(a => a.tailNumber).filter(Boolean);
      const tailIdMap    = {};        // competitor tail id → new player aircraft id
      const tailsByRoute = {};        // routeKey → [new player aircraft ids]
      const acquiredFleet = (target.fleet ?? []).map(tail => {
        const type       = getAircraftType(tail.typeId);
        const newId      = uid();
        const tailNumber = generateTailNumber(state.hub, state.airlineName, usedTails);
        usedTails.push(tailNumber);
        tailIdMap[tail.id] = newId;
        (tailsByRoute[tail.routeKey] ??= []).push(newId);
        return {
          id:            newId,
          typeId:        tail.typeId,
          name:          `${type?.name ?? tail.typeId} (ex-${target.name})`,
          tailNumber,
          status:        'idle',   // set to 'assigned' below if it takes a route
          ageWeeks:      tail.ageWeeks ?? 0,
          config:        type ? newAircraftConfig(type) : defaultConfig(150),
          ownershipType: 'owned',
          acquired:      true,
          ...(keptBrand ? { brandId: keptBrand.id } : {}),
        };
      });

      // ── Inherit routes, one route per inherited TAIL ───────────────────────
      // The player model is one aircraft per route, so a rival flying a pair with
      // four tails becomes four routes on that pair, each with its own airframe,
      // splitting the rival's schedule between them. It used to become ONE route
      // capped to a single airframe's block hours with the other three tails
      // parked — you paid for a 4x-daily trunk and inherited a thin one, while
      // the thin one still pulled connecting traffic off your hub legs
      // (Discord 2026-09-10, wj: demand falling network-wide after a buyout).
      // Tails left over once the rival's frequency is covered stay idle, ready
      // to redeploy.
      const assignedIds    = new Set();
      const slotsByAirport = {};
      const inheritedRoutes = [];
      for (const [key, cfg] of Object.entries(target.routes ?? {})) {
        const [a, b] = key.split('-');
        const refP   = mktReferencePrice(a, b);
        // A rival route through a refuelling stop (models/rivalStops.js) comes
        // over as a multi-stop route A → S → B: same airframe, same stop, and
        // the two short markets on the way are yours to sell as well.
        const via    = typeof cfg.via === 'string' && cfg.via !== a && cfg.via !== b ? cfg.via : null;
        const dist   = via ? routeDistanceKm(a, via) + routeDistanceKm(via, b) : routeDistanceKm(a, b);
        const basePrice = Math.round(refP * (cfg.priceMultiplier ?? 1));
        const tagFields = () => {
          const proto = { origin: a, destination: b, stops: [a, via, b] };
          const segmentPrices = {};
          for (const seg of routeSegments(proto)) {
            const isThrough = (seg.from === a && seg.to === b) || (seg.from === b && seg.to === a);
            const eco = isThrough ? basePrice : Math.max(1, Math.round(mktReferencePrice(seg.from, seg.to)));
            segmentPrices[routeSegmentKey(seg.from, seg.to)] = defaultClassPrices(eco);
          }
          return { stops: [a, via, b], segmentPrices };
        };

        const addRoute = (opId, freq) => {
          slotsByAirport[a] = (slotsByAirport[a] ?? 0) + freq;
          slotsByAirport[b] = (slotsByAirport[b] ?? 0) + freq;
          if (via) slotsByAirport[via] = (slotsByAirport[via] ?? 0) + freq * 2;
          inheritedRoutes.push({
            id:              uid(),
            origin:          a,
            destination:     b,
            aircraftId:      opId,
            weeklyFrequency: freq,
            hub:             state.hub,
            weeksOpen:       0,
            inherited:       true,
            ...(via ? tagFields() : { _basePrice: basePrice }),   // _basePrice transient: folded into routePricing below
          });
        };

        const poolIds = (tailsByRoute[key] ?? []).filter(id => !assignedIds.has(id));
        let remaining = cfg.frequency ?? 7;

        // No metal came with this route (a rival route with no tail on it) —
        // keep it on the map unflown, exactly as before.
        if (poolIds.length === 0) { addRoute(null, remaining); continue; }

        for (const opId of poolIds) {
          if (remaining <= 0) break;   // schedule covered; the rest stay idle
          const opType = getAircraftType(acquiredFleet.find(f => f.id === opId)?.typeId);
          const cap    = opType ? Math.max(1, maxFrequency(dist, opType)) : remaining;
          const freq   = Math.min(remaining, cap);
          assignedIds.add(opId);
          remaining   -= freq;
          addRoute(opId, freq);
        }
      }

      // ── Inherit the freight arm: one cargo route per inherited freighter ───
      // Same rule as the passenger network above. Rival freighters carry the
      // routeKey `cargo:<lane>` (competitorCargo.js), so they never land on a
      // passenger route of the same city pair. The lane keeps the rate the
      // rival was charging.
      const inheritedCargo = [];
      for (const [key, cfg] of Object.entries(target.cargoRoutes ?? {})) {
        const [a, b] = key.split('-');
        const dist   = routeDistanceKm(a, b);
        const yieldPrice = cfg.yieldPrice ?? cargoReferenceYield(a, b);
        let remaining = cfg.frequency ?? 0;
        for (const opId of (tailsByRoute[cargoTailKey(key)] ?? []).filter(id => !assignedIds.has(id))) {
          if (remaining <= 0) break;
          const opType = getAircraftType(acquiredFleet.find(f => f.id === opId)?.typeId);
          const cap    = opType ? Math.max(1, maxFrequency(dist, opType)) : remaining;
          const freq   = Math.min(remaining, cap);
          assignedIds.add(opId);
          remaining   -= freq;
          slotsByAirport[a] = (slotsByAirport[a] ?? 0) + freq;
          slotsByAirport[b] = (slotsByAirport[b] ?? 0) + freq;
          inheritedCargo.push({
            id:              uid(),
            origin:          a,
            destination:     b,
            aircraftId:      opId,
            yieldPrice,
            weeklyFrequency: freq,
            weeksOpen:       0,
            hub:             state.hub,
            cargo:           true,
            inherited:       true,
            ...(fuelStationsOn(state) ? { tankering: 'auto' } : {}),
          });
        }
      }

      // Price/cater the inherited pairs (one set per O&D). Don't clobber a pair the
      // player already operates — they keep their own settings on overlapping routes.
      const acquiredPricing  = { ...(state.routePricing  ?? {}) };
      const acquiredBrandPricing = { ...(state.brandPricing ?? {}) };
      const acquiredCatering = { ...(state.routeCatering ?? {}) };
      const inheritedCatering = normalizeCateringRef(state.defaultCateringLevel, state.cateringPlans);
      for (const r of inheritedRoutes) {
        const key = routePairKey(r.origin, r.destination);
        // Multi-stop routes (an inherited refuelling stop) carry their own segment fares.
        if (r._basePrice != null && !acquiredPricing[key])  acquiredPricing[key]  = defaultClassPrices(r._basePrice);
        // A kept airline keeps the rival's fares as its own, even on a pair
        // your other airlines fly.
        if (keptBrand && r._basePrice != null) {
          (acquiredBrandPricing[keptBrand.id] ??= {})[key] = defaultClassPrices(r._basePrice);
        }
        if (!acquiredCatering[key]) acquiredCatering[key] = inheritedCatering;
        delete r._basePrice;
      }

      // Mark assigned tails as such.
      const acquiredFleetMarked = acquiredFleet.map(f =>
        assignedIds.has(f.id) ? { ...f, status: 'assigned' } : f
      );
      // A pax or cargo airline sells, on completion, the inherited aircraft it
      // can't fly (freighters into a passenger airline and the reverse), at
      // book value less the usual 5% fee, and drops the routes they flew.
      const _acqKind = keptBrand ? keptBrand.kind : startingKind(state);
      const soldOnAcquire = acquiredFleetMarked.filter(f => !kindAllowsType(_acqKind, getAircraftType(f.typeId)));
      const soldIds = new Set(soldOnAcquire.map(f => f.id));
      const acquiredFleetFinal = acquiredFleetMarked.filter(f => !soldIds.has(f.id));
      const soldProceeds = soldOnAcquire.reduce((sum, f) => {
        const t = getAircraftType(f.typeId);
        return sum + Math.round((t ? tailBookValue(f, t) : 0) * 0.95);
      }, 0);
      if (soldIds.size > 0) {
        for (let i = inheritedRoutes.length - 1; i >= 0; i--) if (soldIds.has(inheritedRoutes[i].aircraftId)) inheritedRoutes.splice(i, 1);
        for (let i = inheritedCargo.length - 1; i >= 0; i--) if (soldIds.has(inheritedCargo[i].aircraftId)) inheritedCargo.splice(i, 1);
      }

      // Grant gate slots at every airport the competitor served (plus home hub),
      // sized to cover inherited route slots, merged with existing gates.
      const newGates = { ...(state.gates ?? {}) };
      for (const [code, slots] of Object.entries(slotsByAirport)) {
        newGates[code] = (newGates[code] ?? 0) + Math.max(1, Math.ceil(slots / SLOTS_PER_GATE));
      }
      if (target.homeHub) {
        newGates[target.homeHub] = Math.max(newGates[target.homeHub] ?? 0, 2);
      }
      const gatesGained = Object.values(newGates).reduce((s, v) => s + v, 0)
                        - Object.values(state.gates ?? {}).reduce((s, v) => s + v, 0);

      // Cancel any codeshare with the acquired competitor.
      const cleanedCodeshares = (state.codeshareAgreements ?? [])
        .filter(a => a.competitorId !== target.id);

      const surplus = acquiredFleetFinal.length - assignedIds.size;

      // ── Win condition: the last rival has been absorbed ────────────────────
      const remainingCompetitors = (state.competitors ?? []).filter(c => c.id !== target.id);
      const finalFleet  = [...state.fleet, ...acquiredFleetFinal];
      const hasWon      = remainingCompetitors.length === 0 && !state.gameWon;
      const victoryStats = hasWon ? {
        marketCap:    state.marketCap ?? null,
        cash:         state.cash - acquisitionCost + (target.cash ?? 0),
        fleetCount:   finalFleet.filter(a => a.status !== 'retired').length,
        routeCount:   state.routes.length + inheritedRoutes.length + (state.cargoRoutes?.length ?? 0) + inheritedCargo.length,
        airports:     Object.values(newGates).filter(n => n > 0).length,
        weeksPlayed:  (state.year - 1) * 52 + state.week,
        year:         state.year,
        lastRival:    target.name,
      } : null;

      const acquireToasts = [
        {
          type: 'success',
          icon: '🤝',
          title: keptBrand ? `${target.name} joins your group` : `Acquired ${target.name}`,
          message: `+${inheritedRoutes.length} routes`
                 + `${inheritedCargo.length > 0 ? ` · +${inheritedCargo.length} freight route${inheritedCargo.length === 1 ? '' : 's'}` : ''}`
                 + ` · +${acquiredFleetFinal.length} aircraft`
                 + `${surplus > 0 ? ` (${surplus} spare)` : ''} · +${gatesGained} gates`
                 + `${soldOnAcquire.length > 0 ? ` · sold ${soldOnAcquire.length} ${_acqKind === 'pax' ? 'freighter' : 'passenger aircraft'}${_acqKind === 'pax' && soldOnAcquire.length !== 1 ? 's' : ''} you can't fly` : ''}`,
          duration: 8000,
        },
      ];

      return {
        ...state,
        cash:                state.cash - acquisitionCost + (target.cash ?? 0) + soldProceeds,
        routes:              [...state.routes, ...inheritedRoutes],
        ...(inheritedCargo.length > 0 ? { cargoRoutes: [...(state.cargoRoutes ?? []), ...inheritedCargo] } : {}),
        routePricing:        acquiredPricing,
        routeCatering:       acquiredCatering,
        ...(keptBrand ? {
          brands:       reconcileBrands([...groupBrands(state), keptBrand]),
          brandPricing: acquiredBrandPricing,
          // Its home base comes with it, as a focus city of its own.
          ...(target.homeHub && !(state.hubs ?? {})[target.homeHub] ? {
            hubs: { ...(state.hubs ?? {}), [target.homeHub]: {
              tier: 0, tierSince: absoluteWeek(state.year, state.week), ...hubDesignationTag(keptBrand.id) } },
          } : {}),
        } : {}),
        fleet:               finalFleet,
        // You bought their people too — see absorbCrewFor. Inherited crew are
        // available the week the deal closes; a shortfall you were already
        // carrying comes through the deal unchanged.
        labor:               absorbCrewFor(state.labor, state.fleet, finalFleet, (a) => getAircraftType(a.typeId)),
        gates:               newGates,
        competitors:         remainingCompetitors,
        codeshareAgreements: cleanedCodeshares,
        gameWon:             state.gameWon || hasWon,
        victoryStats:        hasWon ? victoryStats : state.victoryStats,
        victoryAcknowledged: hasWon ? false : state.victoryAcknowledged,
        pendingToasts: [ ...(state.pendingToasts ?? []), ...acquireToasts ],
      };
    }

    case 'ACKNOWLEDGE_VICTORY':
      return { ...state, victoryAcknowledged: true };

    // Dismiss the final-call verdict. phase stays 'ended', so the clock does
    // not restart — the player is looking at a finished season, not resuming.
    case 'ACKNOWLEDGE_RUN_END':
      return { ...state, runEndAcknowledged: true };

    case 'ADVANCE_WEEK': { try {
      // The horizon is a hard stop. App.jsx already stops driving the clock
      // once phase leaves 'playing', but guard here too so a stray dispatch
      // (a queued auto-advance, a replayed action) cannot fly 2051.
      if (state.phase === 'ended') return state;
      // Era games: the Comet 1 grounding fires as a pre-tick transform on the
      // scripted week, then the tick proceeds on the transformed state.
      if (state.startYear != null && !state.cometGrounded
          && calendarYear(state) === COMET_GROUNDING.calendarYear
          && state.week === COMET_GROUNDING.week) {
        return reducer(applyCometGrounding(state), action);
      }
      // Routes the assigned aircraft can no longer reach are flagged and told to
      // the player BEFORE the tick (which will not fly them). Same identity when
      // nothing changed, so this re-enters at most once per week.
      {
        const migrated = grandfatherRouteRanges(state);   // no-op once the flag is set
        if (migrated !== state) return reducer(migrated, action);
        const stranded = applyRangeStranding(state, { toast: false });
        if (stranded !== state) return reducer(stranded, action);
      }
      // ── Deterministic pre-tick prep (utils/tickPrep.js) ────────────────────
      // Events aged and expired, the fuel shock folded into the index so hedges
      // cover it, grounding and heavy-check countdowns run down, reserve covers
      // dispatched, seasonal routes flipped, bases and lounges opened. It lives
      // in its own module because projectWeek has to run the IDENTICAL prep — a
      // forecast built on the raw state is a forecast of a week that cannot
      // happen (see the header of tickPrep.js for what that cost us).
      //
      // The only random draw inside is rollEvents, and it is the first draw this
      // case made before the extraction too, so the RNG sequence is unchanged.
      // tickFuelPrice stays below, in its original order.
      const prep = prepareWeek(state);
      const {
        survivingEvents, expiredEvents, newEvents, allEvents, eventOtpDelta,
        baseFuelIndex, currentFuelIndex, fuelMultiplier, fuelPriceHistory,
        hedgedMarketMultiplier, crackIndex, refinery: refineryWeek, hedgeableShare,
        activeHedges, liveHedges,
        gameMonth, gameDate, curAbsWeek,
        completedChecks, tickedFleetPre, coverPass,
        seasonalReactivationCost: seasonalReactivationCostPrep,
        seasonalReactivations, seasonAdjustedRoutes,
        baseBuild, tickedBases, loungeBuild, tickedLounges,
        stationBuild, tickedStations,
        cateringTick, stationOverflowNew,
        laborThisWeek,
      } = prep;
      let seasonalReactivationCost = seasonalReactivationCostPrep;
      const nowAbsWeek = curAbsWeek;

      // Tick market price for NEXT week. Stays here rather than in prepareWeek:
      // it is a random draw, and a projection must neither predict it nor burn it.
      // Era games: the walk reverts toward the scripted decade mean (§3.4) with
      // the era floor, instead of the classic long-run equilibrium.
      const _fuelCy          = calendarYear(state);
      const nextFuelIndex    = _fuelCy == null ? tickFuelPrice(baseFuelIndex)
        : tickFuelPrice(baseFuelIndex, undefined, eraFuelMean(_fuelCy) ?? FUEL_BASE_INDEX, ERA_FUEL_MIN_INDEX);

      // The crack walk (data/refinery.js). Only an airline that owns a refinery
      // has one — it is seeded when the refinery is ordered and walks from
      // there — so a save that never buys one gains no key and every existing
      // world's fuel history is untouched.
      const nextCrackIndex = !state.refinery ? null
        : tickCrackIndex(state.fuelPrice?.crack ?? CRACK_BASE_INDEX);

      // Age + mechanical tick must run BEFORE weeklyTick so that aircraft recovering
      // from grounding this week can actually fly and earn revenue.
      const mainBudgetPre = state.maintenanceBudget ?? 1.0;
      const agingRatePre  = Math.max(0.5, 1 + (1 - mainBudgetPre) * 0.5);

      // completedChecks, tickedFleetPre, coverPass, gameMonth/gameDate and the
      // seasonal pass all come from prepareWeek above — the same values, in the
      // same order, now shared with projectWeek.

      // ── Route encroachment: AI carriers contest the player's fat routes ──────
      // Decided from the PRIOR week's outcome (load factor + fares), gated by airline
      // size, then injected into this week's demand model so they split passengers.
      const { encroachments: updatedEncroachments, events: encroachEvents } = tickEncroachment({
        // Dormant seasonal routes aren't in the market this month, so AI carriers
        // shouldn't contest them or count their (idle) frequency on the pair.
        routes:       coverPass.routes
          .filter(r => isRouteActive(r, gameMonth))
          .map(r => hydrateRoute(r, state.routePricing, state.routeCatering, state.cateringPlans ?? null)),
        routePricing: state.routePricing,
        lastReport:   state.lastReport,
        marketCap:    state.marketCap ?? 0,
        competitors:  state.competitors ?? [],
        encroachments: state.encroachments ?? {},
      });

      // baseBuild/tickedBases and loungeBuild/tickedLounges (construction advanced
      // BEFORE the week's economics, so a hangar or a room that finishes this week
      // earns its keep this week) and laborThisWeek also come from prepareWeek.
      //
      // prep.tickInput is the whole pre-tick state. The ONLY thing added here is
      // this week's freshly-rolled AI challengers — a random draw, and therefore
      // the one input a projection is right not to share.
      const report = weeklyTick({
        ...prep.tickInput, encroachments: updatedEncroachments,
        // Throughput fees other airlines paid at fuel farms this one owns,
        // credited a week in arrears and booked as income inside the tick so
        // the P&L reconciles. Nothing generates these in solo play today; the
        // plumbing is here so the farm's income side is testable and the two
        // codebases read the same.
        ...(Number(action.incomingFarmFees) > 0 ? { farmFeeIncome: Number(action.incomingFarmFees) } : {}),
      });

      // ── Hedge scoreboard: what each live contract saved this week ─────────
      // report.totalFuel is at the blended multiplier the sims were given, so
      // dividing it back out gives the exact bill at 1.0× — no estimate. Each
      // live contract is credited baseBill × effCoverage × (market − locked);
      // the contracts tickPrep dropped as expired are folded into the lifetime
      // record. `stats` stays null for a save that has never hedged, so no key
      // is added to it (see settleHedgeWeek).
      const hedgeSettlement = settleHedgeWeek({
        prior:        state.hedgeContracts ?? [],
        active:       liveHedges,
        marketIndex:  currentFuelIndex,
        // Scaled by the share the hedges actually cover: a refinery takes its
        // slice of the litres off the jet index entirely, so crediting the
        // contracts against the whole bill would pay them twice for it.
        baseBill:     fuelMultiplier > 0 ? ((report.totalFuel ?? 0) / fuelMultiplier) * hedgeableShare : 0,
        stats:        state.hedgeStats ?? null,
        closedAbsWeek: curAbsWeek,
      });

      // ── Loyalty program: grow/decay member base + maturity + points debt ──
      // Penetration-based S-curve. Enrollment slows as the base approaches the
      // tier's penetration ceiling (you can't enrol people who already belong).
      // MATURITY compounds slowly (~18 months funded to reach 1.0) and gates
      // all demand-side effects, so the program pays off long after sign-ups
      // plateau. A ramped "effective" budget gives the dial inertia so changing
      // it isn't a light switch.
      const currentLoyalty = state.loyalty ?? { weeklyInvestment: 0, members: 0, effInvestment: 0, maturity: 0, pointsLiability: 0 };
      const targetInvestment = currentLoyalty.weeklyInvestment ?? 0;
      const prevEff          = currentLoyalty.effInvestment ?? targetInvestment;
      // Ease ~18%/week toward the set budget (≈63% of a change felt after 5 weeks).
      const effInvestment    = Math.round(prevEff + (targetInvestment - prevEff) * 0.18);

      // Smoothed passenger base (8-wk avg) so a dip or shrink doesn't fake-inflate
      // penetration; falls back to this week's count for young/old saves.
      const loyaltyWeeklyPax = loyaltyPaxBase(state) || (report.totalPassengers ?? 0);
      const prevMaturity     = currentLoyalty.maturity ?? 0;
      let newLoyaltyMembers  = currentLoyalty.members ?? 0;
      let newMaturity        = prevMaturity;
      // Funding is judged on the SET budget (what's actually being paid), not
      // the ramped effective budget — otherwise a cancelled program would keep
      // enrolling and maturing for free while the ramp winds down.
      if (targetInvestment > 0 && effInvestment > 0 && loyaltyWeeklyPax > 0) {
        const tier      = loyaltyTier(effInvestment);
        const enrollPull = loyaltyEnrollPull(effInvestment);
        const ceiling   = tier.maxPenetration * loyaltyWeeklyPax * 4;   // max members this tier sustains
        const headroom  = ceiling > 0 ? Math.max(0, 1 - newLoyaltyMembers / ceiling) : 0;
        const newEnrollments = Math.round(loyaltyWeeklyPax * enrollPull * headroom);
        // 0.4% weekly churn when funded — real frequent-flyer accounts are sticky.
        newLoyaltyMembers = Math.round(newLoyaltyMembers * 0.996 + newEnrollments);
        // Maturity grows at the tier's pace (~80 funded weeks at Gold).
        newMaturity = Math.min(1, prevMaturity + (tier.maturityFactor ?? 1) / 80);
      } else {
        // Program unfunded: members lapse — and if the program was mature, the
        // betrayal cuts deeper (status flyers defect to rivals fast). Maturity
        // itself unwinds in ~20 weeks: trust is torn down 4× faster than built.
        const lapseRate = prevMaturity > 0.4 ? 0.97 : 0.988;
        newLoyaltyMembers = Math.round(newLoyaltyMembers * lapseRate);
        newMaturity = Math.max(0, prevMaturity - 1 / 20);
      }
      // Members who no longer fly you lapse: the base can't exceed ~85% of a
      // month's flyers. Shrink the airline and the excess bleeds off at
      // ~10%/wk — no more "100% of pax are members" after cutting routes.
      const loyaltyHardCap = Math.round(loyaltyWeeklyPax * 4 * 0.85);
      if (loyaltyHardCap > 0 && newLoyaltyMembers > loyaltyHardCap) {
        newLoyaltyMembers = Math.round(loyaltyHardCap + (newLoyaltyMembers - loyaltyHardCap) * 0.90);
      }
      // Outstanding points liability was advanced by the engine this week
      // (earn accrual minus redemptions/breakage) — persist the new stock.
      const newPointsLiability = report.loyaltyLiability ?? currentLoyalty.pointsLiability ?? 0;
      const legacyUpdatedLoyalty = {
        ...currentLoyalty,
        members: Math.max(0, newLoyaltyMembers),
        effInvestment,
        maturity: newMaturity,
        pointsLiability: newPointsLiability,
      };
      // Loyalty-pools worlds replace all of the above (models/loyaltyPools.js):
      // members per city drift toward the share the program is worth there
      // against every rival's, elites build / leave / requalify, maturity steps.
      const loyaltyPoolsTick = isLoyaltyPoolsWorld(state);
      const updatedLoyalty = loyaltyPoolsTick
        ? advanceLoyaltyProgram(state, report, curAbsWeek)
        : legacyUpdatedLoyalty;
      const loyaltyToasts = [];
      const loyaltyNews = [];
      if (loyaltyPoolsTick) {
        const rq = updatedLoyalty.lastRequal;
        if (rq && updatedLoyalty.requalYear === state.year && currentLoyalty.requalYear !== state.year) {
          const worst = rq.cities?.[0];
          loyaltyToasts.push({
            type: (rq.left ?? 0) > 0 ? 'warning' : 'info', icon: '🎟️', title: 'Elite requalification',
            message: `${(rq.kept ?? 0).toLocaleString()} elites kept their status, ${(rq.dropped ?? 0).toLocaleString()} dropped a tier`
              + ((rq.left ?? 0) > 0 ? `, ${(rq.left ?? 0).toLocaleString()} left with the routes you cut` : '')
              + (worst && (worst.left ?? 0) > 0 ? ` (most in ${loyaltyPoolName(worst.pool)})` : '')
              + '. Cities shop around for the next 12 weeks.',
            duration: 10000,
          });
        }
        if (currentLoyalty.devaluation && !currentLoyalty.devaluation.applied && (updatedLoyalty.lastWeek?.defected ?? 0) > 0) {
          loyaltyToasts.push({
            type: 'warning', icon: '📉', title: 'Devaluation backlash',
            message: `${updatedLoyalty.lastWeek.defected.toLocaleString()} members walked after the cut.`,
            duration: 8000,
          });
        }
        // A rival just devalued: tell the player once, while the match is on.
        const seen = { ...(updatedLoyalty.seenDevaluations ?? {}) };
        for (const o of loyaltyMatchOffers(state)) {
          if (seen[o.rivalId] === o.devaluedAbsWeek) continue;
          seen[o.rivalId] = o.devaluedAbsWeek;
          loyaltyToasts.push({
            type: 'info', icon: '🎟️', title: `${o.name} devalued its program`,
            message: `Its members are shopping around. Status-match ${o.members.toLocaleString()} of them at ${o.cities.length} ${o.cities.length === 1 ? 'city' : 'cities'} you both fly, for ${formatMoney(o.cost)} (Company → Loyalty, until week ${((o.until - 1) % 52) + 1}).`,
            duration: 10000,
          });
        }
        if (Object.keys(seen).length) updatedLoyalty.seenDevaluations = seen;
        if (currentLoyalty.devaluation && !currentLoyalty.devaluation.applied) {
          loyaltyNews.push({ type: 'devalued', cut: currentLoyalty.devaluation.cut, generosity: currentLoyalty.generosity ?? 0 });
        }
        if (currentLoyalty.pendingMatch && updatedLoyalty.lastMatch) {
          loyaltyNews.push({ type: 'matched', rivalId: currentLoyalty.pendingMatch.rivalId,
            rival: currentLoyalty.pendingMatch.name, members: currentLoyalty.pendingMatch.members });
        }
        for (const m of [10_000, 100_000, 1_000_000]) {
          if ((currentLoyalty.members ?? 0) < m && (updatedLoyalty.members ?? 0) >= m) {
            loyaltyToasts.push({ type: 'success', icon: '🎟️', title: 'Loyalty milestone',
              message: `${m.toLocaleString()} frequent flyers now carry your card.`, duration: 7000 });
          }
        }
      }

      // ── Awareness: grows from operations + marketing, decays without activity ──
      // Organic: passengers flying builds word-of-mouth. Marketing accelerates growth.
      // Diminishing returns: harder to grow from 80→100 than 5→80.
      const currentAwareness = state.awareness ?? 5;
      const diminishingFactor = 1 - currentAwareness / 100;
      const organicGain   = Math.min(1.0, (report.totalPassengers ?? 0) / 1000) * diminishingFactor;
      // Adstock: brand spend buys awareness points (revenue-scaled, diminishing),
      // and awareness above the floor decays proportionally each week. Demand
      // lift comes ONLY from this stock — see awarenessDemandMultiplier.
      // In % of revenue mode the tick resolved the actual brand spend from this
      // week's revenue — use that, never the (last week's) dollar figure.
      const brandSpend = report.brandMarketingSpend ?? state.marketingBudget ?? 0;
      const mktGain = marketingAwarenessGain(brandSpend, report.totalRevenue ?? 0)
        * diminishingFactor;
      const awarenessDecay = state.routes.length === 0
        ? Math.max(0.5, (currentAwareness - AWARENESS_FLOOR) * AWARENESS_DECAY_RATE)
        : (currentAwareness - AWARENESS_FLOOR) * AWARENESS_DECAY_RATE;
      const newAwareness   = Math.max(AWARENESS_FLOOR, Math.min(100,
        currentAwareness + organicGain + mktGain - awarenessDecay
      ));

      // ── Targeted campaign stocks: fast build with spend, fast decay without ──
      // Gain is scaled by SHARE OF VOICE: rival marketing at the same airport
      // (hub ads, blitzes) makes your campaign build slower there.
      const prevCampaigns   = state.campaignStrength ?? {};
      const targetedSpend   = state.targetedMarketing ?? {};
      const compMktVoice    = competitorMarketingSpend(state.competitors ?? []);
      const campaignCodes   = new Set([...Object.keys(prevCampaigns), ...Object.keys(targetedSpend)]);
      const newCampaigns    = {};
      for (const code of campaignCodes) {
        const prev  = prevCampaigns[code] ?? 0;
        const popM  = (() => { const ap = getAirport(code); return ap?.effectivePop ?? ap?.population ?? 1; })();
        const sov   = shareOfVoiceFactor(targetedSpend[code] ?? 0, compMktVoice[code] ?? 0);
        const gain  = campaignStrengthGain(targetedSpend[code] ?? 0, popM) * sov * (1 - prev / 100);
        const next  = prev * (1 - CAMPAIGN_DECAY_RATE) + gain;
        if (next >= 0.5) newCampaigns[code] = Math.min(100, +next.toFixed(2));
      }

      // Event demand shocks are baked into report revenue by weeklyTick (they
      // shrink each route's passenger pool). The old flat line-item adjustment
      // is retired; the field is kept at 0 so saved-history charts that add
      // eventDemandAdj back into revenue keep reconciling for old saves.
      const eventDemandAdj  = 0;

      // ── Strike in progress: cancelled flights forfeit a share of revenue ──
      // The walkout that started in a previous week applies to THIS week's
      // schedule. Applied as a line-item revenue loss so cash still
      // reconciles: fixed costs keep running while the picket line is up —
      // that is the pain of a strike.
      const relationsPrev = state.laborRelations ?? DEFAULT_LABOR_RELATIONS;
      const activeStrike  = relationsPrev.strike && relationsPrev.strike.weeksLeft > 0
        ? relationsPrev.strike : null;
      const strikeRevenueLoss = activeStrike && report.totalRevenue
        ? Math.round(report.totalRevenue * activeStrike.severity) : 0;

      // A strike cancelled the revenue but still charged every variable cost of
      // flying the full schedule — fuel for departures that never pushed back,
      // landing fees at airports the aircraft never reached, catering loaded
      // onto nothing. The comment above the old line was right that FIXED costs
      // keep running, which is the pain of a strike; it just also charged the
      // variable ones, making a 55%-severity walkout cost roughly double what
      // it should and making capitulation look artificially cheap next to it.
      //
      // Refunded pro-rata to severity, and only the unambiguously per-departure
      // lines. Lounges, layover hotels and delay compensation keep running —
      // during a walkout the compensation bill would if anything go up.
      const strikeVariableSaved = activeStrike && report.totalRevenue
        ? Math.round(
            ((report.totalFuel ?? 0) + (report.totalCrew ?? 0) + (report.totalCatering ?? 0)
             + (report.totalGroundHandling ?? 0) + (report.totalLandingFees ?? 0)
             + (report.totalAncillaryCost ?? 0)) * activeStrike.severity)
        : 0;

      const adjustedCashDelta = report.cashDelta - strikeRevenueLoss + strikeVariableSaved;

      // agingRate and tickedFleet were computed before weeklyTick above.
      const mainBudget = mainBudgetPre;
      const agingRate  = agingRatePre;

      // ── Mechanical failures ──────────────────────────────────────────────
      // tickedFleet (grounded countdown tick) was already applied before weeklyTick.
      const tickedFleet = coverPass.fleet;

      // 2. Roll for new failures on non-grounded aircraft
      // The statistical contingency-fuel programme (data/fuelProgrammes.js)
      // trades a little margin for burn: its multiplier on the odds is exactly
      // 1 when off, and the draw count is unchanged either way.
      const newFailures = rollMechanicalFailures(tickedFleet, mainBudget, programmeFailureMult(state));

      // Refinery outage: only drawn while one is actually running, so a save
      // without a refinery consumes no random numbers and the walk is unmoved.
      // A shutdown sends the covered litres back to the market for its duration.
      let tickedRefinery = state.refinery ?? null;
      let refineryOutageWeeks = 0;
      if (tickedRefinery && isCommissioned(tickedRefinery, curAbsWeek) && !isOnOutage(tickedRefinery, curAbsWeek)) {
        refineryOutageWeeks = rollRefineryOutage();
        if (refineryOutageWeeks > 0) {
          tickedRefinery = { ...tickedRefinery, outageUntilAbsWeek: curAbsWeek + refineryOutageWeeks };
        }
      }

      // ── AOG repair bills ──────────────────────────────────────────────────
      // A breakdown used to be free — the jet just sat there. It now carries a
      // repair bill scaled to the airframe's value and the severity of the
      // fault. A certified jet base on the aircraft's network makes it cheaper
      // and shorter, IF a shop slot is free. When the repair would cost more
      // than the aircraft is worth it is written off instead (hull insurance
      // pays out on owned metal).
      const mroSlots      = newSlotLedger(tickedBases);
      const mroFactorsRep = report.mroFactorsByAircraft ?? {};
      const mroLaborMult  = laborEffects(state.labor).maintenanceCostMultiplier;
      const mroJobs       = [];
      const writeOffIds   = new Set();
      let aogSpend     = 0;
      let aogInsurance = 0;
      for (const f of newFailures) {
        const ac = tickedFleet.find(a => a.id === f.aircraftId);
        const ty = ac ? getAircraftType(ac.typeId) : null;
        const mf = mroFactorsRep[f.aircraftId] ?? null;
        const atBase = !!(mf && mf.code && claimSlot(mroSlots, mf.code));
        const priced = aogRepairCost(ac, ty, f.severity, {
          maintMod:   ac?.maintMod ?? 1,
          laborMult:  mroLaborMult,
          baseFactor: atBase ? mf.aogCostMult : 1,
          absWeek:    curAbsWeek,
        });
        if (atBase) {
          const pool = tickedBases[mf.code]?.partsPool;
          f.weeksGrounded = Math.max(1, Math.round((f.weeksGrounded - mf.aogWeeksSaved) * partsPoolDurationMult(pool)));
        }
        f.repairCost = priced.cost;
        f.writeOff   = priced.writeOff;
        f.payout     = priced.payout;
        f.baseCode   = atBase ? mf.code : null;
        if (priced.writeOff) { writeOffIds.add(f.aircraftId); aogInsurance += priced.payout; }
        else                 { aogSpend += priced.cost; }
        mroJobs.push({
          kind: 'aog', aircraftId: f.aircraftId, name: f.aircraftName, tailNumber: f.tailNumber,
          label: f.label, cost: priced.cost, base: f.baseCode, weeks: f.weeksGrounded,
          writeOff: priced.writeOff, payout: priced.payout,
        });
      }
      // A written-off airframe is gone, not grounded.
      const failedIds   = new Set(newFailures.filter(f => !f.writeOff).map(f => f.aircraftId));

      // 3. Apply failures + age + lease countdown
      let leaseRedeliveryCost = 0;
      // Security deposits returned this week with the airframes they secured.
      // Cash-only: the deposit never entered the P&L on the way out either.
      let leaseDepositRefund  = 0;
      const removedAircraftIds   = new Set(writeOffIds);   // lease expiries + AOG write-offs
      const leaseWarningToasts = [];
      const leaseAutoRenewed   = [];   // tail names renewed by the standing order this week

      // ── Toast configs for new / expired events ─────────────────────────
      // NOTE: leaseWarningToasts is populated inside the agedFleet.map() below,
      // so it must be pushed in AFTER that loop (not spread here at construction time).
      const newToasts = [
        // Unplanned refinery shutdown: the covered litres go back to the jet
        // market until it is back on line.
        ...(refineryOutageWeeks > 0 ? [{
          type: 'warning', icon: '🛢', title: 'Refinery shutdown',
          message: `An unplanned outage takes your refinery off line for ${refineryOutageWeeks} weeks. `
                 + `Until it restarts you are buying every litre on the jet market.`,
          duration: 9000,
        }] : []),
        // Routes flagged out of range by this week's pre-tick pass. Built here,
        // not queued pre-tick, because this array REPLACES pendingToasts.
        ...rangeStrandToasts(state, nowAbsWeek),
        // Era games: a toast queued immediately before this tick (the Comet
        // grounding fires pre-tick and recurses into ADVANCE_WEEK) must
        // survive it — this array REPLACES pendingToasts in the return.
        // Classic games keep the replace semantics byte-identical.
        ...(state.startYear != null ? (state.pendingToasts ?? []) : []),
        ...newEvents.map(ev => ({
          type: ev.type === 'fuel' || ev.type === 'disruption' || ev.type === 'economy'
            ? (ev.effects?.fuelMult > 1 || ev.effects?.globalDemandMult < 1 || ev.effects?.regionDemandMult < 1
                ? 'danger' : 'success')
            : (ev.effects?.globalDemandMult > 1 || ev.effects?.regionDemandMult > 1 ? 'success' : 'warning'),
          title: ev.name,
          message: ev.description,
          icon: ev.icon,
          eventColor: ev.color,
          duration: 7000,
        })),
        ...expiredEvents.map(ev => ({
          type: 'info',
          title: `${ev.name} — ended`,
          message: `The event has resolved after ${ev.totalDur} week${ev.totalDur !== 1 ? 's' : ''}.`,
          icon: ev.icon,
          duration: 4000,
        })),
      ];
      if (seasonalReactivations.length > 0) {
        const list = seasonalReactivations.map(r => `${r.origin}–${r.destination}`).join(', ');
        newToasts.push({
          type:    'info',
          title:   `🗓 Seasonal route${seasonalReactivations.length > 1 ? 's' : ''} resumed`,
          message: `${list} back in service. Reactivation fee: ${seasonalReactivationCost.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}.`,
          icon:    '🗓',
          duration: 7000,
        });
      }
      const acTypeById = new Map(tickedFleet.map(a => [a.id, getAircraftType(a.typeId)]));
      const maintHoursById = new Map();
      for (const r of [...coverPass.routes, ...coverPass.cargoRoutes]) {
        if (!r.aircraftId || !isRouteActive(r, gameMonth)) continue;
        const ty = acTypeById.get(r.aircraftId);
        if (ty) maintHoursById.set(r.aircraftId, (maintHoursById.get(r.aircraftId) ?? 0) + routeBlockHours(r, ty, r.weeklyFrequency));
      }
      let maintCheckSpend = 0;
      const maintLaborMult = laborEffects(state.labor).maintenanceCostMultiplier;
      // Auto-scheduling: a maintenance org paid ≥1.3× market with a ≥1.3× line
      // budget books its own heavy checks the week they come due (planned cost,
      // planned downtime) — no waking up to regulator groundings.
      const autoMaintActive = autoSchedulingActive(state.labor, state.maintenanceBudget);
      let forcedRepHit    = 0;
      let runningCashForChecks = state.cash;
      const checksStarted = [];
      const checksForced  = [];

      // Facility discount for a heavy check: the better of the hub factor and a
      // certified jet base on this aircraft's network — they do not stack. The
      // base only helps if a shop slot is still free this week; overflow work
      // goes to a third party at full price and full downtime.
      const checkFacility = (ac, ct) => {
        const hubF = aircraftHubMaintFactor(ac.id, coverPass.routes, coverPass.cargoRoutes, state.hubs, state.charters ?? []);
        const mf   = mroFactorsRep[ac.id] ?? null;
        if (!mf || !mf.code || !hasSlot(mroSlots, mf.code)) return { factor: hubF, weeksSaved: 0, base: null };
        const mult = ct === 'D' ? mf.dCostMult : mf.cCostMult;
        if (mult >= 1) return { factor: hubF, weeksSaved: 0, base: null };
        return { factor: Math.min(hubF, mult), weeksSaved: ct === 'D' ? mf.dWeeksSaved : mf.cWeeksSaved, base: mf.code };
      };

      // Downtime is counted down HERE, after the week was flown without the
      // tail (utils/tickPrep.js, finishDowntimeWeek): a check or grounding of k
      // weeks costs exactly k weeks of flying. Freighter conversions finishing
      // together are numbered against the fleet with earlier finishers swapped
      // in, so two A321s converted the same week come out #3 and #4.
      const downtimeNaming = { fleet: [...tickedFleet], pendingOrders: state.pendingOrders ?? [] };
      const routedThisWeek = new Set([...coverPass.routes, ...coverPass.cargoRoutes].map(r => r.aircraftId));
      const agedFleet = tickedFleet.map((a, i) => {
        // Written off this week — the airframe leaves the fleet entirely.
        if (writeOffIds.has(a.id)) return null;
        let aged = { ...a, ageWeeks: (a.ageWeeks ?? 0) + agingRate };
        aged = accrueMaintenance(aged, isOutOfService(a) ? 0 : (maintHoursById.get(a.id) ?? 0), curAbsWeek);
        if (failedIds.has(a.id)) {
          const failure = newFailures.find(f => f.aircraftId === a.id);
          return { ...aged, status: 'grounded', groundedWeeksLeft: failure.weeksGrounded, groundedReason: 'failure' };
        }
        if (isOutOfService(a)) {
          aged = finishDowntimeWeek(aged, { absWeek: curAbsWeek, hasRoute: routedThisWeek.has(a.id), naming: downtimeNaming });
          downtimeNaming.fleet[i] = aged;
        }
        // Tick lease countdown for leased aircraft
        if (a.ownershipType === 'lease' && (a.leaseRemainingWeeks ?? 0) > 0) {
          let remaining = (a.leaseRemainingWeeks ?? 0) - 1;
          // Auto-renew (models/leaseRenewal.js): a standing order the tick
          // carries out, so a lease never runs out while the player sleeps.
          // `<=` not `===`: a tail already inside the window when the rule is
          // switched on is renewed on the next tick rather than missed.
          const autoRenew = leaseWillAutoRenew(state, a);
          if (autoRenew && remaining <= LEASE_AUTO_RENEW_AT_WEEKS) {
            const addWeeks = leaseAutoRenewSetting(state).addWeeks;
            remaining += addWeeks;
            leaseAutoRenewed.push(a.name);
            aged = { ...aged, leaseTermWeeks: Math.max(a.leaseTermWeeks ?? 0, remaining) };
          }
          // Warn when the lease enters the warning window (8 weeks solo; one
          // real day of game time in multiplayer) and again at 4. Nothing to
          // warn about on a tail auto-renew is going to cover.
          if (!autoRenew && (remaining === leaseWarnWeeks(state) || remaining === 4)) {
            // Name all three ways out, in the order a player would want them.
            // This toast is where a player goes looking when a lease is running
            // down, so it is where the buyout has to be mentioned.
            const buyout = leaseBuyoutQuote(state, a).price;
            leaseWarningToasts.push({
              type:     'warning',
              title:    `⏳ Lease expiring — ${a.name}`,
              message:  `${remaining} weeks remaining on ${a.name}'s lease. In Fleet you can extend it, `
                      + `buy the aircraft outright for ${buyout.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}, or let it go back `
                      + `(4 weeks' rent redelivery, and its routes close).`,
              duration: 8000,
            });
          }
          // Lease expired: charge redelivery fee (4 weeks of rent), return the
          // security deposit, and remove the aircraft.
          if (remaining <= 0) {
            const type = getAircraftType(a.typeId);
            // Bill the rate this tail signed at, not whatever the table says today.
            const redeliveryRate = a.weeklyLease ?? type?.weeklyLease ?? 0;
            leaseRedeliveryCost += redeliveryRate * 4;
            // The deposit is refundable and comes back with the airframe. It is
            // a pure cash movement in both directions — it was never booked
            // through the P&L when it was paid at order time, so returning it
            // is not income and must not be netted against the redelivery fee.
            const depositBack = a.leaseDeposit ?? 0;
            leaseDepositRefund += depositBack;
            removedAircraftIds.add(a.id);
            leaseWarningToasts.push({
              type:     'danger',
              title:    `📋 Lease ended — ${a.name}`,
              message:  `${a.name}'s lease has expired. Aircraft returned; redelivery fee of ${(redeliveryRate * 4).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} charged${depositBack > 0 ? `, security deposit of ${depositBack.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })} returned` : ''}.`,
              duration: 10000,
            });
            return null; // mark for removal
          }
          aged = { ...aged, leaseRemainingWeeks: remaining };
        }

        if (!isOutOfService(aged)) {
          const mType = getAircraftType(aged.typeId);
          const sc    = aged.scheduledCheck;
          if (sc && curAbsWeek >= (sc.startWeek ?? curAbsWeek)) {
            const ct   = sc.type === 'D' ? 'D' : 'C';
            const fac  = checkFacility(aged, ct);
            const cost = checkCost(mType, ct, { maintMod: aged.maintMod ?? 1, laborMult: maintLaborMult, hubFactor: fac.factor });
            if (runningCashForChecks >= cost) {
              runningCashForChecks -= cost; maintCheckSpend += cost;
              if (fac.base) claimSlot(mroSlots, fac.base);
              const dur = Math.max(1, checkDurationWeeks(mType, ct) - fac.weeksSaved);
              checksStarted.push({ id: aged.id, name: aged.name, tailNumber: aged.tailNumber ?? '', checkType: ct, cost, weeks: dur, base: fac.base });
              mroJobs.push({ kind: 'check', checkType: ct, aircraftId: aged.id, name: aged.name, tailNumber: aged.tailNumber ?? '', cost, base: fac.base, weeks: dur });
              return startCheck(aged, ct, dur);
            }
            aged = { ...aged, scheduledCheck: null };
          }
          const di = dueInfo(aged, mType, curAbsWeek);
          // Auto-scheduling: start a due check at planned cost/duration before
          // it can ever reach the regulator. Respects a player's own future
          // booking, skips leases about to be returned, and falls through to
          // the normal due/forced flow when cash can't cover the check.
          if (autoMaintActive && di.primaryDue && !aged.scheduledCheck) {
            const ct  = di.primaryDue;
            const dur = checkDurationWeeks(mType, ct);
            const leaseSoonReturn = aged.ownershipType === 'lease' && (aged.leaseRemainingWeeks ?? 999) <= dur + 4;
            if (!leaseSoonReturn) {
              const fac  = checkFacility(aged, ct);
              const cost = checkCost(mType, ct, { maintMod: aged.maintMod ?? 1, laborMult: maintLaborMult, hubFactor: fac.factor });
              if (runningCashForChecks >= cost) {
                runningCashForChecks -= cost; maintCheckSpend += cost;
                if (fac.base) claimSlot(mroSlots, fac.base);
                const durF = Math.max(1, dur - fac.weeksSaved);
                checksStarted.push({ id: aged.id, name: aged.name, tailNumber: aged.tailNumber ?? '', checkType: ct, cost, weeks: durF, auto: true, base: fac.base });
                mroJobs.push({ kind: 'check', checkType: ct, aircraftId: aged.id, name: aged.name, tailNumber: aged.tailNumber ?? '', cost, base: fac.base, weeks: durF, auto: true });
                return startCheck(aged, ct, durF);
              }
            }
          }
          if (di.forcedType) {
            const ct   = di.forcedType;
            const dur  = checkDurationWeeks(mType, ct);
            const leaseSoonReturn = aged.ownershipType === 'lease' && (aged.leaseRemainingWeeks ?? 999) <= dur + 4;
            if (!leaseSoonReturn) {
              // No jet-base discount on a forced grounding: the regulator parks it
              // where it stands, and the slot you'd have used was never booked.
              const cost = checkCost(mType, ct, { maintMod: aged.maintMod ?? 1, laborMult: maintLaborMult, hubFactor: aircraftHubMaintFactor(aged.id, coverPass.routes, coverPass.cargoRoutes, state.hubs, state.charters ?? []), forced: true });
              maintCheckSpend += cost; forcedRepHit += FORCED_REP_HIT;
              checksForced.push({ id: aged.id, name: aged.name, tailNumber: aged.tailNumber ?? '', checkType: ct, cost, weeks: dur });
              mroJobs.push({ kind: 'check', checkType: ct, aircraftId: aged.id, name: aged.name, tailNumber: aged.tailNumber ?? '', cost, base: null, weeks: dur, forced: true });
              return startCheck(aged, ct, dur, { forced: true });
            }
          }
        }
        return aged;
      }).filter(Boolean);

      // 4. Build failure toasts
      const money = (n) => (n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
      const failureToasts = newFailures.map(f => (f.writeOff ? {
        type:    'danger',
        title:   `\u2620\uFE0F Written off — ${f.aircraftName}`,
        message: `${f.label} on ${f.tailNumber || f.aircraftName} would cost more to repair than the airframe is worth. Removed from the fleet${f.payout > 0 ? `; hull insurance paid ${money(f.payout)}` : ''}.`,
        icon:    f.icon,
        duration: 11000,
      } : {
        type:    'danger',
        title:   `Mechanical Failure: ${f.aircraftName}`,
        message: `${f.label} detected on ${f.tailNumber || f.aircraftName}. Grounded for ${f.weeksGrounded} week${f.weeksGrounded !== 1 ? 's' : ''}. Repair ${money(f.repairCost)}${f.baseCode ? ` at your ${f.baseCode} base` : ''}.`,
        icon:    f.icon,
        duration: 8000,
      }));
      const baseOpenToasts = [
        ...baseBuild.opened.map(b => ({
          type: 'success', icon: '\uD83D\uDD27', duration: 9000,
          title: `\uD83D\uDD27 ${mroLevelDef(b.level)?.name ?? 'Jet base'} open — ${b.code}`,
          message: `Your ${b.code} base is certified and taking work. It reaches full effectiveness over the next six months.`,
        })),
        ...baseBuild.upgraded.map(b => ({
          type: 'success', icon: '\uD83D\uDD27', duration: 9000,
          title: `\uD83D\uDD27 ${b.code} upgraded to ${mroLevelDef(b.level)?.name ?? 'a higher tier'}`,
          message: `Heavier work can now be done in-house at ${b.code}.`,
        })),
        ...loungeBuild.opened.map(code => ({
          type: 'success', icon: '\uD83D\uDECB', duration: 9000,
          title: `\uD83D\uDECB Lounge open — ${code}`,
          message: `Your ${code} lounge is taking guests. Business travellers on routes through `
                 + `${code} now rate you higher, premium ground costs there have dropped, and you `
                 + `can sell day passes on the Ancillaries tab.`,
        })),
        ...stationBuild.opened.map(st => ({
          type: 'success', icon: '\uD83D\uDEEB', duration: 9000,
          title: `\uD83D\uDEEB ${stationLevelDef(st.level)?.name ?? 'Ground station'} open — ${st.code}`,
          message: `Your own ramp crews are handling ${st.code}. Ground handling there is cheaper from this `
                 + `week and your on-time rate gets a lift; both reach full effect over the next three months.`,
        })),
        ...stationBuild.upgraded.map(st => ({
          type: 'success', icon: '\uD83D\uDEEB', duration: 9000,
          title: `\uD83D\uDEEB ${st.code} upgraded to ${stationLevelDef(st.level)?.name ?? 'a bigger station'}`,
          message: `${st.code} can now self-handle more of your departures.`,
        })),
        ...(stationOverflowNew ?? []).map(o => ({
          type: 'warning', icon: '\uD83D\uDEEB', duration: 10000,
          title: `\uD83D\uDEEB ${o.code} ground station is over capacity`,
          message: `You now fly ${o.departures} departures a week from ${o.code}; your `
                 + `${stationLevelDef(o.level)?.name ?? 'station'} handles ${o.capacity}. The rest go to the `
                 + `contractor at the full rate, so the station saves less every week you grow. Upgrading `
                 + `builds in place without taking it offline.`,
        })),
        ...(cateringTick?.expiringSoon ?? []).map(c => ({
          type: 'warning', icon: '\uD83C\uDF7D', duration: 10000,
          title: `\uD83C\uDF7D ${CATERING_SUPPLIER_MAP[c.supplierId]?.name ?? 'Catering'} contract ends in ${contractWeeksLeft(c, curAbsWeek)} weeks`,
          message: `Your ${coverageLabel(c.coverage)} catering contract lapses soon. After that those airports pay the `
                 + `standard rate until you sign again — at whatever the book is offering then.`,
        })),
        ...(cateringTick?.expired ?? []).map(c => ({
          type: 'info', icon: '\uD83C\uDF7D', duration: 9000,
          title: `\uD83C\uDF7D ${CATERING_SUPPLIER_MAP[c.supplierId]?.name ?? 'Catering'} contract ended`,
          message: `Your ${coverageLabel(c.coverage)} contract has run its term. Those airports are back on the `
                 + `standard catering rate. Sign a new one on the Operations page.`,
        })),
        ...travelPartnerToasts(report.travelPartnerEvents, report.travelPartnersNext, curAbsWeek),
      ];

      // 5. Build recovery toasts (aircraft that just came back from grounding).
      //    An aircraft recovers this tick if it started the week grounded with
      //    ≤1 week left: that week has now been served (finishDowntimeWeek in the
      //    aging step), so it is back in service for next week.
      const recoveredAircraft = state.fleet
        .filter(a => a.status === 'grounded' && (a.groundedWeeksLeft ?? 1) <= 1)
        .filter(a => !failedIds.has(a.id)); // don't re-announce ones that just failed again
      const recoveryToasts = recoveredAircraft.map(a => ({
        type:    'success',
        title:   `Back in Service: ${a.name}`,
        message: `${a.tailNumber || a.name} has completed repairs and returned to service.`,
        icon:    '✅',
        duration: 5000,
      }));

      // Merge lease warnings, failures, and recovery toasts in (after agedFleet is built)
      const checkToasts = [
        ...baseOpenToasts,
        ...checksStarted.map(c => ({ type: 'info', title: `🔧 ${c.checkType} check ${c.auto ? 'auto-scheduled' : 'started'} — ${c.name}`, message: `${c.tailNumber || c.name} is in the shop for ${c.weeks} week${c.weeks !== 1 ? 's' : ''}. Cost: ${c.cost.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}.${c.auto ? ' Booked automatically by your maintenance team.' : ''}`, icon: '🔧', duration: 7000 })),
        ...checksForced.map(c => ({ type: 'danger', title: `⚠️ Forced grounding — ${c.name}`, message: `${c.tailNumber || c.name} blew past its ${c.checkType}-check window. Regulator-grounded ${c.weeks} week${c.weeks !== 1 ? 's' : ''}; rushed check ${c.cost.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}.`, icon: '⚠️', duration: 10000 })),
        ...completedChecks.map(c => (c.checkType === 'P2F'
          ? { type: 'success', title: `📦 Freighter conversion complete — ${c.name}`, message: `${c.tailNumber || c.name} is back as a ${getAircraftType(c.toTypeId)?.name ?? 'freighter'}, ready for cargo routes.`, icon: '📦', duration: 7000 }
          : { type: 'success', title: `✅ ${c.checkType} check complete — ${c.name}`, message: `${c.tailNumber || c.name} has returned to service.`, icon: '✅', duration: 5000 })),
      ];
      // Reserve cover toasts. Gap warnings fire once per incident: only for
      // broken tails that were NOT already listed as gapped last week.
      const prevGapIds = new Set((state.lastReport?.coverage?.gaps ?? []).map(g => g.original?.id));
      const fmtUsd = n => (n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
      const coverToastsFor = (pass, skipGapIds) => [
        ...pass.coversStarted.map(c => ({
          type: 'info', icon: '🛡️', duration: 7000,
          title: `🛡️ Reserve dispatched — ${c.reserve.name}`,
          message: `${c.reserve.tailNumber || c.reserve.name} is covering ${c.routes} route${c.routes !== 1 ? 's' : ''} for ${c.original.name} while it's out of service.`,
        })),
        ...pass.coversEnded.map(c => ({
          type: 'success', icon: '🛡️', duration: 5000,
          title: `🛡️ Cover complete — ${c.reserve.name}`,
          message: `${c.original.name} is back; ${c.reserve.tailNumber || c.reserve.name} returned ${c.routes} route${c.routes !== 1 ? 's' : ''} and is standing by again.`,
        })),
        ...pass.coversPermanent.map(c => ({
          type: 'info', icon: '🛡️', duration: 7000,
          title: `🛡️ Cover made permanent — ${c.reserve.name}`,
          message: `${c.original.name} left the fleet mid-cover, so ${c.reserve.name} keeps its ${c.routes} route${c.routes !== 1 ? 's' : ''}.`,
        })),
        ...pass.coverGaps.filter(g => !skipGapIds.has(g.original?.id)).map(g => ({
          type: 'warning', icon: '🛡️', duration: 9000,
          title: `🛡️ No cover for ${g.original.name}`,
          message: `${coverGapLine(g, fmtUsd)}.`,
        })),
      ];
      const coverToasts = coverToastsFor(coverPass, prevGapIds);
      if (leaseAutoRenewed.length > 0) {
        const n = leaseAutoRenewed.length;
        const yrs = leaseAutoRenewSetting(state).addWeeks / 52;
        leaseWarningToasts.push({
          type:     'info',
          icon:     '🔁',
          title:    `🔁 ${n} lease${n !== 1 ? 's' : ''} auto-renewed`,
          message:  `${leaseAutoRenewed.slice(0, 6).join(', ')}${n > 6 ? `, +${n - 6} more` : ''} — `
                  + `+${yrs} year${yrs !== 1 ? 's' : ''} each at the rate signed. Change the rule or mark tails "let expire" in Fleet.`,
          duration: 7000,
        });
      }
      newToasts.push(...leaseWarningToasts, ...failureToasts, ...recoveryToasts, ...checkToasts, ...coverToasts, ...loyaltyToasts);

      // Aircraft that sat out the week with nobody to fly them. The tick parks
      // them silently (tickPrep crewGroundedIds), and a new player who never
      // found Company ▸ Operations flew six routes of nobody with no idea why
      // (Discord 2026-09-21). Only tails with a route count — an idle spare
      // without crew is costing nothing it wasn't already.
      {
        const routed = new Set([...(state.routes ?? []), ...(state.cargoRoutes ?? [])].map(r => r.aircraftId));
        const parked = (prep.crewGroundedIds ?? []).filter(id => routed.has(id));
        if (parked.length > 0) {
          const inTraining = LABOR_GROUPS.some(g => (state.labor?.[g.id]?.pipeline ?? []).length > 0);
          newToasts.push({
            type: 'danger', icon: '🧑‍✈️',
            title: `${parked.length} aircraft grounded — no crew`,
            message: `${parked.length === 1 ? 'One aircraft' : `${parked.length} aircraft`} with routes had nobody to fly ${parked.length === 1 ? 'it' : 'them'} this week, so ${parked.length === 1 ? 'its routes' : 'their routes'} carried no passengers. `
              + (inTraining
                ? 'Crew are in training and the aircraft fly again as they qualify. Check Company ▸ Operations to see if you need more.'
                : 'Hire pilots and cabin crew in Company ▸ Operations.'),
            duration: 10000,
          });
        }
      }

      // Reserve pay, said once. Staff above the requirement used to cost
      // nothing; a save from before that carrying a real surplus (an acquired
      // airline whose aircraft were sold) meets the charge here, with the two
      // ways out. New games never see it: they start with no spare staff.
      if (state.crewPipeline && !state.reservePayNoticed
          && (report.totalReservePay ?? 0) >= 0.02 * (report.totalLaborCosts ?? 0) && (report.totalReservePay ?? 0) > 0) {
        newToasts.push({
          type: 'info', icon: '🧑‍✈️',
          title: 'Spare staff are now paid as reserves',
          message: `You have more trained staff than your fleet needs. They are now paid ${Math.round(RESERVE_PAY_RATE * 100)}% of a normal wage `
            + `(${formatMoney(report.totalReservePay)} this week) and in return lift morale and on-time performance. `
            + 'Keep them for growth or release them in Company ▸ Operations.',
          duration: 14000,
        });
      }

      // Encroachment notifications — a rival entering or leaving one of your routes.
      for (const ev of encroachEvents ?? []) {
        if (ev.type === 'enter') {
          newToasts.push({
            type: 'warning', icon: '🪧',
            title: `${ev.name} entered ${ev.origin}–${ev.destination}`,
            message: `${ev.name} sees your fares on ${ev.origin}–${ev.destination} and has launched a competing service. Expect to lose some traffic unless you respond on price or frequency.`,
            duration: 9000,
          });
        } else if (ev.type === 'dormant') {
          newToasts.push({
            type: 'success', icon: '🏳️',
            title: `${ev.name} backed off ${ev.origin}–${ev.destination}`,
            message: `${ev.name} has stopped fighting you on price on ${ev.origin}–${ev.destination}. It's keeping a small presence there but no longer undercutting hard — raise fares too far and it'll come back swinging.`,
            duration: 8000,
          });
        } else if (ev.type === 'reawaken') {
          newToasts.push({
            type: 'warning', icon: '🪧',
            title: `${ev.name} is contesting ${ev.origin}–${ev.destination} again`,
            message: `Your fares on ${ev.origin}–${ev.destination} got fat again and ${ev.name} has resumed aggressive pricing and frequency on the route.`,
            duration: 9000,
          });
        } else if (ev.type === 'exit') {
          newToasts.push({
            type: 'success', icon: '🏳️',
            title: `Competitor withdrew from a route`,
            message: `A rival has pulled out of one of your routes — the lane is yours again.`,
            duration: 6000,
          });
        }
      }

      // Morale drifts toward target (based on pay) at 12% per week — but the
      // ceiling is what the money buys MINUS whatever the union is still
      // carrying from talks that went nowhere. Money alone used to be enough.
      // Crew pipeline: a save that has the flag but no headcount (from before the
      // pipeline existed) is seeded to its CURRENT fleet here — fully staffed.
      const currentLabor = state.crewPipeline
        ? ensureCrewSeeded(state.labor ?? DEFAULT_LABOR_STATE, state.fleet ?? [], (a) => getAircraftType(a.typeId))
        : (state.labor ?? DEFAULT_LABOR_STATE);
      const grievancePrev = relationsPrev.grievance ?? DEFAULT_LABOR_RELATIONS.grievance;
      const updatedLabor = {};
      // Turn times (models/turnTimes.js): quick turns wear ground staff (and a
      // little cabin crew) down; padded turns ease them. Zero on standard turns.
      const turnLift = turnTimeEffectsOf(state).moraleLift;
      // Crew pipeline (A7): the week we are advancing INTO — batches whose
      // training finishes by then join the line.
      const crewAbsWeek = absoluteWeek(state.year ?? 1, state.week ?? 1) + 1;
      for (const [id, g0] of Object.entries(currentLabor)) {
        // The market catches up: a premium over 1.0× erodes ~6%/yr (labor.js) —
        // unless the player has locked this group's rate (SET_PAY_INDEXED).
        const g = g0.indexed ? g0 : { ...g0, payMultiplier: erodePayPremium(g0.payMultiplier) };
        // Reserve staff lift what pay alone buys (labor.js "Reserve staff"):
        // rosters with slack. Zero without spare people or the crew pipeline.
        const reserveLift = state.crewPipeline && g.headcount != null
          ? reserveMoraleBonus(currentLabor, id, state.fleet ?? [], (a) => getAircraftType(a.typeId)) : 0;
        const turnShift = turnLift?.[id] ?? 0;
        const target   = grievedMoraleTarget(Math.max(5, Math.min(100, moraleTarget(g.payMultiplier) + reserveLift + turnShift)), grievancePrev?.[id]);
        const newMorale = g.morale + (target - g.morale) * 0.12;
        const morale = Math.max(5, Math.min(100, Math.round(newMorale * 10) / 10));
        if (!state.crewPipeline || g.headcount == null) {
          updatedLabor[id] = { ...g, morale };
          continue;
        }
        // Talent market: the recruiting queue fills at this week's intake, and
        // those recruits start training now (models/talentMarket.js).
        const relPay = relativePay(state, id, g.payMultiplier);
        let pipeline = g.pipeline ?? [];
        let recruitFields = {};
        const waiting = Math.max(0, Number(g.recruiting) || 0);
        if (waiting > 1e-9) {
          const cap = weeklyIntakeUnits(
            crewRequired(id, state.fleet ?? [], (a) => getAircraftType(a.typeId)), relPay);
          const release = Math.min(waiting, cap);
          const left = waiting - release;
          pipeline = [...pipeline, { count: release, readyAbsWeek: crewAbsWeek + (CREW_LEAD_WEEKS[id] ?? 1) }];
          recruitFields = {
            recruiting: left > 1e-6 ? Math.round(left * 10000) / 10000 : 0,
            intake: { absWeek: crewAbsWeek, used: release },
          };
        }
        let joined = 0;
        const stillTraining = [];
        for (const batch of pipeline) {
          if ((batch?.readyAbsWeek ?? 0) <= crewAbsWeek) joined += Number(batch?.count) || 0;
          else stillTraining.push(batch);
        }
        const onLine = (Number(g.headcount) || 0) + joined;
        // Pay is read RELATIVE to the going rate (1.0× in solo).
        const left = onLine * crewAttritionRate(relPay, morale);
        updatedLabor[id] = {
          ...g, ...recruitFields, morale,
          headcount: Math.max(0, Math.round((onLine - left) * 100) / 100),
          pipeline: stillTraining,
          lastLeavers: left,   // read by withAutoReplace after the week
        };
      }

      // ── Labor relations: unrest, strikes, contract negotiations ──────────
      const relAbsWeek = absoluteWeek(state.year, state.week);
      let updatedRelations = {
        ...DEFAULT_LABOR_RELATIONS,
        ...relationsPrev,
        unrest: tickUnrest(updatedLabor, relationsPrev.unrest, grievancePrev),
        grievance: tickGrievance(grievancePrev),
      };

      // 1. Tick down an active strike; announce the end of the walkout.
      if (activeStrike) {
        const weeksLeft = activeStrike.weeksLeft - 1;
        if (weeksLeft <= 0) {
          const gName = LABOR_GROUP_MAP[activeStrike.group]?.name ?? activeStrike.group;
          updatedRelations.strike = null;
          updatedRelations.strikeCooldownUntilAbsWeek = relAbsWeek + STRIKE_COOLDOWN_WEEKS;
          updatedRelations.unrest = { ...updatedRelations.unrest, [activeStrike.group]: 20 };
          newToasts.push({
            type: 'info', icon: '🤝',
            title: `Strike over — ${gName} back at work`,
            message: `The ${gName.toLowerCase()} walkout has ended after ${activeStrike.totalWeeks} week${activeStrike.totalWeeks !== 1 ? 's' : ''}. Unrest has eased for now — fix the pay dispute or they will be back on the picket line.`,
            duration: 9000,
          });
        } else {
          updatedRelations.strike = { ...activeStrike, weeksLeft };
        }
      } else {
        // 2. No strike running — roll for a new walkout starting next week.
        const newStrike = rollStrike(
          updatedRelations.unrest, relAbsWeek, updatedRelations.strikeCooldownUntilAbsWeek);
        if (newStrike) {
          const gName = LABOR_GROUP_MAP[newStrike.group]?.name ?? newStrike.group;
          updatedRelations.strike = newStrike;
          newToasts.push({
            type: 'danger', icon: '✊',
            title: `STRIKE — ${gName} walk out`,
            message: `Your ${gName.toLowerCase()} are on strike over pay: ~${Math.round(newStrike.severity * 100)}% of flights cancelled for up to ${newStrike.totalWeeks} week${newStrike.totalWeeks !== 1 ? 's' : ''}. Settle in Operations → Labor (15% raise) or wait it out.`,
            duration: 12000,
          });
        }
      }

      // 3. Contract negotiations are gone (Discord, 2026-10-04). Unions used to
      //    table a pay demand every two or three years and treat silence as a
      //    refusal; the asks also ratcheted pay toward the cap over a long game.
      //    Pay is now the player's call alone; unrest still builds from low pay
      //    and morale, and strikes still follow it. A demand left open on an old
      //    save closes here with no penalty.
      if (updatedRelations.negotiation) updatedRelations.negotiation = null;

      // ── Loan repayments ──────────────────────────────────────────────────
      const currentLoans = state.loans ?? [];
      let totalLoanPayments = 0;
      let totalLoanInterest = 0;
      const updatedLoans = currentLoans
        .map(loan => {
          if (loan.weeksRemaining <= 0) return null;
          const weeklyRate = loan.interestRate / 52;
          const interestThisWeek = Math.round(outstandingBalance(loan) * weeklyRate);
          totalLoanPayments += loan.weeklyPayment;
          totalLoanInterest += interestThisWeek;
          return {
            ...loan,
            weeksRemaining:    loan.weeksRemaining - 1,
            totalInterestPaid: (loan.totalInterestPaid ?? 0) + interestThisWeek,
          };
        })
        .filter(Boolean)
        .filter(l => l.weeksRemaining > 0);

      // Corporate income tax — 21% on positive EBT (earnings before tax).
      // EBT = operating profit − depreciation − loan INTEREST. Loan principal is a
      // balance-sheet repayment, NOT a deductible expense, so it is excluded from the
      // tax base (previously the full loan payment was deducted, which under-taxed
      // leveraged airlines and turned debt into a tax shelter).
      // ── Charter contracts: settle the week the engine just flew ───────────
      // Operating revenue and cost are already inside report.cashDelta (the tick
      // folds them in with the routes). What is left is what a contract ENDING
      // costs or pays: a breach penalty, and the delivery record.
      // Settled against the COVERED list: a contract a reserve picked up this
      // week was flown, not breached, and settleCharters must see the same
      // assignment the tick did.
      const charterSettle = settleCharters({ ...state, charters: coverPass.charters }, report);
      const charterPenalties = charterSettle.penalties;

      // ── Aircraft purchase payments (order book §2) ───────────────────────
      // Instalments and delivery balances on orders signed under the
      // `orderBook` flag, for every payment due by the week this tick moves
      // into — the same week the delivery pass below uses, so a balance and
      // its aircraft always land together. Capital, not cost: it leaves the
      // bank (preTaxProfit) but is not deductible (depreciation carries the
      // airframe). Always cash: charged whether or not the bank can cover it.
      // Classic orders carry no schedule, so a classic week charges nothing
      // and pendingOrders comes back as the same array.
      const orderPaySettle   = settleDuePayments(state.pendingOrders ?? [], absoluteWeek(state.year, state.week) + 1);
      const aircraftPayments = orderPaySettle.total;

      // ── Group structure (subsidiaries §7.3) ──────────────────────────────
      // Each subsidiary's admin overhead, and the holding company's
      // coordination cost. Both 0 with one airline, so a one-airline week is
      // unchanged to the cent.
      const subsidiaryAdminByBrand = {};
      for (const b of groupBrands(state)) {
        const a = brandAdminWeekly(state, b);
        if (a > 0) subsidiaryAdminByBrand[b.id] = a;
      }
      const subsidiaryAdmin   = Object.values(subsidiaryAdminByBrand).reduce((x, y) => x + y, 0);
      const groupCoordination = groupCoordinationWeekly(state, report.totalHQCost ?? 0);
      const structureCost     = subsidiaryAdmin + groupCoordination;
      if (structureCost > 0) report.subsidiaryAdminByBrand = subsidiaryAdminByBrand;

      const CORPORATE_TAX_RATE = 0.21;
      const weeklyDepreciation = fleetWeeklyDepreciation(state.fleet);
      // Seasonal reactivation fees are a deductible operating expense, treated like
      // lease redelivery: they reduce the tax base and flow through the weekly P&L
      // (so the debrief shows them as a cost line and cash reconciles exactly).
      // A returned security deposit is a return of capital, not income: the money
      // was paid out at order time without ever passing through the P&L, so it
      // must not be taxed on the way back. It IS cash, though, so it belongs in
      // preTaxProfit below — this game's P&L card is walked row by row against
      // the week's cash movement, and a movement with no row is a reconciliation
      // failure by design.
      const taxableIncome   = adjustedCashDelta - weeklyDepreciation - totalLoanInterest - leaseRedeliveryCost - seasonalReactivationCost - maintCheckSpend - aogSpend + aogInsurance - charterPenalties - structureCost;
      const corporateTax    = Math.round(Math.max(0, taxableIncome) * CORPORATE_TAX_RATE);
      // Cash movement: operating cash − full loan payment − reactivation fees − tax.
      const preTaxProfit    = adjustedCashDelta - totalLoanPayments - leaseRedeliveryCost - seasonalReactivationCost - maintCheckSpend - aogSpend + aogInsurance + leaseDepositRefund - charterPenalties - aircraftPayments - structureCost;
      const newCash = state.cash + preTaxProfit - corporateTax;
      let newWeek = state.week + 1;
      let newYear = state.year;
      if (newWeek > 52) { newWeek = 1; newYear++; }

      // ── The horizon ──────────────────────────────────────────────────────
      // Week 52 of 2050 is the last week flown. The tick completes in full —
      // the player sees a real final week, not a truncated one — and the run
      // is sealed at the bottom of this case. Classic worlds (startYear null)
      // never reach it; a save from before the horizon existed carries
      // horizonExempt and is left alone.
      // Recomputed below once newPhase is known — bankruptcy in the final week
      // is a failure, not a placing, so it outranks the bell.
      const horizonDue = !state.horizonExempt
        && !state.runEnded
        && horizonReached(state.startYear, newYear, newWeek);

      // Advance competitor networks (graceful fallback for old saves missing competitors)
      // Era worlds: retire any AI metal that predates its own entry into
      // service before the AI acts on it. Saved 1962 worlds are already flying
      // A321neos (Discord 2026-09-08) — the picker fix stops new ones, this
      // clears the ones already on the books. No-op in classic worlds.
      const currentCompetitors = healAnachronisticCompetitorFleets(
        state.competitors ?? sampleAndInitializeCompetitors(25),
        calendarYear(state),
      );
      const weekNumber = (state.year - 1) * 52 + state.week;

      // World events reach the AI as well as the player: the same demand model
      // the player's routes book against, and the event fuel shock (the AI has
      // no hedges and never read the fuel index, so only the shock is applied).
      const aiWorld = {
        demandMultFor: buildEventDemandModel(allEvents).multFor,
        fuelMult: clampImpact(allEvents.reduce((m, ev) => m * (ev.effects?.fuelMult ?? 1), 1)),
      };
      // Belly cargo (models/bellyCargo.js): the same market the player's tick
      // just flew in, so rival holds and rival freighters see the same lanes.
      const aiBelly = bellyMarketForState(state, {
        gameDate, demandMultFor: aiWorld.demandMultFor,
        groundedIds: state.crewGroundedIds ?? null,
      });
      if (aiBelly) aiWorld.belly = aiBelly;

      // Adaptive competitor AI: expansion, cuts, capacity responses, pricing
      // reactions, distress/fire sales, bankruptcies, mergers, and startups.
      // Smart-rival worlds also weigh what each of your flights offers — its
      // seats and its quality score, as this week's tick flew them.
      const aiSmart = state.smartRivalsWorld === true;
      const aiFlown = aiSmart ? new Map((report.routeResults ?? []).map(rr => [rr.routeId, rr])) : null;
      const aiPlayerRoutes = state.routes.map(r => {
        const flown = aiFlown?.get(r.id);
        return {
          origin:          r.origin,
          destination:     r.destination,
          weeklyFrequency: r.weeklyFrequency,
          ticketPrice:     pairPricesFor(state, routePairKey(r.origin, r.destination), routeBrandIdIn(state.fleet ?? [], r))?.economy
                             ?? r.ticketPrice,
          ...(flown?.configuredSeatsOneWay > 0 && r.weeklyFrequency > 0
            ? { seats: flown.configuredSeatsOneWay / r.weeklyFrequency } : {}),
          ...(flown?.qualityScore != null ? { quality: flown.qualityScore } : {}),
        };
      });
      const { competitors: aiCompetitors, events: competitorEvents, entrants: aiEntrants } =
        tickCompetitorAI(currentCompetitors, {
          weekNumber,
          month:           gameMonth,
          playerRoutes:    aiPlayerRoutes,
          playerHubs:      Object.keys(state.hubs ?? {}),
          playerMarketCap: state.marketCap ?? 0,
          playerCampaignSpend: state.targetedMarketing ?? {},
          calendarYear:    calendarYear(state),
          world:           aiWorld,
          // Rival set (era games): rivals waiting for their founding year.
          ...(state.rivalEntrants ? { entrants: state.rivalEntrants, rosterCap: state.rivalRosterCap ?? 0 } : {}),
          noRandomStartups: state.noRandomStartups === true,
          // Field options from the setup screen (absent on older saves = usual).
          ...(state.rivalPressure ? { pressure: state.rivalPressure } : {}),
          ...(state.rivalMergers === false ? { mergers: false } : {}),
          ...(state.rivalStartups ? { startupRate: state.rivalStartups } : {}),
          ...(state.rivalStartupCap ? { startupCap: state.rivalStartupCap } : {}),
          // Rivals' freight arms contest the player's freighters (setup option).
          cargo:             state.rivalFreight === true,
          // Refuelling stops + listed routes as goals (new games only).
          stopsWorld:        state.rivalStopsWorld === true,
          // Smart rivals (models/rivalBrain.js; new games only).
          smart:             aiSmart,
          playerCargoRoutes: state.cargoRoutes ?? [],
          playerFleet:       state.fleet ?? [],
          // Production-line games: rivals order aircraft off the shared lines
          // and wait for them. The ledger starts at the week being entered —
          // the week this tick's deliveries land.
          lines: state.productionLinesWorld === true ? makeTickLedger({
            competitors:   currentCompetitors,
            // The player's orders AND freighter conversions (data/conversions.js):
            // both take frames of a conversion line's week.
            pendingOrders: lineOrdersOf(state),
            absWeek:       weekNumber + 1,
            scale:         state.productionLineScale ?? SOLO_LINE_SCALE,
          }) : null,
        });

      // Simulate competitor networks, accumulate cash, and track profit history
      // for market cap. Demand on each city pair is shared across every carrier
      // (player included) flying it, and cash-rich carriers pay out dividends
      // instead of hoarding (keeps late-game acquisitions attainable).
      const approxMonth = gameMonth;
      const compPairCounts = buildPairIncumbents(aiCompetitors, state.routes);
      // Smart-rival worlds: the books are kept on the pair contest — what each
      // airline, you included, offers on each city pair after this week's moves.
      if (aiSmart) aiWorld.contest = buildPairContest(aiCompetitors, aiPlayerRoutes);
      // Freight lanes share their pool the same way: every rival freighter and
      // the player's, on the lanes as they stand after this week's moves.
      const compCargoContest = aiCompetitors.some(c => c.cargoRoutes && Object.keys(c.cargoRoutes).length)
        ? buildCargoContest(aiCompetitors, state.cargoRoutes ?? [], state.fleet ?? []) : null;
      const updatedCompetitors = aiCompetitors.map(c => {
        const stats            = withCargoStats(
          computeCompetitorWeeklyStats(c, approxMonth, compPairCounts, aiWorld),
          compCargoContest ? computeCompetitorCargoStats(c, { month: approxMonth, contest: compCargoContest, world: aiWorld }) : null);
        const newCompCash      = (c.cash ?? 0) + retainedProfit(c.cash ?? 0, stats.weeklyProfit,
          aiSmart ? { weeklyCost: stats.weeklyCost } : undefined);
        const newProfitHistory = [...(c.profitHistory ?? []), stats.weeklyProfit].slice(-12);
        const { marketCap: compMarketCap, sharePrice: compSharePrice } =
          computeMarketCap(newProfitHistory, newCompCash, c.baseQualityScore, {
            prevMarketCap: c.marketCap ?? null,
          });
        return {
          ...c,
          weeklyStats:   stats,
          cash:          newCompCash,
          profitHistory: newProfitHistory,
          marketCap:     compMarketCap,
          sharePrice:    compSharePrice,
        };
      });

      // Dramatic market news → toasts (launch/boost/cut stay in the debrief feed).
      for (const ev of competitorEvents) {
        if (ev.type === 'bankrupt') {
          newToasts.push({ type: 'warning', title: `✈️ ${ev.name} Collapses`, duration: 9000,
            message: ev.fleet?.length
              ? `${ev.description} ${ev.fleet.length} aircraft are for sale on the Competition tab for ${LIQUIDATION_WEEKS} weeks.`
              : ev.description });
        } else if (ev.type === 'restructure') {
          newToasts.push({ type: 'info', title: `⚖️ ${ev.name} Restructures`, message: ev.description, duration: 9000 });
        } else if (ev.type === 'ceased') {
          newToasts.push({ type: 'info', title: `🛬 ${ev.name} Ceases Operations`, message: ev.description, duration: 9000 });
        } else if (ev.type === 'merger') {
          newToasts.push({ type: 'info', title: '🤝 Industry Consolidation', message: ev.description, duration: 9000 });
        } else if (ev.type === 'startup') {
          newToasts.push({ type: 'info', title: '🛫 New Entrant', message: ev.description, duration: 8000 });
        } else if (ev.type === 'fireSale') {
          newToasts.push({ type: 'info', title: `💸 ${ev.name} In Trouble`, message: `${ev.description} Check the Competition tab for a discounted acquisition.`, duration: 9000 });
        } else if (ev.type === 'fareWar') {
          newToasts.push({ type: 'danger', title: `🔥 Fare War — ${ev.name}`, message: ev.description, duration: 10000 });
        } else if (ev.type === 'fareWarEnd') {
          newToasts.push({ type: 'info', title: `🕊️ Fare War Over — ${ev.name}`, message: ev.description, duration: 7000 });
        } else if (ev.type === 'cargoLaunch' && ev.attackedPlayer) {
          // A rival's freighters on one of your freight lanes: your tonnage on
          // it drops from next week, so say so rather than let it go quiet.
          newToasts.push({ type: 'warning', title: `📦 ${ev.name} Competes For Your Freight`, message: ev.description, duration: 9000 });
        }
      }

      // Victory can now arrive without a final acquisition: if the last rival
      // goes bankrupt or is absorbed, the skies belong to the player.
      const rivalsGone = updatedCompetitors.length === 0 && (currentCompetitors?.length ?? 0) > 0;
      const lastRivalName = rivalsGone
        ? (competitorEvents.find(e => e.type === 'bankrupt' || e.type === 'merger')?.name ?? null)
        : null;

      // ── Tick codeshare agreement durations (expire old ones) ─────────────
      const tickedCodeshares = (state.codeshareAgreements ?? [])
        .map(a => ({ ...a, weeksRemaining: a.weeksRemaining - 1 }))
        .filter(a => a.weeksRemaining > 0);

      // Notify about newly expired codeshares
      const expiredCodeshares = (state.codeshareAgreements ?? []).filter(a => a.weeksRemaining <= 1);
      for (const a of expiredCodeshares) {
        newToasts.push({
          type:    'info',
          title:   `Codeshare Expired — ${a.competitorName}`,
          message: `Your codeshare agreement with ${a.competitorName} has concluded after 1 year. Renew it in Alliances.`,
          icon:    '🤝',
          duration: 6000,
        });
      }

      // ── Hub construction countdown + throughput history ──────────────────
      const hubConstructionPrev = state.hubConstruction ?? {};
      const newHubConstruction  = {};
      let   hubsAfterBuild      = state.hubs ?? {};
      for (const [code, c] of Object.entries(hubConstructionPrev)) {
        const weeksLeft = (c.weeksLeft ?? 1) - 1;
        if (weeksLeft <= 0) {
          const tName = HUB_TIERS[c.targetTier]?.name ?? 'Hub';
          hubsAfterBuild = {
            ...hubsAfterBuild,
            [code]: { tier: c.targetTier, tierSince: absoluteWeek(newYear, newWeek),
                      ...hubDesignationTag(c.designatedBy ?? hubDesignatedBy(hubsAfterBuild[code])) },
          };
          newToasts.push({
            type: 'success',
            title: `🏗️ ${tName} Complete — ${code}`,
            message: `Construction at ${code} is finished. ${tName} benefits (connecting traffic, quality, cost efficiencies) are now active.`,
            duration: 9000,
          });
        } else {
          newHubConstruction[code] = { ...c, weeksLeft };
        }
      }
      // Rolling 4-week connecting throughput per designated hub (T3 prerequisite)
      const prevThroughput = state.hubThroughput ?? {};
      const newHubThroughput = {};
      for (const code of Object.keys(hubsAfterBuild)) {
        newHubThroughput[code] = [
          ...(prevThroughput[code] ?? []),
          report.hubThroughput?.[code] ?? 0,
        ].slice(-4);
      }

      // ── Bankruptcy condition tracking ─────────────────────────────────────
      // Condition 1: missed loan payment = week where loans were due AND cash went negative
      const missedThisWeek = totalLoanPayments > 0 && newCash < 0;
      const newMissedLoanPayments = (state.missedLoanPayments ?? 0) + (missedThisWeek ? 1 : 0);

      // Condition 2: consecutive negative weeks (resets on recovery)
      const newConsecutiveNegativeWeeks = newCash < 0
        ? (state.consecutiveNegativeWeeks ?? 0) + 1
        : 0;

      // Warning toasts
      if (missedThisWeek && newMissedLoanPayments === 1) {
        newToasts.push({ type: 'danger', title: '⚠️ Missed Loan Payment (1/3)', message: "You missed a loan payment. Miss 2 more and your airline will be declared bankrupt.", duration: 9000 });
      }
      if (missedThisWeek && newMissedLoanPayments === 2) {
        newToasts.push({ type: 'danger', title: '🚨 Missed Loan Payment (2/3)', message: "Critical: one more missed payment and bankruptcy will be triggered.", duration: 10000 });
      }
      if (newConsecutiveNegativeWeeks === 3) {
        newToasts.push({ type: 'warning', title: '⚠️ Cash Warning: 3 Weeks Negative', message: "Your cash has been negative for 3 consecutive weeks. 6 weeks triggers bankruptcy.", duration: 9000 });
      }
      if (newConsecutiveNegativeWeeks === 5) {
        newToasts.push({ type: 'danger', title: '🚨 Final Warning: 5 Weeks Negative', message: "One more week in the red and your airline will be declared bankrupt.", duration: 10000 });
      }

      // Determine bankruptcy and reason
      let newPhase = state.phase;
      let bankruptcyReason = state.bankruptcyReason ?? null;
      if (newMissedLoanPayments >= 3) {
        newPhase = 'bankrupt';
        bankruptcyReason = 'missed_loans';
      } else if (newConsecutiveNegativeWeeks >= 6) {
        newPhase = 'bankrupt';
        bankruptcyReason = 'consecutive_negative';
      }

      const historyEntry = {
        label:       (() => { const d = weekToGameDate(state.week); return `${d.monthName} W${d.weekInMonth} ${shortYearLabel(state)}`; })(),
        week:        state.week,
        year:        state.year,
        cash:        newCash,
        revenue:     report.totalRevenue,
        passengers:  report.totalPassengers ?? 0,   // for the loyalty smoothed pax base
        leases:      report.totalLeases,
        maintenance: report.totalMaintenance,
        fuel:        report.totalFuel,
        ...(report.totalFarmFeeIncome > 0 ? { farmFees: report.totalFarmFeeIncome } : {}),
        ...(report.refineryShare > 0 ? { refineryShare: report.refineryShare, refinerySavings: report.refinerySavings ?? 0 } : {}),
        crew:        report.totalCrew,
        quality:     report.totalQuality,
        landingFees:     report.totalLandingFees    ?? 0,
        catering:        report.totalCatering          ?? 0,
        cateringRevenue: report.totalCateringRevenue   ?? 0,
        ancillaryRevenue: report.totalAncillaryRevenue ?? 0,
        ancillaryCost:    report.totalAncillaryCost    ?? 0,
        groundHandling:  report.totalGroundHandling    ?? 0,
        ...(report.totalGroundStationCosts != null ? { groundStations: report.totalGroundStationCosts } : {}),
        distribution:    report.totalDistributionCost  ?? 0,
        layover:         report.totalLayover           ?? 0,
        compensation:    report.totalCompensation   ?? 0,
        gates:           report.totalGateFees       ?? 0,
        labor:           report.totalLaborCosts     ?? 0,
        familyCosts:     report.totalFamilyBaseCosts ?? 0,
        hqCost:          report.totalHQCost         ?? 0,
        insurance:       report.totalInsurance      ?? 0,
        marketing:       report.totalMarketingSpend ?? 0,
        hubInvestment:   report.totalHubInvestment  ?? 0,
        loyalty:         report.totalLoyaltyCost    ?? 0,
        partnerRevenue:  report.totalPartnerRevenue ?? 0,
        partnerFees:     report.totalPartnerFees    ?? 0,
        cargoRevenue:    report.totalCargoRevenue   ?? 0,
        cargoProfit:     report.totalCargoProfit    ?? 0,
        cargoTonnes:     report.totalCargoTonnes    ?? 0,
        ...(report.totalBellyRevenue != null ? { bellyRevenue: report.totalBellyRevenue, bellyTonnes: report.totalBellyTonnes ?? 0, bellyCost: report.totalBellyCost ?? 0 } : {}),
        charterRevenue:  report.totalCharterRevenue ?? 0,
        charterProfit:   report.totalCharterProfit  ?? 0,
        charterPenalties: charterPenalties,
        loanPayments:       totalLoanPayments,
        loanInterest:       totalLoanInterest,
        leaseRedelivery:    leaseRedeliveryCost,
        leaseDepositReturned: leaseDepositRefund,
        seasonalReactivation: seasonalReactivationCost,
        corporateTax:       corporateTax,
        depreciation:       weeklyDepreciation,
        // Active-event demand swing applied to revenue this week. Folded into the
        // chart's revenue line so profit = revenue − cost reconciles visually.
        eventDemandAdj:     Math.round(eventDemandAdj),
        // Revenue forfeited to cancelled flights during a labor strike.
        strikeLoss:         strikeRevenueLoss,
        strikeVariableSaved,
        totalCost:          report.totalCost + totalLoanPayments + leaseRedeliveryCost + seasonalReactivationCost + maintCheckSpend + aogSpend + structureCost,
        ...(subsidiaryAdmin > 0 ? { subsidiaryAdmin } : {}),
        ...(groupCoordination > 0 ? { groupCoordination } : {}),
        // profit = actual cash change this week (after tax, matches newCash delta)
        profit:             preTaxProfit - corporateTax,
        fuelIndex:          currentFuelIndex,
        // The blended multiplier the week was actually charged at, recorded
        // only when hedges (or a refinery) made it differ from the market
        // index — absent means "equal to fuelIndex". Keeping the key out of
        // unhedged weeks leaves a never-hedged save byte-identical.
        ...(fuelMultiplier !== currentFuelIndex ? { fuelMultiplier } : {}),
        // World events active during this week — the Dashboard's financial
        // history chart uses these for event markers + hover tooltips.
        events:             allEvents.map(e => ({ id: e.id, name: e.name, icon: e.icon, color: e.color })),
        // Per-route revenue breakdown for Finance page prior-week column
        routeRevenues:      Object.fromEntries(
          (report.routeResults ?? []).map(r => [r.routeId, r.revenue])
        ),
      };
      const newHistory = [...state.financialHistory, historyEntry].slice(-52);
      // Per-airline split (models/brandFinance.js). Stored only once the group
      // has 2+ airlines; with one airline it is derived on demand, so saves
      // do not grow.
      const newBrandHistory = appendBrandHistory(state, historyEntry, report);

      // ── Long-term statistics series (Finance ▸ Statistics page) ──────────────
      // A compact per-week KPI record retained far longer than financialHistory
      // (which stays capped at 52 weeks). Only lightweight scalars — no per-route
      // maps — so the save footprint stays small even over decades.
      const statAbsWeek  = (state.year - 1) * 52 + state.week;
      const statRouteById = new Map((state.routes ?? []).map(r => [r.id, r]));
      const statCargoById = new Map((state.cargoRoutes ?? []).map(r => [r.id, r]));
      const statDest      = new Set();
      let   statFlights = 0, statAsk = 0, statRpk = 0, statPaxRev = 0;
      for (const rr of (report.routeResults ?? [])) {
        const r = statRouteById.get(rr.routeId);
        if (r) { statDest.add(r.origin); statDest.add(r.destination); statFlights += (r.weeklyFrequency ?? 0); }
        const seats = rr.configuredSeatsOneWay ?? 0;
        const dist  = rr.distance ?? 0;
        const pax   = rr.passengers ?? 0;
        statAsk    += seats * dist * 2;   // ASK — both directions
        statRpk    += pax   * dist * 2;   // RPK — both directions
        statPaxRev += rr.revenue ?? 0;    // passenger route revenue (incl. connecting)
      }
      for (const cr of (report.cargoRouteResults ?? [])) {
        const r = statCargoById.get(cr.routeId);
        if (r) { statDest.add(r.origin); statDest.add(r.destination); statFlights += (r.weeklyFrequency ?? 0); }
      }
      const statsEntry = {
        label:   historyEntry.label,
        week:    state.week,
        year:    state.year,
        absWeek: statAbsWeek,
        // Passenger segmentation (one-way boardings per direction; ×2 for round trips)
        paxOrganic:     report.paxOrganic    ?? report.totalPassengers ?? 0,
        paxConnecting:  report.paxConnecting ?? 0,
        paxInterline:   report.paxInterline  ?? 0,
        // Network size
        routes:         (report.routeResults?.length ?? 0) + (report.cargoRouteResults?.length ?? 0),
        flights:        statFlights,
        destinations:   statDest.size,
        fleet:          agedFleet?.length ?? state.fleet?.length ?? 0,
        // Financials (mirror historyEntry so charts reconcile with the P&L)
        // report.totalRevenue is ALREADY the grand total: the simulator folds every
        // freighter's revenue into it inside the cargo loop and then returns it with
        // partner O&D added. totalCargoRevenue and totalPartnerRevenue are breakdowns
        // OF that money, not additions to it — the P&L card says so too. Adding cargo
        // back on here counted every freight dollar twice, so a cargo-heavy airline's
        // "Weekly Revenue" tile disagreed with its own P&L and the Revenue-mix chart's
        // Passenger band (revenue − partner − cargo) absorbed the surplus as pax money.
        revenue:        report.totalRevenue ?? 0,   // grand total operating revenue (incl. cargo + partner)
        partnerRevenue: report.totalPartnerRevenue ?? 0,
        cargoRevenue:   report.totalCargoRevenue   ?? 0,
        ...(report.totalBellyRevenue != null ? { bellyRevenue: report.totalBellyRevenue } : {}),
        charterRevenue: report.totalCharterRevenue ?? 0,
        cost:           historyEntry.totalCost,
        profit:         historyEntry.profit,
        cash:           newCash,
        // Efficiency
        loadFactor:     statAsk > 0 ? +(statRpk / statAsk).toFixed(4) : 0,
        yield:          statRpk > 0 ? +(statPaxRev / statRpk).toFixed(4) : 0,   // $ per RPK
        ask:            Math.round(statAsk),
      };
      const newStats = [...(state.statsHistory ?? []), statsEntry].slice(-STATS_HISTORY_CAP);

      // ── Player market cap (trailing 12 weeks, using newHistory which includes this week) ──
      const playerProfitHistory = newHistory.slice(-12).map(h => h.profit);
      // The published cap is a smoothed series now: it converges toward this
      // week's fair value inside a widening band instead of teleporting to it.
      // Passing last week's print is what turns that on — see publishMarketCap.
      const { marketCap: newMarketCap, sharePrice: newSharePrice } =
        computeMarketCap(playerProfitHistory, newCash, state.awareness ?? 5, {
          prevMarketCap: state.marketCap ?? null,
        });

      // Era games: one compact row per COMPLETED game year, so the sweep of a
      // century survives the weekly series' cap. Era-gated so classic saves are
      // byte-identical.
      let newStatsYearly = state.statsHistoryYearly;
      if (state.startYear != null && newWeek === 1 && newYear === state.year + 1) {
        const yrRows = newHistory.filter(h => h.year === state.year);
        const ysum = (k) => Math.round(yrRows.reduce((sum, h) => sum + (h[k] ?? 0), 0));
        newStatsYearly = [...(state.statsHistoryYearly ?? []), {
          year:         state.year,                              // ordinal, like every stored week
          calendarYear: state.startYear + state.year - 1,
          label:        String(state.startYear + state.year - 1),
          revenue:      ysum('revenue'),
          profit:       ysum('profit'),
          passengers:   ysum('passengers'),
          cargoRevenue: ysum('cargoRevenue'),
          cash:         newCash,
          marketCap:    newMarketCap,
          fleet:        agedFleet.filter(a => a.status !== 'retired').length,
          routes:       state.routes.length,
          fuelIndex:    currentFuelIndex,
        }].slice(-150);
      }

      // ── Board objectives check ───────────────────────────────────────────────
      const objectivesEnabled = state.objectivesEnabled ?? true;

      // Era games: objective thresholds and rewards scale with the era (§4).
      // Classic games pass no scalers — identity.
      const _objCy  = calendarYear(state);
      const _objRev = eraRevenueScale(_objCy);
      const _objPax = eraPaxScale(_objCy);
      const _objCap = eraCapitalScale(_objCy) ?? 1;

      const objectiveSnap = {
        ...(_objRev != null ? {
          M: (x) => Math.max(1_000, Math.round(x * _objRev / 1_000) * 1_000),
          P: (x) => Math.max(100,   Math.round(x * _objPax / 100)   * 100),
        } : {}),
        routes:           state.routes,   // current routes (weeksOpen not yet incremented — fine for checks)
        fleet:            agedFleet,      // fleet after aging tick, before deliveries
        gates:            state.gates ?? {},
        financialHistory: newHistory,
        lastReport:       report,
        weekProfit:       preTaxProfit - corporateTax,
        cash:             newCash,
        marketCap:        newMarketCap,
        year:             newYear,
        week:             newWeek,
      };

      // For old saves that pre-date objectives: silently pre-mark already-met
      // objectives so the player only earns credit for future achievements.
      const currentObjectives = !objectivesEnabled
        ? []
        : state.objectives?.length
          ? state.objectives
          : initialObjectivesForState(objectiveSnap);

      let objectiveCashBonus = 0;
      let updatedObjectives = currentObjectives;
      // Collected for the news log: the toast is transient, the news row is not.
      const completedObjectiveRows = [];

      if (objectivesEnabled && currentObjectives.length > 0) {
        const { newlyCompleted } = checkObjectives(currentObjectives, objectiveSnap);
        updatedObjectives = currentObjectives.map(obj => {
          if (!newlyCompleted.includes(obj.id)) return obj;
          const tmpl = getObjective(obj.id);
          const scaledReward = Math.round((tmpl?.reward ?? 0) * _objCap);
          objectiveCashBonus += scaledReward;
          completedObjectiveRows.push({
            id: obj.id, title: tmpl?.title ?? obj.id,
            reward: tmpl?.reward ?? 0, desc: tmpl?.desc ?? null, icon: tmpl?.icon ?? '🏅',
          });
          newToasts.push({
            type:     'success',
            title:    `🏅 Objective Complete — ${tmpl?.title ?? obj.id}`,
            message:  `${objectiveDesc(tmpl, objectiveSnap.M, objectiveSnap.P)} · Board reward: +${scaledReward.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })}`,
            icon:     tmpl?.icon ?? '🏅',
            duration: 9000,
          });
          return { ...obj, completed: true, completedWeek: state.week, completedYear: state.year };
        });
      }

      // ── Deliver pending aircraft orders ──────────────────────────────────────
      const newAbsWeek      = absoluteWeek(newYear, newWeek);

      // ── Board mandates (demand model v4 games; models/boardMandates.js) ─────
      // One goal a quarter, set from where the airline stands; a flat board
      // bonus when met in any week before the quarter ends. No random draw.
      let boardMandate = state.boardMandate ?? null;
      let boardMandateHistory = state.boardMandateHistory ?? null;
      let mandateCashBonus = 0;
      if (economyCycleWorld(state) && objectivesEnabled) {
        const mSnap = {
          report, routes: state.routes, satisfaction: report.satisfaction ?? state.satisfaction ?? null,
          getCountry: (c) => getAirport(c)?.country ?? null, airlineName: state.airlineName,
        };
        const fmtUsd = (v) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
        if (boardMandate?.status === 'open') {
          if (mandateMet(boardMandate, mSnap)) {
            mandateCashBonus = boardMandate.reward;
            boardMandate = { ...boardMandate, status: 'met', metAbsWeek: newAbsWeek };
            newToasts.push({ type: 'success', title: `${mandateIcon(boardMandate)} Board mandate met — ${mandateTitle(boardMandate)}`,
              message: `${mandateDesc(boardMandate)} · Board bonus: +${fmtUsd(boardMandate.reward)}`, duration: 9000 });
            completedObjectiveRows.push({ id: `mandate_q${boardMandate.quarter}`, icon: mandateIcon(boardMandate),
              title: `Board mandate — ${mandateTitle(boardMandate)}`, desc: mandateDesc(boardMandate), reward: boardMandate.reward });
          } else if (newAbsWeek > boardMandate.endAbsWeek) {
            boardMandate = { ...boardMandate, status: 'missed' };
            newToasts.push({ type: 'info', title: `${mandateIcon(boardMandate)} Board mandate missed — ${mandateTitle(boardMandate)}`,
              message: `${mandateDesc(boardMandate)} — the quarter ended first. A new mandate comes with the new quarter.`, duration: 8000 });
          }
        }
        if (boardMandate?.status !== 'open' && quarterOf(newAbsWeek) !== boardMandate?.quarter) {
          if (boardMandate) boardMandateHistory = [...(boardMandateHistory ?? []), boardMandate].slice(-MANDATE.historyCap);
          const next = issueMandate(mSnap, newAbsWeek, _objCap);
          if (next) {
            boardMandate = next;
            newToasts.push({ type: 'info', title: `${mandateIcon(next)} New board mandate — ${mandateTitle(next)}`,
              message: `${mandateDesc(next)} before the quarter ends · Board bonus: ${fmtUsd(next.reward)}`, duration: 9000 });
          }
        }
      }
      const allPending      = orderPaySettle.orders;
      const toDeliver       = allPending.filter(o => o.deliverAbsWeek <= newAbsWeek);
      const remainingOrders = allPending.filter(o => o.deliverAbsWeek >  newAbsWeek);

      // Build delivered aircraft, accumulating used tail numbers to avoid collisions
      const deliveredAircraft = [];
      for (const order of toDeliver) {
        const ordType    = getAircraftType(order.typeId);
        const usedTails  = [
          ...agedFleet.map(a => a.tailNumber),
          ...deliveredAircraft.map(a => a.tailNumber),
        ].filter(Boolean);
        const tailNumber = generateTailNumber(state.hub, state.airlineName, usedTails);
        deliveredAircraft.push({
          ...aircraftFromOrder(order, { tailNumber, fleet: agedFleet, calYear: calendarYear(state) }),
          ...brandTag(order.brandId),
        });
        newToasts.push({
          type:     'success',
          title:    `Aircraft Delivered: ${order.name}`,
          message:  `Your ${ordType?.name ?? order.name} (${tailNumber}) has arrived and is ready for service.`,
          icon:     '✈',
          duration: 7000,
        });
      }
      const finalFleet = [...agedFleet, ...deliveredAircraft];
      // Self-heal legacy duplicate display names (pre-2026-07-17 fleets could
      // mint two "A320neo #18"s). Keep the first of each name; renumber later
      // ones to the next free number for their type. Deterministic, so repeat
      // ticks converge; no-op once names are unique.
      {
        const seen = new Set();
        for (let i = 0; i < finalFleet.length; i++) {
          const a = finalFleet[i];
          if (!a?.name) continue;
          if (!seen.has(a.name)) { seen.add(a.name); continue; }
          const base = a.name.replace(/\s*#\d+\s*$/, '');
          let num = nextAircraftNumber(a.typeId, finalFleet, state.pendingOrders);
          let candidate = `${base} #${num}`;
          while (seen.has(candidate)) candidate = `${base} #${++num}`;
          finalFleet[i] = { ...a, name: candidate };
          seen.add(candidate);
        }
      }
      // Drop routes whose aircraft lease expired this week, and age weeksOpen on survivors
      // If a COVERING tail's lease expired this week, its covered routes go home
      // to the original instead of dying with the lease.
      const leaseSafeRoutes = removedAircraftIds.size > 0
        ? seasonAdjustedRoutes.map(r => (r.coverForAircraftId && removedAircraftIds.has(r.aircraftId))
            ? { ...r, aircraftId: r.coverForAircraftId, coverForAircraftId: null } : r)
        : seasonAdjustedRoutes;
      const survivingRoutes = removedAircraftIds.size > 0
        ? leaseSafeRoutes.filter(r => !removedAircraftIds.has(r.aircraftId))
        : leaseSafeRoutes;
      const finalRoutes = survivingRoutes.map(r => ({
        ...r,
        weeksOpen: (r.weeksOpen ?? 0) + 1,
      }));
      // Same treatment for cargo routes: drop those whose freighter's lease expired,
      // age weeksOpen on survivors (drives the cargo maturity ramp).
      const leaseSafeCargo = removedAircraftIds.size > 0
        ? coverPass.cargoRoutes.map(r => (r.coverForAircraftId && removedAircraftIds.has(r.aircraftId))
            ? { ...r, aircraftId: r.coverForAircraftId, coverForAircraftId: null } : r)
        : coverPass.cargoRoutes;
      const survivingCargo = removedAircraftIds.size > 0
        ? leaseSafeCargo.filter(r => !removedAircraftIds.has(r.aircraftId))
        : leaseSafeCargo;
      const finalCargoRoutes = survivingCargo.map(r => ({
        ...r,
        weeksOpen: (r.weeksOpen ?? 0) + 1,
      }));

      // A tail whose contract ended this week goes back to idle unless it still
      // has a schedule or another contract. Done here rather than in
      // settleCharters because only this point in the tick knows the routes that
      // actually survived the week (lease expiry, closures, reserve hand-backs).
      const charterFleet = (() => {
        const ended = new Set([...charterSettle.completed, ...charterSettle.breached].map(c => c.aircraftId));
        if (ended.size === 0) return finalFleet;
        const stillBusy = (id) =>
          finalRoutes.some(r => r.aircraftId === id) ||
          finalCargoRoutes.some(r => r.aircraftId === id) ||
          charterSettle.charters.some(c => c.aircraftId === id);
        return finalFleet.map(a => (ended.has(a.id) && !stillBusy(a.id) && a.status === 'assigned')
          ? { ...a, status: 'idle' } : a);
      })();

      // A breach is exactly the kind of failure the reputation system is for: the
      // airline signed for lift it could not deliver. Charged on the same channel
      // a forced maintenance check uses, scaled by how big the contract was.
      const charterRepHit = charterSettle.breached
        .reduce((sum, c) => sum + (c.reputationStake ?? 3), 0);

      // ── Reserve aircraft, end of tick ────────────────────────────────────
      // Downtime now ends AFTER the week is flown, and breakdowns and heavy
      // checks begin here too, so this is where covers really start and end:
      // a tail that came back takes its routes home now (not still on the
      // reserve all next week), and one that broke down or went into the shop
      // is covered before its first lost week. The same pure pass as the top of
      // the tick, which then only has to catch what happens between ticks.
      // Runs on the fleet and routes this tick returns (after lease expiry and
      // charter settlement).
      const endCover = applyReserveCovers({
        fleet:         charterFleet,
        routes:        finalRoutes,
        cargoRoutes:   finalCargoRoutes,
        // Contracts too: a tail that breaks down mid-contract is covered before
        // its next working week, and one that is back takes its contract home.
        charters:      charterSettle.charters,
        hubs:          hubsAfterBuild ?? state.hubs ?? {},
        absWeek:       newAbsWeek,
        routeRevenues: historyEntry.routeRevenues ?? {},
      });
      newToasts.push(...coverToastsFor(endCover,
        new Set([...prevGapIds, ...coverPass.coverGaps.map(g => g.original?.id)])));
      // The week's gaps for the debrief: routes that went unflown this week
      // (top pass) plus those that will next week (end pass), once per tail.
      const gapsAfterTick = [...endCover.coverGaps,
        ...coverPass.coverGaps.filter(g => !endCover.coverGaps.some(e => e.original?.id === g.original?.id))];

      // A travel partner walking out is a public falling-out (data/travelPartners.js).
      forcedRepHit += report.travelPartnerRepHit ?? 0;

      // Operational incidents EARNED by management (demand model v4 games,
      // models/incidents.js): a worked-flat fleet with no spares and unhappy
      // crews can melt down. Zero risk — and no random draw — for an airline
      // with slack; nothing at all outside v4.
      const incident = economyCycleWorld(state)
        ? rollIncident(state, fleetAvgUtilizationOf(state.fleet, state.routes, state.cargoRoutes), Math.random,
            state.crewPipeline ? opsReserveCover(state.labor, state.fleet ?? [], (a) => getAircraftType(a.typeId)) : 0)
        : null;
      if (incident) {
        forcedRepHit += incident.reputationHit;
        newToasts.push({
          type: 'danger', title: `🌩️ Operational meltdown at ${incident.airport}`,
          message: `A bad week your operation had no slack to absorb: ${incidentCauseLine(incident.causes)}. `
            + 'Passengers were stranded, and satisfaction and reputation took the hit.',
          duration: 12000,
        });
      }
      // The business cycle (demand model v4 games, models/economyCycle.js):
      // this week was priced on the STORED value (so a forecast built from this
      // state matches the tick); the next value is walked here and stored.
      // Outside v4 nothing is drawn and no key is written.
      const nextEconomyCycle = economyCycleWorld(state)
        ? tickEconomyCycle(state.economyCycle ?? newEconomyCycle(), Math.random())
        : null;
      let newReputationPenalty = (state.reputationPenalty ?? 0) * REP_PENALTY_DECAY + forcedRepHit + charterRepHit;
      newReputationPenalty = newReputationPenalty < 0.1 ? 0 : Math.min(REP_PENALTY_MAX, newReputationPenalty);

      // ── News log ─────────────────────────────────────────────────────────────
      // Everything this week generated that the player might want to look up
      // later. The Weekly Debrief shows the week; this keeps it. Built from the
      // same values the debrief reads, so the two can never disagree.
      const newsProfit = preTaxProfit - corporateTax;
      const bestProfitBefore = Math.max(
        ...(state.statsHistory ?? []).map(h => h.profit ?? 0),
        ...(state.financialHistory ?? []).map(h => h.profit ?? 0),
        Number.NEGATIVE_INFINITY,
      );
      // City loyalty: the AI bank's programs for next week, derived from what
      // each carrier now flies against the player's pull, and any AI
      // devaluation this week (it opens a status match for the player and goes
      // in the news). Classic games: unchanged.
      const aiLoyalty = loyaltyPoolsTick
        ? refreshAiLoyalty({ ...state, loyalty: updatedLoyalty }, updatedCompetitors, curAbsWeek)
        : null;
      const competitorsOut = aiLoyalty ? aiLoyalty.competitors : updatedCompetitors;
      for (const c of aiLoyalty?.devalued ?? []) {
        competitorEvents.push({
          type: 'loyalty_devalued', name: c.name, competitorId: c.id,
          description: `${c.name} devalued its loyalty program by ${((c.loyaltyDevaluation?.cut ?? 0) * 100).toFixed(1)} points. Its members are shopping around: you can status-match them for 3 weeks (Company → Loyalty).`,
        });
      }
      const weekNews = buildWeekNews({
        year: newYear, week: newWeek, absWeek: newAbsWeek,
        newEvents, expiredEvents, competitorEvents,
        deliveries: deliveredAircraft,
        checksCompleted: completedChecks,
        checksForced,
        failures: newFailures,
        completedObjectives: completedObjectiveRows,
        profit: newsProfit,
        bestProfitBefore: Number.isFinite(bestProfitBefore) ? bestProfitBefore : null,
        // Contracts signed THIS week are the ones in the book that were not
        // there before the tick — the acceptance happened in an earlier action,
        // so the news row is stamped with the week it becomes visible.
        chartersSigned:    charterSettle.charters.filter(c => c.startWeek === nowAbsWeek),
        chartersCompleted: charterSettle.completed,
        chartersBreached:  charterSettle.breached,
      });
      // An operational meltdown this airline earned (demand model v4 games).
      if (incident) {
        weekNews.push({
          absWeek: newAbsWeek, year: newYear, week: newWeek,
          category: 'company', kind: 'operational_meltdown', tier: 1,
          subject: null, icon: '🌩️',
          data: { airport: incident.airport ?? null, causes: (incident.causes ?? []).map(c => c.kind) },
        });
      }
      // Your own loyalty moves this week: a devaluation applied, a status match landed.
      for (const n of loyaltyNews) {
        weekNews.push({
          absWeek: newAbsWeek, year: newYear, week: newWeek, category: 'company', tier: 1,
          ...(n.type === 'devalued'
            ? { kind: 'loyalty_devalued', icon: '📉', subject: null, data: { cut: n.cut ?? null, generosity: n.generosity ?? null } }
            : { kind: 'status_match', icon: '🎟️', subject: null, data: { rival: n.rival ?? null, members: n.members ?? null } }),
        });
      }

      // Bankruptcy outranks the bell.
      const horizonNow = horizonDue && newPhase !== 'bankrupt';

      // ── Subsidiary slots (design §4) ─────────────────────────────────────
      // Group net cash at the end of the week unlocks airline slots, for good.
      const prevSlots = unlockedSlots(state);
      const nowSlots  = Math.max(prevSlots, slotsForNetCash(groupNetCash(
        { cash: newCash + objectiveCashBonus + mandateCashBonus, loans: state.loans }, outstandingBalance)));
      if (nowSlots > prevSlots) {
        newToasts.push({
          type: 'success', icon: '🏢', duration: 12000,
          title: nowSlots === 2 ? 'Your group can now open a second airline' : `Your group can now open airline ${nowSlots}`,
          message: 'Found a passenger or cargo airline, in any country, from Company ▸ Group.',
        });
      }
      // Aircraft moving between airlines come back into service.
      const fleetAfterTransfers = endCover.fleet.some(a => a.status === 'transferring')
        ? endCover.fleet.map(a => {
            if (a.status !== 'transferring') return a;
            const left = (a.transferWeeksLeft ?? 1) - 1;
            if (left > 0) return { ...a, transferWeeksLeft: left };
            const { transferWeeksLeft: _t, ...rest } = a;
            return { ...rest, status: 'idle' };
          })
        : endCover.fleet;

      return {
        ...state,
        cash:              newCash + objectiveCashBonus + mandateCashBonus,
        ...(boardMandate ? { boardMandate } : {}),
        ...(boardMandateHistory ? { boardMandateHistory } : {}),
        ...(nextEconomyCycle ? { economyCycle: nextEconomyCycle } : {}),
        week:              newWeek,
        year:              newYear,
        newsLog:           appendNews(state.newsLog, weekNews),
        fleet:             fleetAfterTransfers,
        ...(nowSlots > prevSlots ? { unlockedSlots: nowSlots } : {}),
        charters:          endCover.charters,
        charterReliability: charterSettle.reliability,
        charterDismissed:  pruneDismissed(state.charterDismissed ?? [], newAbsWeek),
        reputationPenalty: newReputationPenalty,
        routes:            endCover.routes,
        cargoRoutes:       endCover.cargoRoutes,
        pendingOrders:     remainingOrders,
        financialHistory:  newHistory,
        ...(newBrandHistory ? { brandHistory: newBrandHistory } : {}),
        statsHistory:      newStats,
        ...(newStatsYearly !== state.statsHistoryYearly ? { statsHistoryYearly: newStatsYearly } : {}),
        lastReport:        { ...report, cashDelta: preTaxProfit - corporateTax,
          ...(incident ? { incident } : {}),
          // Effective revenue includes the world-event demand adjustment that the
          // headline net already reflects; "all-in" cost folds loan payments,
          // lease redelivery, seasonal reactivation fees and corporate tax on top of
          // operating cost so that (revenueEffective − totalCostAll) reconciles to cashDelta.
          revenueEffective: Math.round(report.totalRevenue + eventDemandAdj - strikeRevenueLoss),
          totalCostAll: report.totalCost + totalLoanPayments + leaseRedeliveryCost + seasonalReactivationCost + corporateTax + maintCheckSpend + aogSpend + aircraftPayments,
          // Present only in a week that paid something, so a classic save's
          // reports stay byte-identical (the fuelMultiplier convention).
          ...(aircraftPayments ? { aircraftPayments } : {}),
          loanPayments: totalLoanPayments, loanInterest: totalLoanInterest, leaseRedelivery: leaseRedeliveryCost, leaseDepositReturned: leaseDepositRefund, seasonalReactivation: seasonalReactivationCost, corporateTax, eventDemandAdj: Math.round(eventDemandAdj), strikeLoss: strikeRevenueLoss, strikeVariableSaved, competitorEvents, newEvents, expiredEvents, mechanicalFailures: newFailures, mro: { jobs: mroJobs, aogSpend, aogInsurance, baseCosts: report.totalMroBaseCosts ?? 0, contractSavings: report.mroContractSavings ?? 0, opened: baseBuild.opened, upgraded: baseBuild.upgraded }, maintenanceChecks: { started: checksStarted, forced: checksForced, completed: completedChecks, spend: maintCheckSpend, repHit: forcedRepHit }, coverage: { started: [...coverPass.coversStarted, ...endCover.coversStarted], ended: [...coverPass.coversEnded, ...endCover.coversEnded], permanent: [...coverPass.coversPermanent, ...endCover.coversPermanent], gaps: gapsAfterTick }, charterOutcomes: { completed: charterSettle.completed, breached: charterSettle.breached, penalties: charterPenalties, reliability: charterSettle.reliability }, fuelIndex: currentFuelIndex, fuelMultiplier, loyaltyMemberDelta: updatedLoyalty.members - currentLoyalty.members, loyaltyMembersTotal: updatedLoyalty.members,
          ...(loyaltyNews.length ? { loyaltyNews } : {}) },
        competitors:       competitorsOut,
        // Market development: next week's D from the service that flew THIS
        // week (the week-start routes and rival networks the tick just ran).
        // Absent in a world without the flag, so classic saves never grow a key.
        ...(state.marketDevWorld === true
          ? { marketDev: advanceMarketDev(state, { month: weekToGameDate(state.week).monthIndex }) }
          : {}),
        ...(state.rivalEntrants ? { rivalEntrants: aiEntrants ?? state.rivalEntrants } : {}),
        // Liquidation sales (models/liquidation.js): a closed rival's aircraft,
        // on sale for a few weeks. The key exists only once something is listed.
        ...((state.liquidationLots?.length || competitorEvents.some(e => e.type === 'bankrupt' && e.fleet?.length))
          ? { liquidationLots: [...liveLots(state.liquidationLots, weekNumber + 1), ...lotsFromEvents(competitorEvents, weekNumber + 1)] }
          : {}),
        encroachments:     updatedEncroachments,
        hubs:              hubsAfterBuild,
        hubConstruction:   newHubConstruction,
        hubThroughput:     newHubThroughput,
        loans:             updatedLoans,
        labor:             updatedLabor,
        ...(state.crewPipeline ? { reservePayNoticed: true } : {}),
        laborRelations:    updatedRelations,
        maintenanceBudget: mainBudget,
        mroBases:          tickedBases,
        lounges:           tickedLounges,
        ...(Object.keys(tickedStations).length > 0 ? { groundStations: tickedStations } : {}),
        // Written only when non-empty (parity with Headwinds' golden master).
        // If the last contract expired this week the key must be CLEARED, not
        // left to `...state` above, or the lapsed deal would keep cooking.
        ...(cateringTick?.contracts && Object.keys(cateringTick.contracts).length > 0
          ? { cateringContracts: cateringTick.contracts }
          : (state.cateringContracts ? { cateringContracts: undefined } : {})),
        // Travel partners: weeklyTick settled them (renewals, instalments,
        // happiness, walk-outs); persist its result. Cleared, not left to
        // `...state`, when the last one lapses or walks.
        ...(report.travelPartnersNext
          ? (Object.keys(report.travelPartnersNext).length > 0
              ? { travelPartners: report.travelPartnersNext }
              : { travelPartners: undefined })
          : {}),
        ...(report.travelPartnerMemoryNext
          ? (Object.keys(report.travelPartnerMemoryNext).length > 0
              ? { travelPartnerMemory: report.travelPartnerMemoryNext }
              : { travelPartnerMemory: undefined })
          : {}),
        activeEvents:      allEvents,
        fuelPrice:         { index: nextFuelIndex, history: fuelPriceHistory,
                             ...(nextCrackIndex != null ? { crack: nextCrackIndex } : {}) },
        ...(tickedRefinery ? { refinery: tickedRefinery } : {}),
        hedgeContracts:      hedgeSettlement.contracts,
        ...(hedgeSettlement.stats ? { hedgeStats: hedgeSettlement.stats } : {}),
        loyalty:             updatedLoyalty,
        codeshareAgreements: tickedCodeshares,
        awareness:           Math.round(newAwareness * 10) / 10,
        ...(groupBrands(state).length > 1 ? { brands: advanceBrandAwareness(groupBrands(state), newAwareness) } : {}),
        campaignStrength:    newCampaigns,
        // % mode: the dollar figure tracks what was actually spent, so screens
        // that read it (and a switch back to fixed) start from a real number.
        ...(report.brandMarketingSpend != null ? { marketingBudget: report.brandMarketingSpend } : {}),
        // Earned passenger satisfaction (EWMA toward delivered experience);
        // computed by weeklyTick, persisted here, plus any one-time shocks from
        // quality events that triggered this week (catering scandal, viral
        // praise, ...). Old saves start null and initialize on their first tick.
        satisfaction:        (() => {
          const base = report.satisfaction ?? state.satisfaction ?? null;
          if (base == null) return null;
          const shock = newEvents.reduce((s, ev) => s + (ev.effects?.satisfactionShock ?? 0), 0)
            + (incident?.satisfactionShock ?? 0);
          return Math.max(0, Math.min(100, Math.round((base + shock) * 10) / 10));
        })(),
        objectives:               updatedObjectives,
        objectivesEnabled,
        showDebrief:              true,
        pendingToasts:            newToasts,
        bankruptcyReason,
        missedLoanPayments:       newMissedLoanPayments,
        consecutiveNegativeWeeks: newConsecutiveNegativeWeeks,
        marketCap:                newMarketCap,
        sharePrice:               newSharePrice,
        // The horizon closed: the run is over whatever the standings say. A
        // separate ending from the conquest victory above — that one is "you
        // ate everybody", this one is "time is up, here is where you finished"
        // — so it gets its own flag and its own overlay rather than
        // overloading gameWon, which means something specific.
        phase:               horizonNow ? 'ended' : newPhase,
        runEnded:            state.runEnded || horizonNow,
        runEndAcknowledged:  horizonNow ? false : (state.runEndAcknowledged ?? false),
        finalStats:          horizonNow ? (() => {
          const mine  = newMarketCap ?? state.marketCap ?? 0;
          // Rank against everyone still flying at the bell. Carriers that went
          // under during the run are not in the field — finishing above a
          // corpse is not a placing.
          const field = (updatedCompetitors ?? [])
            .map(c => ({ name: c.name, marketCap: c.marketCap ?? 0 }))
            .sort((a, b) => b.marketCap - a.marketCap);
          return {
            year:        HORIZON_YEAR,
            marketCap:   mine,
            cash:        newCash + objectiveCashBonus + mandateCashBonus,
            fleetCount:  finalFleet.filter(a => a.status !== 'retired').length,
            routeCount:  finalRoutes.length,
            airports:    Object.values(state.gates ?? {}).filter(n => n > 0).length,
            weeksPlayed: (newYear - 1) * 52 + newWeek,
            rank:        field.filter(c => c.marketCap > mine).length + 1,
            fieldSize:   field.length + 1,
            rivals:      field.slice(0, 5),
          };
        })() : (state.finalStats ?? null),
        // Last rival collapsed or was absorbed → the player owns the skies.
        gameWon:             state.gameWon || rivalsGone,
        victoryAcknowledged: (rivalsGone && !state.gameWon) ? false : state.victoryAcknowledged,
        victoryStats:        (rivalsGone && !state.gameWon) ? {
          marketCap:   newMarketCap ?? state.marketCap ?? null,
          cash:        newCash + objectiveCashBonus,
          fleetCount:  finalFleet.filter(a => a.status !== 'retired').length,
          routeCount:  finalRoutes.length,
          airports:    Object.values(state.gates ?? {}).filter(n => n > 0).length,
          weeksPlayed: (newYear - 1) * 52 + newWeek,
          year:        newYear,
          lastRival:   lastRivalName,
        } : state.victoryStats,
      };
    } catch (err) {
      console.error('[ADVANCE_WEEK] reducer threw:', err);
      return { ...state, advanceWeekError: err?.message ?? String(err) };
    } }

    case 'BUY_HEDGE': {
      // action: { durationId, coverage }
      // durationId: 'short' | 'medium' | 'long'
      // coverage: 0.25 | 0.50 | 0.75 — fraction of fleet fuel to hedge
      const opt = HEDGE_DURATIONS.find(o => o.id === action.durationId);
      if (!opt) return state;

      // Coverage is a FRACTION of the fuel bill, and has to be policed like the
      // duration above it. Stored verbatim, a coverage of -1000 paired with one
      // of +1000.1 makes effectiveFuelMultiplier (which divides by the SIGNED
      // sum of coverages) return a NEGATIVE multiplier, and every route on the
      // airline books a large negative fuel cost for the life of the contract.
      // Buying a hedge costs no cash, so nothing else stood in the way.
      const coverage = Number(action.coverage);
      if (!Number.isFinite(coverage) || coverage <= 0 || coverage > 1) return state;

      const marketIndex  = state.fuelPrice?.index ?? 1.0;
      const locked       = hedgeLockedPrice(marketIndex, opt, calendarYearFrac(state));
      const startAbsWeek = absoluteWeek(state.year, state.week);
      const newContract  = {
        id:            uid(),
        durationId:    opt.id,
        durationLabel: opt.label,
        coverage,
        lockedPrice:   locked,
        marketAtPurchase: marketIndex,
        startAbsWeek,
        expiryAbsWeek: startAbsWeek + opt.weeks,
        weeksTotal:    opt.weeks,
      };
      return {
        ...state,
        hedgeContracts: [...(state.hedgeContracts ?? []), newContract],
      };
    }

    case 'UNWIND_HEDGE': {
      // action: { id }
      // Close a live contract early at mark-to-market minus the haircut. The
      // quote is the engine's own (hedgeUnwindDollars → hedgeUnwindQuote), the
      // same call the Fuel tab previews, so the button and the settlement can
      // never disagree. In the money (a spike) it pays cash; underwater it
      // costs cash, and is refused rather than allowed to overdraw — a hedge
      // is the one product that must never be able to bankrupt you by exit.
      const quote = hedgeUnwindDollars(state, action.id);
      if (!quote) return state;                       // unknown, expired, or nothing flown yet
      const cash = Number(state.cash) || 0;
      if (cash + quote.settlement < 0) return state;  // can't afford to exit
      const contract  = (state.hedgeContracts ?? []).find(h => h?.id === action.id);
      const remaining = (state.hedgeContracts ?? []).filter(h => h?.id !== action.id);
      const outcome   = hedgeOutcome(contract, {
        settlement:    quote.settlement,
        closedAbsWeek: absoluteWeek(state.year, state.week),
        reason:        'unwound',
      });
      return {
        ...state,
        cash:           cash + quote.settlement,
        hedgeContracts: remaining,
        hedgeStats:     foldHedgeOutcome(state.hedgeStats ?? null, outcome),
        pendingToasts: [
          ...(state.pendingToasts ?? []),
          {
            type:  quote.settlement >= 0 ? 'success' : 'warning',
            icon:  '⛽',
            title: `${contract.durationLabel} hedge unwound`,
            message: quote.settlement >= 0
              ? `Received $${(quote.settlement / 1e6).toFixed(1)}M for the ${quote.remaining} weeks remaining.`
              : `Paid $${(Math.abs(quote.settlement) / 1e6).toFixed(1)}M to exit ${quote.remaining} weeks early.`,
          },
        ],
      };
    }

    case 'TAKE_LOAN': {
      // action: { productId, principal }
      //
      // The rate is NOT the client's to choose. It used to be — `interestRate`
      // came in on the action and went straight onto the loan, so an airline the
      // model grades F, which should be paying 18%, could ask for the 3% floor
      // and get it. The client now names a PRODUCT and the engine prices it
      // (see data/credit.js). `action.interestRate` and `action.termWeeks` are
      // read only to identify which product a legacy payload meant.
      const product = getLoanProduct(action.productId)
        ?? (action.termWeeks != null ? loanProductForTerm(action.termWeeks) : null);
      if (!product) return { ...state, error: 'That loan product is not on offer.' };

      const principal = Math.floor(Number(action.principal) || 0);
      if (!(principal >= LOAN_MIN_PRINCIPAL)) {
        return { ...state, error: `The smallest loan available is $${LOAN_MIN_PRINCIPAL.toLocaleString()}.` };
      }

      // Collateral is taken at signing, so it must be checked before capacity —
      // an airline with nothing to pledge gets a reason, not a bare zero.
      let collateralIds;
      if (product.secured) {
        collateralIds = unencumberedOwnedFleet(state).map(a => a.id);
        if (collateralIds.length === 0) {
          return { ...state, error: 'Aircraft finance is secured on aircraft you own outright. You have none left to pledge.' };
        }
      }

      const capacity = borrowingCapacity(state, product.id);
      if (principal > capacity) {
        return {
          ...state,
          error: capacity > 0
            ? `Your capacity on ${product.name} is $${capacity.toLocaleString()}.`
            : `You have no borrowing capacity left on ${product.name}.`,
        };
      }

      const interestRate  = loanRate(state, product.id);
      const termWeeks     = product.termWeeks;
      const weeklyPayment = amortizedWeeklyPayment(principal, interestRate, termWeeks);
      const newLoan = {
        id:                uid(),
        productId:         product.id,
        principal,
        interestRate,
        termWeeks,
        weeklyPayment,
        weeksRemaining:    termWeeks,
        totalInterestPaid: 0,
        takenWeek:         state.week,
        takenYear:         state.year,
        // Present only on a secured facility. Its absence is what makes a loan
        // unsecured everywhere else in the model, so do not write an empty array.
        ...(collateralIds ? { collateralIds } : {}),
      };
      return {
        ...state,
        error: null,
        cash:  state.cash + principal,
        loans: [...(state.loans ?? []), newLoan],
      };
    }

    case 'REPAY_LOAN': {
      // action: { loanId } — early repayment, 2% penalty on remaining principal
      const loan = (state.loans ?? []).find(l => l.id === action.loanId);
      if (!loan) return state;
      // Outstanding principal, from the same helper the tick and the UI use.
      const remainingBalance = outstandingBalance(loan);
      const penalty = Math.round(remainingBalance * 0.02);
      const totalRepay = remainingBalance + penalty;
      if (state.cash < totalRepay) return state;
      return {
        ...state,
        cash:  state.cash - totalRepay,
        // Dropping the loan releases any aircraft it was secured on: every
        // collateral question in the model is asked of the live loan list.
        loans: (state.loans ?? []).filter(l => l.id !== action.loanId),
      };
    }

    case 'DISMISS_DEBRIEF': {
      return { ...state, showDebrief: false };
    }

    case 'CLEAR_TOASTS': {
      return { ...state, pendingToasts: [] };
    }

    case 'PUSH_TOAST': {
      // A toast raised from outside the weekly tick — used by the autosave to
      // tell the player their progress has stopped being written to disk.
      if (!action.toast) return state;
      return { ...state, pendingToasts: [...(state.pendingToasts ?? []), action.toast] };
    }

    case 'CLEAR_ERROR': {
      return { ...state, advanceWeekError: null };
    }

    case 'RESET': {
      return freshState();
    }

    case 'LOAD_STATE': {
      // The incoming save's demand world, not the outgoing game's, must be live
      // while reconcileState re-derives anything from demand or tiers.
      applyDemandWorld(action.payload?.demandWorld ?? null);
      setDemandModel(action.payload?.demandModel);
      setPlayerTurnTimes(action.payload?.turnTimes ?? null);
      setSeasonalFares(action.payload ?? null);
      return reconcileState(action.payload);
    }

    default:
      return state;
  }
}

// Exported for headless simulation/testing harnesses (no React required to use it).
export { rootReducer as gameReducer, freshState, reconcileState };

// ─────────────────────────────────────────────
// CONTEXT + PROVIDER
// ─────────────────────────────────────────────

// Exported for the headless component tests in tools/, which need to mount a
// screen under a hand-built value (a multiplayer `remoteApi`, say) that the
// solo GameProvider never supplies. App code goes through useGame().
export const GameContext = createContext(null);
const SAVE_KEY = 'bbae_save_v2'; // bump version to avoid old-format conflicts

/**
 * Reconcile a loaded save to fix any ID-collision corruption.
 *
 * Specifically guards against the HMR bug where the module-level counter
 * reset to 1, causing a newly-bought aircraft to share an ID with an
 * existing aircraft already assigned to a route.
 *
 * Rules applied:
 *  1. De-duplicate fleet by ID — keep the LAST entry (most recent purchase).
 *  2. Remove routes whose aircraftId no longer matches any fleet aircraft.
 *  3. Re-derive aircraft.status from the cleaned route list.
 *  4. Migrate missing competitors field.
 */
function reconcileState(parsed) {
  if (!parsed) return freshState();
  parsed = stripTick(parsed);   // a week that was in flight when this was written is not resumed

  // 1. De-duplicate fleet: if two aircraft share an ID, keep the last one.
  const seenIds = new Map();
  for (const a of (parsed.fleet ?? [])) seenIds.set(a.id, a);
  const fleet = [...seenIds.values()];

  // 2. Remove routes (passenger + cargo) pointing at aircraft that no longer exist.
  const fleetIds    = new Set(fleet.map(a => a.id));
  //    A covered route whose covering tail vanished goes home to its original
  //    first (reserve covers are temporary — the route belongs to the original).
  const unCover     = r => (r.coverForAircraftId && !fleetIds.has(r.aircraftId) && fleetIds.has(r.coverForAircraftId))
    ? { ...r, aircraftId: r.coverForAircraftId, coverForAircraftId: null } : r;
  const routes      = (parsed.routes ?? []).map(unCover).filter(r => fleetIds.has(r.aircraftId));
  const cargoRoutes = (parsed.cargoRoutes ?? []).map(unCover).filter(r => fleetIds.has(r.aircraftId));

  // 3. Re-derive status from the cleaned routes (passenger AND cargo — a freighter
  //    flying only cargo routes must still come back 'assigned', not 'idle').
  //    Preserve 'grounded' so aircraft mid-repair survive a save/reload cycle.
  const assignedIds = new Set([...routes, ...cargoRoutes].map(r => r.aircraftId));
  const cleanFleet  = fleet.map(a => {
    const seeded = seedMaintenance(a, getAircraftType(a.typeId));
    return {
      ...seeded,
      reserveBase: a.reserveBase ?? null,
      status: (a.status === 'grounded' || a.status === 'maintenance')
        ? a.status
        : (assignedIds.has(a.id) ? 'assigned' : 'idle'),
    };
  });

  // 4. Migrate missing competitors.
  const competitors = (parsed.competitors?.length > 0)
    ? parsed.competitors
    : sampleAndInitializeCompetitors(25);

  // 5. Carry through pendingOrders (default to empty array for old saves).
  const pendingOrders = parsed.pendingOrders ?? [];

  // 6. Reprice existing routes that are still using the old (too-high) fare multipliers.
  //    Old multipliers: business=3.5×, PE=1.7×, first=8.0×
  //    New multipliers: business=2.5×, PE=1.4×, first=5.0×
  //    Detection: check if businessClass price = economyPrice × 3.5 (within ±1).
  const migratedRoutes = routes.map(rIn => {
    // Old saves predate per-route catering — default them to Full Service, which
    // matches the engine's prior "everyone fed" behaviour exactly.
    const r = rIn.cateringLevel ? rIn : { ...rIn, cateringLevel: 'full' };
    const eco = r.classPrices?.economy ?? r.ticketPrice;
    if (!eco || !r.classPrices) return r;
    const bizRatio = (r.classPrices.businessClass ?? 0) / eco;
    const peRatio  = (r.classPrices.premiumEconomy ?? 0) / eco;
    // Reprice if using the old 3.5× / 1.7× defaults (allow ±5% rounding tolerance)
    const usingOldMultipliers =
      Math.abs(bizRatio - 3.5) < 0.18 &&
      Math.abs(peRatio  - 1.7) < 0.09;
    if (!usingOldMultipliers) return r;
    return {
      ...r,
      classPrices: {
        economy:        eco,
        premiumEconomy: Math.round(eco * CLASS_FARE_MULTIPLIERS.premiumEconomy),
        businessClass:  Math.round(eco * CLASS_FARE_MULTIPLIERS.businessClass),
        firstClass:     Math.round(eco * CLASS_FARE_MULTIPLIERS.firstClass),
      },
    };
  });

  // 7. Migrate to per-O&D-pair pricing (state.routePricing is the single source of
  //    truth). New saves already carry routePricing; old saves carried price on each
  //    route object — fold the (now repriced) per-route fares into the pair map, then
  //    strip price fields off the stored route objects.
  const routePricing  = { ...(parsed.routePricing  ?? {}) };
  const routeCatering = { ...(parsed.routeCatering ?? {}) };
  // Service plans (data/cateringPlans.js), cleaned on the way in. A pair may
  // point at one with `plan:<id>`; a ref to a plan that is gone reads as Full.
  const loadedCateringPlans = {};
  for (const raw of Object.values(parsed.cateringPlans ?? {})) {
    const p = sanitizeCateringPlan(raw);
    if (p) loadedCateringPlans[p.id] = p;
  }
  for (const r of migratedRoutes) {
    const key = routePairKey(r.origin, r.destination);
    if (!routePricing[key]) {
      const eco = r.classPrices?.economy ?? r.ticketPrice;
      if (eco) routePricing[key] = r.classPrices ?? defaultClassPrices(eco);
    }
    if (!routeCatering[key] && r.cateringLevel) {
      routeCatering[key] = normalizeCateringRef(r.cateringLevel, loadedCateringPlans);
    }
  }
  const normalizedRoutes = migratedRoutes.map((rIn) => {
    // Strip legacy price/catering fields (single-leg routes keep these in
    // routePricing/routeCatering by pair) and guarantee a well-formed stops[].
    // Tag routes price per-segment on the route itself, so they retain their own
    // segmentPrices (in ...rest) AND their per-route cateringLevel.
    const { ticketPrice, classPrices, cateringLevel, ...rest } = rIn;
    const base = rest.segmentPrices ? { ...rest, cateringLevel } : rest;
    return normalizeRouteStops(base);
  });

  // Heal an illegal era start year (Discord 2026-09-11, Lancelotbronner). The
  // era picker used to accept 1930, two decades before the era curves begin —
  // those worlds have an empty aircraft market and no fuel history, and cannot
  // be played. Lift them to the first modelled year rather than stranding the
  // save: the player keeps their cash, network and game-year, and the world
  // starts behaving.
  const healedStartYear = (parsed.startYear != null && !isLegalEraStartYear(parsed.startYear))
    ? Math.max(ERA_MIN_START_YEAR, Math.min(ERA_MAX_START_YEAR, parsed.startYear))
    : parsed.startYear;

  // Grandfather worlds that predate the horizon. A save already past the end of
  // 2050 — started beyond it, or simply played that far — would otherwise have
  // a verdict dropped on it at the next year-end, ending a game somebody is in
  // the middle of. Those worlds stay endless; the horizon applies to runs begun
  // after it existed. Once set the flag persists, so this is decided once.
  const horizonExempt = parsed.horizonExempt ?? pastHorizon(healedStartYear, parsed.year ?? 1);

  // A randomized-demand world survives a load only well-formed; anything else is
  // a realistic world (the field is absent in every save that predates it).
  if (parsed.demandWorld != null && !isDemandWorld(parsed.demandWorld)) {
    parsed = { ...parsed };
    delete parsed.demandWorld;
  }
  applyDemandWorld(parsed.demandWorld ?? null);
  // Demand model: only a known version survives a load; anything else (and every
  // save from before v2 existed) is classic. Never upgraded on load.
  if (parsed.demandModel != null && !isDemandModel(parsed.demandModel)) {
    parsed = { ...parsed };
    delete parsed.demandModel;
  }
  setDemandModel(parsed.demandModel);
  // Turn times (models/turnTimes.js): well-formed or dropped.
  if (parsed.turnTimes != null) {
    const tt = cleanTurnTimes(parsed.turnTimes);
    parsed = { ...parsed };
    if (tt) parsed.turnTimes = tt; else delete parsed.turnTimes;
  }
  setPlayerTurnTimes(parsed.turnTimes ?? null);
  // Seasonal fares (models/seasonalFares.js): well-formed or dropped.
  if (parsed.seasonalFares != null) {
    const sf = cleanSeasonalFares(parsed.seasonalFares);
    parsed = { ...parsed };
    if (sf) parsed.seasonalFares = sf; else delete parsed.seasonalFares;
  }
  setSeasonalFares(parsed);
  // Market development survives a load only on a flagged world, and only
  // well-formed (bad entries dropped). An unflagged save never grows the key.
  if (parsed.marketDevWorld === true) {
    parsed = { ...parsed, marketDev: cleanMarketDev(parsed.marketDev) };
  } else if (parsed.marketDev != null) {
    parsed = { ...parsed };
    delete parsed.marketDev;
  }
  setMarketDev(parsed);
  const reconciled = {
    ...parsed,
    // Airlines in the group (models/brands.js). A save from before
    // subsidiaries gets its one starting airline; nothing else changes.
    brands:           reconcileBrands(parsed.brands),
    // Slots never fall: keep the most a save has reached, and at least enough
    // for the airlines it already has.
    unlockedSlots:    Math.max(unlockedSlots(parsed), reconcileBrands(parsed.brands).length),
    horizonExempt,
    runEnded:           parsed.runEnded ?? false,
    runEndAcknowledged: parsed.runEndAcknowledged ?? false,
    finalStats:         parsed.finalStats ?? null,
    startYear:        healedStartYear,
    fleet:            cleanFleet,
    routes:           normalizedRoutes,
    routePricing,
    routeCatering,
    cargoRoutes,
    competitors,
    pendingOrders,
    // Guarantee fields added in later versions exist even on old saves
    financialHistory: parsed.financialHistory ?? [],
    // Long-term KPI series (Finance ▸ Statistics). New saves carry it; for older
    // saves, seed a PARTIAL series from financialHistory so the recent financial
    // charts aren't empty on first load. Pre-update weeks can't have the passenger
    // split / network-size / efficiency fields reconstructed — they're flagged
    // `partial` and simply fill in going forward as new weeks tick.
    statsHistory:     parsed.statsHistory ?? (parsed.financialHistory ?? []).map(h => ({
      label:          h.label,
      week:           h.week,
      year:           h.year,
      absWeek:        ((h.year ?? 1) - 1) * 52 + (h.week ?? 0),
      paxOrganic:     h.passengers    ?? 0,
      revenue:        (h.revenue ?? 0) + (h.cargoRevenue ?? 0),
      partnerRevenue: h.partnerRevenue ?? 0,
      cargoRevenue:   h.cargoRevenue   ?? 0,
      cost:           h.totalCost      ?? 0,
      profit:         h.profit         ?? 0,
      cash:           h.cash           ?? 0,
      partial:        true,
    })),
    lastReport:       parsed.lastReport       ?? null,
    satisfaction:     parsed.satisfaction     ?? null,
    hubs:             parsed.hubs             ?? {},
    gates:            parsed.gates            ?? {},
    loans:            parsed.loans            ?? [],
    hedgeContracts:   parsed.hedgeContracts   ?? [],
    // Scoreboard is created the first time a contract closes; readers use
    // `state.hedgeStats ?? emptyHedgeStats()`. Only carried when present.
    ...(parsed.hedgeStats ? { hedgeStats: parsed.hedgeStats } : {}),
    // Fuel-efficiency programme toggles, likewise only when the save has any.
    ...(parsed.fuelProgrammes ? { fuelProgrammes: parsed.fuelProgrammes } : {}),
    // Fuel-ops rule version (station pricing at 2). Absent = 1: a save that
    // predates it keeps world-flat fuel until it is explicitly opted in.
    ...(Number.isInteger(parsed.fuelOpsV) ? { fuelOpsV: parsed.fuelOpsV } : {}),
    ...(parsed.fuelFarms && Object.keys(parsed.fuelFarms).length ? { fuelFarms: parsed.fuelFarms } : {}),
    ...(parsed.refinery ? { refinery: parsed.refinery } : {}),
    loyalty:          parsed.loyalty
      ? {
          effInvestment: parsed.loyalty.weeklyInvestment ?? 0,
          // Migration for pre-maturity saves: an established member base gets
          // credit for half-built trust rather than resetting to zero.
          maturity: parsed.loyalty.maturity ?? ((parsed.loyalty.members ?? 0) > 0 ? 0.5 : 0),
          pointsLiability: parsed.loyalty.pointsLiability ?? 0,
          ...parsed.loyalty,
        }
      : { weeklyInvestment: 0, effInvestment: 0, members: 0, maturity: 0, pointsLiability: 0 },
    fuelPrice:        parsed.fuelPrice        ?? { index: 1.0, history: [] },
    allianceMembership:       parsed.allianceMembership       ?? null,
    codeshareAgreements:      parsed.codeshareAgreements      ?? [],
    marketingBudget:          parsed.marketingBudget          ?? 0,
    targetedMarketing:        parsed.targetedMarketing        ?? {},
    campaignStrength:         parsed.campaignStrength         ?? {},
    defaultCateringLevel:     normalizeCateringRef(parsed.defaultCateringLevel, loadedCateringPlans),
    ancillaries:              normalizeAncillaries(parsed.ancillaries),
    // Lounges — added with the ancillary facilities rework. Old saves have no
    // lounges and no policy, which is exactly the neutral state: appeal 1, no
    // day passes, full third-party premium ground contract.
    lounges:                  parsed.lounges                  ?? {},
    // Ground handling stations — old saves have none, which is the neutral
    // state: every passenger pays the contract rate, no on-time bonus. Carried
    // only when the save actually has one (see freshState).
    ...(parsed.groundStations && Object.keys(parsed.groundStations).length > 0
      ? { groundStations: parsed.groundStations } : {}),
    // Service plans — carried only when the save has one.
    ...(Object.keys(loadedCateringPlans).length > 0 ? { cateringPlans: loadedCateringPlans } : {}),
    // Catering contracts — carried only when the save has one.
    ...(parsed.cateringContracts && Object.keys(parsed.cateringContracts).length > 0
      ? { cateringContracts: parsed.cateringContracts } : {}),
    // Travel partnerships — the new-game flag and the contracts, carried only
    // when present (golden parity).
    ...(parsed.partnershipsWorld === true ? { partnershipsWorld: true } : {}),
    // City loyalty — the new-game flag, carried only when present.
    ...(parsed.loyaltyPoolsWorld === true ? { loyaltyPoolsWorld: true } : {}),
    // The jet age — the new-game flag, carried only when present.
    ...(parsed.jetAgeWorld === true ? { jetAgeWorld: true } : {}),
    // Belly cargo — the new-game flag and the player's own rates, carried only when present.
    ...(parsed.bellyCargoWorld === true ? { bellyCargoWorld: true } : {}),
    // Hub banks — the new-game flag and the player's per-hub settings, carried only when present.
    ...(parsed.hubBanksWorld === true ? { hubBanksWorld: true } : {}),
    // Peak hours — the new-game flag, carried only when present.
    ...(parsed.peakHours === true ? { peakHours: true } : {}),
    // Connection seats — the new-game flag, carried only when present.
    ...(parsed.connectionSeatsWorld === true ? { connectionSeatsWorld: true } : {}),
    // Borrowing limits from earnings and equity — the new-game flag, carried only when present.
    ...(parsed.creditCeilingsWorld === true ? { creditCeilingsWorld: true } : {}),
    ...(parsed.hubBanksWorld === true && parsed.hubBanks && Object.keys(parsed.hubBanks).length > 0 ? { hubBanks: parsed.hubBanks } : {}),
    ...(parsed.bellyRates && Object.keys(parsed.bellyRates).length > 0 ? { bellyRates: parsed.bellyRates } : {}),
    ...(parsed.travelPartners && Object.keys(parsed.travelPartners).length > 0
      ? { travelPartners: parsed.travelPartners } : {}),
    ...(parsed.travelPartnerMemory && Object.keys(parsed.travelPartnerMemory).length > 0
      ? { travelPartnerMemory: parsed.travelPartnerMemory } : {}),
    loungePolicy:             parsed.loungePolicy ? normalizeLoungePolicy(parsed.loungePolicy) : null,
    awareness:                parsed.awareness                ?? 5,
    // Labor relations (unrest / strikes / negotiations) — added later; old saves
    // start calm and get their first negotiations scheduled on the next tick.
    laborRelations:           parsed.laborRelations
      ? { ...DEFAULT_LABOR_RELATIONS, ...parsed.laborRelations,
          unrest: { ...DEFAULT_LABOR_RELATIONS.unrest, ...(parsed.laborRelations.unrest ?? {}) } }
      : DEFAULT_LABOR_RELATIONS,
    missedLoanPayments:       parsed.missedLoanPayments       ?? 0,
    consecutiveNegativeWeeks: parsed.consecutiveNegativeWeeks ?? 0,
    bankruptcyReason:         parsed.bankruptcyReason         ?? null,
    cabinTemplates:           parsed.cabinTemplates           ?? [],
    // Paid-in capital: saves made before the field existed all started on the
    // $15M-era figure (era-scaled for era saves), so the balance sheet's
    // retained earnings and the cash-flow reconciliation stay honest.
    paidInCapital:            parsed.paidInCapital
      ?? eraSeedCapital(LEGACY_STARTING_CASH, parsed.startYear ?? null),
    // Market cap — compute on load if missing (old saves)
    marketCap:   parsed.marketCap   ?? (() => {
      const ph = (parsed.financialHistory ?? []).slice(-12).map(h => h.profit);
      return computeMarketCap(ph, parsed.cash ?? 0, parsed.awareness ?? 5).marketCap;
    })(),
    sharePrice:  parsed.sharePrice  ?? (() => {
      const ph = (parsed.financialHistory ?? []).slice(-12).map(h => h.profit);
      return computeMarketCap(ph, parsed.cash ?? 0, parsed.awareness ?? 5).sharePrice;
    })(),
  };

  // Charter contracts (see docs/charter-design.md) are on for EVERY save, with no
  // world flag: an airline that accepts nothing is simulated exactly as before,
  // which is what the golden master proves. Old saves just need the fields.
  if (!Array.isArray(reconciled.charters))         reconciled.charters = [];
  if (!Array.isArray(reconciled.charterDismissed)) reconciled.charterDismissed = [];
  if (typeof reconciled.charterReliability !== 'number') {
    reconciled.charterReliability = CHARTER_RELIABILITY_START;
  }

  // Rival one-stop itineraries are the model for every Tailwinds game, old
  // saves included — there is no world flag to hide behind here, and the
  // devlog told the player. An explicit `false` in a save is respected.
  if (reconciled.rivalItineraries == null) reconciled.rivalItineraries = true;

  // Crew pipeline (A7) MIGRATION. A save made before the pipeline existed has no
  // headcount for anybody. If that save is running the pipeline, seed every group
  // to exactly what its CURRENT fleet needs, so a long-established airline comes
  // onto the new system fully staffed rather than waking up with nobody. Growth
  // from here on needs hiring; nothing already flying is disturbed.
  // Idempotent — ensureCrewSeeded leaves already-tracked groups untouched.
  if (reconciled.crewPipeline) {
    const seededLabor = ensureCrewSeeded(
      reconciled.labor ?? DEFAULT_LABOR_STATE,
      reconciled.fleet ?? [],
      (a) => getAircraftType(a.typeId),
    );
    if (seededLabor !== reconciled.labor) reconciled.labor = seededLabor;
  }

  // One-off: trim schedules already flying past the PHYSICAL block-hour cap.
  // Version-stamped inside applyScheduleTrimMigration, so it runs at most once
  // per save and never touches a schedule the player rebuilds afterwards.
  // Anything it changes goes into the news log, because this edits routes the
  // player paid launch costs for and a toast would not survive the week.
  const trimmed = applyScheduleTrimMigration(reconciled);
  let loaded = trimmed;
  if (trimmed !== reconciled) {
    const trimNotices = (trimmed.scheduleTrimNotices ?? [])
      .slice((reconciled.scheduleTrimNotices ?? []).length);
    if (trimNotices.length > 0) {
      const trimWeek = { absWeek: ((trimmed.year ?? 1) - 1) * 52 + (trimmed.week ?? 1),
                         year: trimmed.year ?? 1, week: trimmed.week ?? 1 };
      loaded = {
        ...trimmed,
        newsLog: appendNews(trimmed.newsLog, scheduleTrimNews(trimNotices, trimWeek)),
      };
    }
  }

  // Routes the aircraft can no longer reach — above all, saves flying one of the
  // ten types whose range the 2026-09-20 audit corrected. Flag them and write
  // the news row on LOAD, so the player reads why before they advance a week
  // rather than after the route has already sat idle. Idempotent: a route that
  // is already flagged is not reported twice. News only here; the schedule-trim
  // precedent found a toast on load does not survive the first screen.
  // Saves from before the payload-range model: routes flying then keep the old
  // range rule on their aircraft (before the stranding pass measures them).
  return applyRangeStranding(grandfatherRouteRanges(loaded), { toast: false });
}

// The autosave used to be written here, by a `persistAutosave(state, storage)`
// that owned its own localStorage call and its own quota detection. That moved
// wholesale into store/saveStore.js when saves went to IndexedDB — including
// the honest-failure behaviour it existed for, and its `{ok, reason, message}`
// result, which the toast below still renders. Nothing calls it any more, so
// keeping a copy of it here would only be a second implementation for someone
// to fix the next bug in by mistake. tools/save-quota-test.mjs still covers
// every way a browser reports a full store, now against the store's own path.

/**
 * How long after the last change the autosave waits before writing.
 *
 * The autosave used to fire on EVERY dispatch — every click wrote the whole
 * state, which on a mature save is a megabyte of JSON.stringify per interaction.
 * Asynchronous writes make an unthrottled version actively worse: overlapping
 * transactions and last-write-wins races between them.
 *
 * The cost of the debounce is that a hard browser kill inside the window loses
 * up to a second of play. Every ordinary way of leaving a page — closing the
 * tab, navigating away, switching apps on mobile — is covered by the flush on
 * pagehide/visibilitychange below.
 */
const AUTOSAVE_DEBOUNCE_MS = 1000;

/**
 * …and then waits for the browser to be idle before writing. The IndexedDB put
 * copies the whole save on the main thread — 68 ms at phone speed on a
 * 488-route, 1,241-tail airline (browser profile, 10 Dec 2026) — so a write
 * that fires while the player is still clicking delays their next tap by that
 * much. Idle time takes it between interactions; the timeout bounds how long a
 * busy page can hold it off. Leaving the page still flushes at once (below).
 */
const AUTOSAVE_IDLE_TIMEOUT_MS = 3000;
function whenIdle(fn) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => fn(), { timeout: AUTOSAVE_IDLE_TIMEOUT_MS });
  } else {
    setTimeout(fn, 0);
  }
}

// The screen-facing state: every route carries its pair's fares and catering.
// Built ONCE per raw state object and handed back on every later ask.
//
// The hydrated ROUTES array is remembered per (routes, routePricing,
// routeCatering): most actions — a gate, a loan, an order, a week's cash —
// leave all three alone, and keeping state.routes the same array is what lets
// the screens' route-keyed memos (the Routes table's per-pair stats, the Route
// Finder's candidate list and forecasts) hold still instead of recomputing on
// every unrelated click. (Ported from Headwinds, where a poll-driven rebuild of
// this object was the main cause of the 2026-10-16 "laggy routes tab / route
// finder" reports.)
const HYDRATED = new WeakMap();
const HYDRATED_ROUTES = new WeakMap();
const NO_TABLE = {};
function hydratedRoutes(routes, pricing, catering, plans) {
  const p = pricing ?? NO_TABLE, c = catering ?? NO_TABLE, pl = plans ?? NO_TABLE;
  let byPricing = HYDRATED_ROUTES.get(routes);
  if (!byPricing) { byPricing = new WeakMap(); HYDRATED_ROUTES.set(routes, byPricing); }
  let byCatering = byPricing.get(p);
  if (!byCatering) { byCatering = new WeakMap(); byPricing.set(p, byCatering); }
  let byPlans = byCatering.get(c);
  if (!byPlans) { byPlans = new WeakMap(); byCatering.set(c, byPlans); }
  let out = byPlans.get(pl);
  if (!out) {
    out = routes.map((r) => hydrateOne(r, pricing, catering, plans ?? null));
    byPlans.set(pl, out);
    RAW_OF_HYDRATED.set(out, routes);
  }
  return out;
}

// One route's hydrated copy, kept while its inputs are the same objects.
// hydrateRoute reads exactly the raw route, its own pair's pricing and
// catering entries, and the plans table, so a fare edit — a new routePricing
// with one pair's entry replaced — keeps every other route's copy. Screens
// that remember work per route object (Finance's route rows) then redo only
// the pair that changed, not all 488 (browser profile, 10 Dec 2026).
const HYDRATED_ONE = new WeakMap();   // raw route -> { p, c, pl, out }
function hydrateOne(r, pricing, catering, plans) {
  if (!r || typeof r !== 'object') return hydrateRoute(r, pricing, catering, plans);
  const key = routePairKey(r.origin, r.destination);
  const p = pricing?.[key], c = catering?.[key];
  const hit = HYDRATED_ONE.get(r);
  if (hit && hit.p === p && hit.c === c && hit.pl === plans) return hit.out;
  const out = hydrateRoute(r, pricing, catering, plans);
  HYDRATED_ONE.set(r, { p, c, pl: plans, out });
  return out;
}

export function hydrateState(state) {
  if (!state || typeof state !== 'object') return state;
  let h = HYDRATED.get(state);
  if (!h) {
    let routes = state.routes ? hydratedRoutes(state.routes, state.routePricing, state.routeCatering, state.cateringPlans) : [];
    // A subsidiary's own fares on a pair (models/brands.js) replace the pair's.
    if (state.brandPricing && Object.keys(state.brandPricing).length > 0) {
      const tails = new Map((state.fleet ?? []).map(a => [a.id, a]));
      routes = routes.map(r => {
        const own = brandOwnPrices(state, routePairKey(r.origin, r.destination), routeBrandIdIn(tails, r));
        return own ? { ...r, classPrices: own, ticketPrice: own.economy } : r;
      });
    }
    h = { ...state, routes };
    HYDRATED.set(state, h);
  }
  return h;
}

export function GameProvider({ children }) {
  // Boot starts on a fresh state and is replaced by the save once it has been
  // read. IndexedDB cannot answer synchronously, so the old useReducer lazy
  // initialiser (which read localStorage inline) cannot survive the move.
  //
  // This costs less here than it would in most apps: index.html hides #root
  // entirely until the player clicks "Play Free Now", so for the overwhelming
  // majority of visits the hydrate happens behind the front door and there is
  // no visible loading state at all.
  // First-paint seed, not the source of truth.
  //
  // Saves live in IndexedDB now, which cannot be read synchronously — but where
  // a legacy localStorage autosave is still present (any browser that has not
  // yet been migrated, and every browser where IndexedDB is blocked) reading it
  // here costs nothing and means the very first render already has the player's
  // airline in it. The async hydrate below runs regardless and overrides this
  // with whatever the store says, so IndexedDB always wins; migration then
  // removes the localStorage copy and this initialiser quietly stops finding
  // anything. It is also what lets the headless component tests in tools/ seed
  // a save and render a component synchronously, as they always have.
  const [state, dispatch] = useReducer(rootReducer, null, () => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(SAVE_KEY) : null;
      if (saved) return reconcileState(JSON.parse(saved));
    } catch (_) { /* a save we cannot read is a new game, exactly as before */ }
    return freshState();
  });
  // False until the save has been read. App holds the paint back on this, so a
  // returning player never sees the setup screen flash before their airline
  // appears. Server-side and in the headless component tests no effect ever
  // runs, so this stays false there and only App's early return notices —
  // which is exactly why the gate lives there and not in this provider.
  const [hydrated, setHydrated] = useState(false);
  const storeRef = useRef(null);

  // Module-level era state (fare ladder, cost scale, price year) is set by the
  // reducer on every ACTION — but useReducer's lazy initialiser never runs the
  // reducer, so a reloaded era save rendered the Marketplace on classic prices
  // until the first click. Idempotent; the reducer re-sets the same values.
  setEraModuleState(state?.startYear ?? null, calendarYear(state));
  applyDemandWorld(state?.demandWorld ?? null);
  setDemandModel(state?.demandModel);
  setPlayerTurnTimes(state?.turnTimes ?? null);   // this game's turn times (models/turnTimes.js)
  setSeasonalFares(state);   // this airline's seasonal fares (models/seasonalFares.js)
  syncCycleKnobs(state);
  setMarketDev(state);
  setJetAgeEnabled(jetAgeOn(state));

  // ── Hydrate ────────────────────────────────────────────────────────────────
  // StrictMode double-invokes effects in development. A latch rather than a
  // cleanup flag: cancelling on unmount and then returning early on the second
  // mount would leave the game hydrating for ever.
  const hydrateStarted = useRef(false);
  useEffect(() => {
    if (hydrateStarted.current || typeof window === 'undefined') return;
    hydrateStarted.current = true;
    (async () => {
      try {
        storeRef.current = await openSaveStore();
        const record = await storeRef.current.read(AUTOSAVE_KEY);
        // LOAD_STATE runs reconcileState, which is what the old boot path did.
        if (record?.state) dispatch({ type: 'LOAD_STATE', payload: record.state });
      } catch (_) {
        // A save we cannot read is a new game, exactly as it was before —
        // never a blank screen.
      } finally {
        setHydrated(true);
      }
    })();
  }, []);

  // ── Autosave ───────────────────────────────────────────────────────────────
  const pendingState  = useRef(null);   // newest state not yet written
  const writtenState  = useRef(null);   // newest state already written
  const debounceTimer = useRef(null);
  const writeInFlight = useRef(false);
  // Latched so the warning fires on the transition, not on every state change —
  // a broken autosave would otherwise queue a toast on every click.
  const autosaveBroken = useRef(false);

  const report = useCallback((result) => {
    if (!result.ok && !autosaveBroken.current) {
      autosaveBroken.current = true;
      dispatch({ type: 'PUSH_TOAST', toast: {
        type: 'danger', title: '\u26a0 Your game is not being saved',
        message: result.message, duration: 20000,
      } });
    } else if (result.ok && autosaveBroken.current) {
      autosaveBroken.current = false;
      dispatch({ type: 'PUSH_TOAST', toast: {
        type: 'success', title: '\u2713 Saving again',
        message: 'Your progress is being saved automatically once more.', duration: 8000,
      } });
    }
  }, []);

  // One write at a time, with the newest state coalesced behind it: if the game
  // moved on while a write was in flight, the next pass picks up where it is
  // now rather than queueing every intermediate state.
  const writePending = useCallback(async () => {
    const store = storeRef.current;
    if (!store || writeInFlight.current) return;
    const snapshot = pendingState.current;
    if (!snapshot || snapshot === writtenState.current) return;

    writeInFlight.current = true;
    let result;
    try {
      result = await store.write(AUTOSAVE_KEY, makeRecord(AUTOSAVE_KEY, snapshot));
    } catch (_) {
      result = { ok: false, reason: 'error', message: 'Your progress could not be saved. Anything you do from here will be lost if you refresh.' };
    } finally {
      writeInFlight.current = false;
    }
    // Marked as attempted whether or not it worked. A failing store (a full
    // one, or the memory rung in private browsing) would otherwise leave this
    // pointer behind for ever and re-arm the timer every second on a game
    // nobody is touching. The next dispatch re-arms it, which is the retry.
    writtenState.current = snapshot;
    report(result);

    // The game moved on mid-write — go again with what it looks like now.
    if (pendingState.current !== writtenState.current && !debounceTimer.current) {
      debounceTimer.current = setTimeout(() => {
        debounceTimer.current = null;
        whenIdle(() => void writePending());
      }, AUTOSAVE_DEBOUNCE_MS);
    }
  }, [report]);

  useEffect(() => {
    if (!hydrated) return;            // never persist the placeholder over a real save
    if (state?.tickPending != null) return;   // mid-tick: the week before is already saved
    pendingState.current = state;
    if (debounceTimer.current) return;
    debounceTimer.current = setTimeout(() => {
      debounceTimer.current = null;
      whenIdle(() => void writePending());
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [state, hydrated, writePending]);

  // Leaving the page: write immediately rather than losing the debounce window.
  // visibilitychange is the one that fires reliably on mobile, where a tab is
  // usually killed in the background rather than closed.
  useEffect(() => {
    if (!hydrated) return undefined;
    const flush = () => {
      if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
      void writePending();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrated, writePending]);

  // The weekly tick in a worker (see REQUEST_ADVANCE_WEEK). One runner for the
  // page; where there is none the reducer ticks synchronously, as it always has.
  const tickRunner = useRef(undefined);
  useEffect(() => {
    if (tickRunner.current !== undefined) return;
    tickRunner.current = null;
    tickRunner.current = getTickRunner();
    setAsyncTick(tickRunner.current != null);
    return undefined;
  }, []);
  // Load the worker a few seconds after a game is on screen, so the first week
  // does not wait for it (it carries the whole engine). Nothing loads for the
  // setup screen or a server render.
  useEffect(() => {
    if (!hydrated || state?.phase !== 'playing' || !tickRunner.current) return undefined;
    const t = setTimeout(() => { try { tickRunner.current?.warm(); } catch { /* the first week will try again */ } }, 3000);
    return () => clearTimeout(t);
  }, [hydrated, state?.phase]);
  useEffect(() => {
    const token = state?.tickPending;
    if (token == null) return;
    const runner = tickRunner.current;
    const fail = (err) => {
      if (err) console.warn('[tick worker] falling back to the main thread:', err?.message ?? err);
      dispatch({ type: 'TICK_FAILED', token });
    };
    if (!runner || runner.broken) { fail(); return; }
    runner.run(stripTick(state)).then(
      ({ state: next, proj }) => {
        // The worker's projection of the new week, for the screens that show it
        // straight away (keyed, as they call it, on the hydrated state). If
        // actions were queued the state they see differs and this goes unused.
        if (proj) { try { seedProjectWeek(hydrateState(next), proj); } catch { /* the page projects it itself */ } }
        dispatch({ type: 'TICK_RESULT', token, state: next });
      },
      fail,
    );
  }, [state?.tickPending]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Expose routes already hydrated with their per-pair price, so every consumer can
  // keep reading route.classPrices / route.ticketPrice unchanged. The reducer stores
  // (and persists) the normalized form — price only in state.routePricing.
  const value = useMemo(() => ({
    state: hydrateState(state),
    dispatch,
    saveStore: storeRef.current,
    hydrated,
  }), [state, hydrated]);

  // The provider always renders its children; App is what holds the paint back
  // until `hydrated` (see its early return). Keeping the gate there rather than
  // here is what lets the headless component tests in tools/ mount a single
  // component under a GameProvider and get a real render, as they always have.
  return (
    <GameContext.Provider value={value}>
      {children}
    </GameContext.Provider>
  );
}

export function useGame() {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside <GameProvider>');
  return ctx;
}

// ─── Travel partner toasts ───────────────────────────────────────────────────
function _money(n) {
  const v = Math.round(n ?? 0);
  return v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : `$${Math.round(v / 1000)}K`;
}
function travelPartnerToasts(events, partnersNext, absWeek) {
  if (!events?.length) return [];
  const out = [];
  for (const e of events) {
    const p = TRAVEL_PARTNER_MAP[e.partnerId];
    if (!p) continue;
    const c = partnersNext?.[e.partnerId];
    if (e.type === 'lost') {
      out.push({
        type: 'danger', icon: '\uD83D\uDCA5', duration: 14000,
        title: `\uD83D\uDCA5 ${p.name} has ended your partnership`,
        message: (e.reason === 'refused'
          ? `${p.name} refused to renew. `
          : `${p.name} walked out after weeks of missed targets. `)
          + `It won’t work with you again for 5 years, and the falling-out has cost you reputation.`,
      });
    } else if (e.type === 'renewed') {
      out.push({
        type: 'success', icon: '\uD83E\uDD1D', duration: 8000,
        title: `\uD83E\uDD1D ${p.name} renewed for 2 years`,
        message: `${e.auto ? 'Auto-renewed' : 'Renewed'} at ${_money(e.annualFee)} a year.`,
      });
    } else if (e.type === 'lapsed') {
      out.push({
        type: e.reason === 'not-renewed' ? 'info' : 'warning', icon: '\uD83E\uDD1D', duration: 10000,
        title: `\uD83E\uDD1D ${p.name} partnership ended`,
        message: e.reason === 'cash'
          ? `There wasn’t enough cash to renew it. You can sign again from the Partnerships tab.`
          : e.reason === 'unhappy'
            ? `It didn’t auto-renew: the partner wasn’t happy enough (below ${TP_AUTORENEW_MIN_HAPPINESS}).`
            : `Its 2-year term has run out.`,
      });
    } else if (e.type === 'frustrated') {
      const req = p.requirements[e.worst];
      out.push({
        type: 'warning', icon: '\uD83D\uDE20', duration: 12000,
        title: `\uD83D\uDE20 ${p.name} is frustrated`,
        message: req
          ? `${requirementLabel(req)}: ${formatRequirementValue(req, e.actual)} against ${formatRequirementValue(req, e.target)}. `
            + `Unhappy partners lift demand less and cost you reputation; below 15 for four weeks they walk out.`
          : `Unhappy partners lift demand less and cost you reputation.`,
      });
    } else if (e.type === 'expiring' && c) {
      const offer = travelRenewalOffer(c, absWeek);
      const auto = c.autoRenew !== false && (c.happiness ?? 0) >= TP_AUTORENEW_MIN_HAPPINESS;
      out.push({
        type: 'info', icon: '\uD83E\uDD1D', duration: 10000,
        title: `\uD83E\uDD1D ${p.name} contract ends in ${e.weeksLeft} weeks`,
        message: offer.refuses
          ? `${p.name} is too unhappy to renew. Lift its happiness above 15 before the end or you lose it for 5 years.`
          : `Renewal today: ${_money(offer.annualFee)} a year (${offer.mood.label.toLowerCase()}). `
            + (auto ? 'It will auto-renew.' : 'It will not auto-renew — renew it from the Partnerships tab.'),
      });
    }
  }
  return out;
}
