import { useMemo, useState, useRef, useEffect } from 'react';
import { useGame } from '../store/GameContext.jsx';
import { formatMoney, formatPercent, simulateRoute, currentGameDate, maintenanceMultiplier, weeklyBlockHours, maxWeeklyBlockHoursFor, routeDistanceKm, routeBlockHours, weekToGameDate, formatGameDate, fleetAvgUtilization, rivalSpecsFor,
  stateLoungeFields, stateGroundHandlingFields, stateCateringFields,
} from '../utils/simulation.js';
import { crewGroundedAircraftIds } from '../utils/tickPrep.js';
import { costBridge, bridgeInputsFromReport } from '../utils/pnlBridge.js';
import { getAircraftType } from '../data/aircraft.js';
import { crewStatus, crewParkedAlertText, OTP_UTILIZATION_FREE, opsReserveCover } from '../data/labor.js';
import { INCIDENT, incidentRisk, incidentCauseLine } from '../models/incidents.js';
import { economyCycleWorld } from '../models/economyCycle.js';
import { isOutOfService, effectiveMaintAgeWeeks } from '../data/maintenance.js';
import { isReserve } from '../data/reserve.js';
import { getAirport } from '../data/airports.js';
import AirportLink from './AirportLink.jsx';
import { getSeasonalProfile } from '../models/demand.js';
import BoardObjectives from './BoardObjectives.jsx';
import CompactWaterfall from './CompactWaterfall.jsx';
import EconomyIndicator from './EconomyIndicator.jsx';
import InfoTip from './InfoTip.jsx';
import { requestNav } from '../utils/navIntent.js';
import { airlineAlerts, projectedRouteResults } from '../utils/airlineAlerts.js';
import { fuelImpact } from '../utils/fuelImpact.js';
import { programmeSavingsFromReport } from '../data/fuelProgrammes.js';
import { navPathFor } from '../navPath.js';
import { airlineAdvice } from '../models/advisor.js';
import { leasesAtRisk, idleFleetAlertText, leaseWarnPhrase, leaseAutoRenewSetting } from '../utils/leaseAlerts.js';
import {
  allocateFixedCosts, pairEconomics, routeProfit, breakEvenLoad,
  PROFIT_LABELS, PROFIT_SHORT, PROFIT_HELP,
  BASIS_CONTRIBUTION, BASIS_FULL, loadProfitBasis, saveProfitBasis,
} from '../utils/routeEconomics.js';
import { AlertIcon, DotIcon, TrendDownIcon, PackageIcon, BulbIcon } from './Icons.jsx';
import { rivalIndexFor } from '../models/network.js';

import { fmtT } from '../utils/units.js';
import { useProjection } from '../utils/projectionStore.js';
export default function Dashboard() {
  const { state } = useGame();
  const bhCap = maxWeeklyBlockHoursFor(state);   // 100h in new games, 140h in older saves
  const { cash, fleet, routes, cargoRoutes = [], financialHistory, lastReport, week, year, activeEvents = [] } = state;

  // ── Projections ──────────────────────────────────────────────────────────
  // Weekly lease rent. Two things this used to get wrong, both in the same
  // direction: it charged rent for OWNED airframes (which pay none — they were
  // bought), and it charged the type table's list rate rather than the rate this
  // tail signed at (term multipliers 1.15/1.00/0.90/0.83 stamp `a.weeklyLease`
  // at signing). An all-owned fleet was billed a full lease book it does not
  // have. Same rule as the engine's own weeklyLeaseCost.
  const weeklyLeaseCost = fleet.reduce((sum, a) => {
    if (a.ownershipType === 'owned') return sum;
    return sum + (a.weeklyLease ?? getAircraftType(a.typeId)?.weeklyLease ?? 0);
  }, 0);

  const gd = currentGameDate(state);

  // Canonical projection — the SAME single-source-of-truth used by the Finance page,
  // so the Dashboard's revenue/profit always agree with Finance. Runs the real engine
  // (so cargo, all fixed costs, loan interest and tax are included) rather than a
  // home-grown estimate.
  const proj = useProjection(state);   // worked out off the page after an edit (utils/projectionStore.js)
  // What 1.28x actually costs THIS fleet, in dollars a week (fuelImpact.js).
  const fuelKpi = useMemo(() => fuelImpact(state, { lookbacks: [] }), [state]);

  // Per-route results read from the SAME engine projection the Routes and Finance
  // screens use — never a standalone re-simulation. A bare simulateRoute() here
  // ignored competitor encroachment, labor, the fuel-price multiplier and revenue
  // lifts, so the Dashboard's "Top Routes" profit/revenue/load disagreed with every
  // other screen and, because the memo only tracked state.week, froze (e.g. a load
  // factor stuck at its old value) when the player changed fares mid-week. Prefer the
  // engine's routeResult; fall back to a standalone sim only for routes the engine
  // skips (grounded / dormant-seasonal), using the same labor + fuel the engine used.
  const routeResults = useMemo(() => projectedRouteResults(state, proj), [state, proj]);

  const projectedRevenue = proj.effectiveRevenue;   // all-in weekly revenue (incl. cargo)
  const projectedProfit  = proj.netCash;            // fully-loaded weekly cash bottom line

  // Cargo headline figures (from the same engine pass)
  const cargoRevenue = proj.report.totalCargoRevenue ?? 0;
  const cargoTonnes  = proj.report.totalCargoTonnes ?? 0;

  // Network-wide load factor & yield (passenger network, canonical projection).
  // passengers/configuredSeatsOneWay are per direction; revenue covers both
  // directions, so RPK = pax × 2 × distance and boarded pax/wk = pax × 2.
  //
  // MULTI-STOP ROTATIONS ARE EXCLUDED, whole. simulateTagRoute measures a tag
  // route in SEAT-LEGS (it already reports its own correct loadFactor from
  // them) and pushes no `configuredSeatsOneWay` at all, so every tag passenger
  // used to land in the numerator against a denominator that could not grow —
  // one flat route beside one rotation printed 293.5% "Load Factor". Its
  // `distance` is the rotation's TOTAL ground covered, not a stage length, so
  // folding it into RPK understates yield by the same trick in reverse. Neither
  // number is comparable to a flat route's, so both are left out rather than
  // mixed in wrong: the tiles describe the point-to-point network and say so.
  const networkStats = useMemo(() => networkStatsOf(proj.report), [proj]);
  // Last week's actuals through the SAME arithmetic, so the tiles' "vs last
  // week" arrows compare like with like.
  const lastStats = useMemo(() => (lastReport ? networkStatsOf(lastReport) : null), [lastReport]);
  const wow = useMemo(() => weekOnWeek(networkStats, lastStats), [networkStats, lastStats]);
  // Fleet size against last week's close (the tick's statsHistory row counts
  // the fleet the same way: every tail on the books).
  const lastFleet = state.statsHistory?.at(-1)?.fleet;
  const fleetChange = Number.isFinite(lastFleet) ? fleet.length - lastFleet : null;

  // Per-route operating cost — retained only for the cost-breakdown fallback below
  // (used when there's no lastReport yet). Now reads the real totalOpCost key.
  const projectedOpCost  = routeResults.reduce((s, { result }) => s + (result?.totalOpCost ?? 0), 0);
  // True cash runway: only meaningful when you're burning cash. Profitable (or
  // break-even) => cash grows, so runway is Infinity. Matches the Finance page.
  const weeksOfCash      = projectedProfit < 0 && cash > 0 ? Math.floor(cash / -projectedProfit) : Infinity;
  // Reserves are parked deliberately — they don't belong in the idle-aircraft
  // alert (they have their own chip on the Fleet tab). The tails themselves are
  // kept, not just the count: the alert's wording depends on whether they are
  // leased or owned.
  const idleFleet        = fleet.filter(a => a.status === 'idle' && !isReserve(a));
  const idleAircraft     = idleFleet.length;

  // ── Cost breakdown ─────────────────────────────────────────────────────────
  // Prefer lastReport (has all buckets). Fall back to per-route projections for new games.
  const costBreakdown = useMemo(() => {
    if (lastReport && lastReport.totalCost > 0) {
      const fuel        = lastReport.totalFuel              ?? 0;
      const crew        = (lastReport.totalCrew             ?? 0) + (lastReport.totalLaborCosts ?? 0);
      const leases      = lastReport.totalLeases            ?? 0;
      const maintenance = lastReport.totalMaintenance       ?? 0;
      const gates       = (lastReport.totalGateFees         ?? 0) + (lastReport.totalLandingFees ?? 0);
      const service     = (lastReport.totalQuality          ?? 0) + (lastReport.totalCatering    ?? 0)
                        + (lastReport.totalGroundHandling   ?? 0) + (lastReport.totalLounge      ?? 0)
                        + (lastReport.totalLayover          ?? 0) + (lastReport.totalCompensation ?? 0);
      const overhead    = (lastReport.totalHQCost           ?? 0) + (lastReport.totalInsurance   ?? 0)
                        + (lastReport.totalFamilyBaseCosts  ?? 0) + (lastReport.totalDistributionCost ?? 0);
      const growth      = (lastReport.totalMarketingSpend   ?? 0) + (lastReport.totalLoyaltyCost ?? 0)
                        + (lastReport.totalHubInvestment    ?? 0) + (lastReport.totalPartnerFees ?? 0);
      const total       = fuel + crew + leases + maintenance + gates + service + overhead + growth;
      return { fuel, crew, leases, maintenance, gates, service, overhead, growth, total, fromReport: true };
    }
    // Projection fallback (missing gates/overhead/growth — new game, no report yet)
    const fuel        = routeResults.reduce((s, { result }) => s + (result?.fuelCost  ?? 0), 0);
    const crew        = routeResults.reduce((s, { result }) => s + (result?.crewCost  ?? 0), 0);
    const maintenance = fleet.reduce((s, a) => {
      const type = getAircraftType(a.typeId);
      return s + Math.round((type?.baseMaintenancePerWk ?? 0) * maintenanceMultiplier(effectiveMaintAgeWeeks(a)));
    }, 0);
    const service = Math.max(0, projectedOpCost - fuel - crew);
    const total   = fuel + crew + weeklyLeaseCost + maintenance + service;
    return { fuel, crew, leases: weeklyLeaseCost, maintenance, gates: 0, service, overhead: 0, growth: 0, total, fromReport: false };
  }, [lastReport, routeResults, fleet, weeklyLeaseCost, projectedOpCost]);

  const totalWeeklyCosts = costBreakdown.total;

  // ── Brand marketing this week ──────────────────────────────────────────────
  // Pinned to a % of revenue, brand spend grows with the airline every week
  // (Discord: VodkaOnFire), so the Dashboard says what it costs. The figure is
  // the canonical projection's own: in % mode the engine resolves it from the
  // projected week's revenue, in fixed mode it is the budget. Targeted airport
  // campaigns are billed on top in both modes and named separately.
  const brandMarketing = useMemo(() => {
    const rep      = proj.report ?? {};
    const brandOf  = (r) => r.brandMarketingSpend
      ?? Math.max(0, (r.totalMarketingSpend ?? 0) - (r.totalTargetedSpend ?? 0));
    const pct      = Number.isFinite(state.marketingPctOfRevenue) ? state.marketingPctOfRevenue : null;
    const brand    = brandOf(rep);
    const targeted = rep.totalTargetedSpend ?? 0;
    const revenue  = rep.totalRevenue ?? 0;
    return {
      pct, brand, targeted,
      share:     revenue > 0 ? brand / revenue : null,
      lastBrand: lastReport ? brandOf(lastReport) : null,
      show:      pct != null || brand > 0 || targeted > 0,
    };
  }, [proj, lastReport, state.marketingPctOfRevenue]);

  // ── Weekly P&L bridge (route profit → net profit), last week + projected ──
  // The Top Routes table shows per-route OPERATING profit (revenue − direct
  // route costs − landing fees). That deliberately excludes fleet fixed costs,
  // overhead, financing and tax — so the routes never "add up" to the bottom
  // line. This bridge makes the gap explicit, for BOTH what actually happened
  // last week (lastReport) and the coming week (the canonical projectWeek pass).
  //
  // The ladder itself lives in utils/pnlBridge.js — see the header there for why
  // the opening row is the FULLY-LOADED route figure. In short: the Top Routes
  // table three inches above this card charges each route its share of the
  // aircraft's lease and maintenance, and this card's first row used to sum the
  // engine's per-route `profit`, which does not. Both numbers were right; only
  // one of them was the one the label promised.
  //
  // The bridge is also self-checking. Its `residual` is whatever the itemised
  // rows fail to explain, and it is asserted to be zero — so a future cost line
  // added to weeklyTick without being bucketed here shows up as a row called
  // "Other" instead of quietly vanishing between two subtotals.
  const pnl = useMemo(() => {
    const shape = (inputs) => {
      if (!inputs) return null;
      const b = costBridge(inputs, state);
      // Costs come off the bridge signed negative; this card's renderer takes
      // them positive and negates them itself.
      const cost = (key) => -(b.rows.find(r => r.key === key)?.value ?? 0);
      const income = (key) => (b.rows.find(r => r.key === key)?.value ?? 0);
      const ownParked = cost('ownParked');
      const fixed = ownParked + cost('gates') + cost('labour')
                  + cost('overhead') + cost('brand') + cost('distribution');
      return {
        routeOp:   b.routeOperating,
        otherRev:  income('partnerRev'),
        fixed,
        strike:    cost('strike'),
        residual:  cost('residual'),
        operating: income('ebitda'),
        loans:     cost('loans'),
        oneOff:    cost('oneOff'),
        // Security deposits coming home with returned leases. The bridge has
        // always had this row; the card never carried it, so a lease-return
        // week's rows missed the Net profit by exactly the deposit.
        deposits:  income('deposits'),
        // Heavy checks and AOG repairs net of insurance. The engine charges
        // these below EBITDA and outside report.totalCost, so nothing that
        // reads totalCost can see them — they need their own line or last
        // week's column silently fails to add up to its own total.
        unplanned: cost('unplanned'),
        // Instalments and delivery balances on aircraft ordered under the
        // order book. Capital, not cost — but cash, so it needs its line.
        aircraftPay: cost('aircraftPay'),
        tax:       cost('tax'),
        // The bridge's below-the-line guard. Should always be zero.
        netResidual: cost('netResidual'),
        net:       income('net'),
        breakdown: {
          ownParked,
          gates:        cost('gates'),
          labor:        cost('labour'),
          overhead:     cost('overhead'),
          marketing:    cost('brand'),
          distribution: cost('distribution'),
        },
      };
    };
    const projected = shape(proj);
    // projectWeek has no concept of heavy checks or AOG — they are lumpy and
    // event-driven, and forecasting them as zero would be the same lie in
    // miniature. `null` (not 0) so the card can print "not forecast".
    if (projected) projected.unplanned = null;
    return {
      projected,
      lastWeek:  lastReport ? shape(bridgeInputsFromReport(lastReport)) : null,
    };
  }, [proj, lastReport, state]);

  // ── Top Routes view toggle (projected vs what actually happened) ──────────
  const [routeView, setRouteView] = useState('projected');
  const lastWeekRRById = useMemo(() => {
    const m = {};
    for (const rr of lastReport?.routeResults ?? []) m[rr.routeId] = rr;
    return m;
  }, [lastReport]);
  const hasLastWeekRoutes = (lastReport?.routeResults?.length ?? 0) > 0;
  const showLastWeekRoutes = routeView === 'lastweek' && hasLastWeekRoutes;

  // Fully-loaded view: each route also carries its SHARE of the aircraft's
  // weekly lease + maintenance. The engine's per-route trueProfit charges the
  // FULL aircraft cost to every route it flies, which double-counts a plane
  // serving several routes.
  //
  // The split lives in utils/routeEconomics.js so this table, the Routes screen
  // and Finance apportion identically — this screen and Routes used to disagree
  // (block-hours here, departures there) and neither said which it meant.
  const fixedByRoute = useMemo(() => {
    const resultsById = {};
    for (const { route, result } of routeResults) if (result) resultsById[route.id] = result;
    return allocateFixedCosts({ routes, cargoRoutes, fleet, resultsById });
  }, [routeResults, routes, cargoRoutes, fleet]);

  const trueResults = useMemo(() => (
    routeResults.map(({ route, result }) => {
      if (!result) return { route, result };
      const fixedShare = Math.round(fixedByRoute[route.id] ?? 0);
      return { route, result: { ...result, profit: routeProfit(result, fixedShare, BASIS_FULL), fixedShare } };
    })
  ), [routeResults, fixedByRoute]);

  // The dataset the table actually renders. Last-week rows join the stored
  // engine report to current routes by id — routes opened this week show "—".
  const displayedResults = useMemo(() => (
    showLastWeekRoutes ? routes.map(route => ({ route, result: lastWeekRRById[route.id] ?? null }))
    : routeView === 'true' ? trueResults
    : routeResults
  ), [showLastWeekRoutes, routeView, routes, lastWeekRRById, trueResults, routeResults]);

  // ── Route profit normalization (for mini-bars) ─────────────────────────────
  const routeProfitMap = displayedResults.reduce((acc, { route, result }) => {
    const key = `${route.origin}→${route.destination}`;
    acc[key] = (acc[key] ?? 0) + (result?.profit ?? 0);
    return acc;
  }, {});
  const maxAbsRouteProfit = Math.max(1, ...Object.values(routeProfitMap).map(p => Math.abs(p)));
  const maxRouteRevenue   = Math.max(1, ...Object.values(
    displayedResults.reduce((acc, { route, result }) => {
      const key = `${route.origin}→${route.destination}`;
      acc[key] = (acc[key] ?? 0) + (result?.revenue ?? 0);
      return acc;
    }, {})
  ));

  // ── Trends (vs 2 weeks ago) ───────────────────────────────────────────────
  const hist    = financialHistory;
  const prevRev = hist.at(-2)?.revenue ?? null;
  const revTrend = prevRev != null && lastReport
    ? ((lastReport.totalRevenue - prevRev) / Math.max(1, prevRev)) * 100
    : null;
  const profTrend = hist.length >= 2
    ? hist.at(-1)?.profit - hist.at(-2)?.profit
    : null;

  // ── Unique airports and countries ────────────────────────────────────────
  const airportCodes = useMemo(() => {
    const codes = new Set([state.hub]);
    routes.forEach(r => { codes.add(r.origin); codes.add(r.destination); });
    return [...codes];
  }, [routes, state.hub]);
  const countries = useMemo(() => {
    const c = new Set(airportCodes.map(code => getAirport(code)?.country).filter(Boolean));
    return [...c];
  }, [airportCodes]);

  // Distinct city pairs (direction-agnostic), matching the Routes page's
  // grouping — so the Fleet card reads real route count instead of counting
  // each aircraft deployment separately (multiple planes on one pair used to
  // inflate it). Passenger and freight pairs are counted separately, as the
  // Routes page splits them into their own views.
  const routeCount = useMemo(() => {
    const pairKey = (r) => [r.origin, r.destination].sort().join('-');
    const pax   = new Set(routes.map(pairKey));
    const cargo = new Set(cargoRoutes.map(pairKey));
    return pax.size + cargo.size;
  }, [routes, cargoRoutes]);

  // ── Action alerts ────────────────────────────────────────────────────────
  // Built by utils/airlineAlerts.js, which the map view's alert column also
  // reads, so the two can never list different problems.
  const alerts = airlineAlerts(state, proj, routeResults);

  // ── Advisor teaser ───────────────────────────────────────────────────────
  // One line pointing at Company ▸ Advisor (engine models/advisor.js), off the
  // same projection as the alerts. Not a hook: it sits below no early return
  // either way, but a plain call keeps conditional-hooks-check out of it.
  let advice = [];
  try { advice = airlineAdvice(state, proj.report); } catch { advice = []; }

  return (
    <div>
      {/* ── Active events banner ─────────────────────────────────────────── */}
      {activeEvents.length > 0 && (
        <div style={{
          display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14,
        }}>
          {activeEvents.map(ev => (
            <div key={ev.id} style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '4px 10px', borderRadius: 20,
              background: `${ev.color}18`, border: `1px solid ${ev.color}40`,
              fontSize: 11, color: ev.color, fontWeight: 600,
            }}>
              <span>{ev.icon}</span>
              {ev.name}
              <span style={{ fontWeight: 400, color: 'var(--text-dim)' }}>{ev.weeksLeft}w</span>
            </div>
          ))}
        </div>
      )}

      {/* ── Action alerts ────────────────────────────────────────────────── */}
      {alerts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
          {alerts.map((a, i) => {
            const target = a.to ? navPathFor(a.to) : null;
            return (
              <button
                key={i}
                type="button"
                disabled={!target}
                onClick={target ? () => requestNav(a.to, { filter: a.filter }) : undefined}
                title={target ? `Go to ${target}` : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '8px 14px',
                  background: 'var(--surface2)',
                  border: 'none',
                  borderLeft: `3px solid ${a.color}`,
                  borderRadius: 'var(--radius)',
                  fontSize: 13,
                  font: 'inherit',
                  textAlign: 'left',
                  width: '100%',
                  cursor: target ? 'pointer' : 'default',
                }}
              >
                <span style={{ fontSize: 14, color: a.color, display: 'inline-flex', flexShrink: 0 }}>
                  {typeof a.icon === 'function' ? (() => { const Ic = a.icon; return <Ic size={15} />; })() : a.icon}
                </span>
                <span style={{ color: 'var(--text)', flex: 1, minWidth: 0 }}>{a.text}</span>
                {target && <span style={{ color: 'var(--text-dim)', fontSize: 12, flexShrink: 0 }}>{target} →</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* ── Advisor teaser ───────────────────────────────────────────────── */}
      {advice.length > 0 && (
        <button
          type="button"
          data-advisor="teaser"
          onClick={() => requestNav('advisor')}
          title={`Go to ${navPathFor('advisor')}`}
          style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', marginBottom: 16,
            background: 'var(--surface2)', border: 'none', borderLeft: '3px solid var(--accent)',
            borderRadius: 'var(--radius)', font: 'inherit', fontSize: 13, textAlign: 'left',
            width: '100%', cursor: 'pointer',
          }}
        >
          <span style={{ color: 'var(--accent)', display: 'inline-flex', flexShrink: 0 }}><BulbIcon size={15} /></span>
          <span style={{ color: 'var(--text)', flex: 1, minWidth: 0 }}>
            <strong>Advisor:</strong> {advice.length} suggestion{advice.length === 1 ? '' : 's'} · {advice[0].title}
          </span>
          <span style={{ color: 'var(--text-dim)', fontSize: 12, flexShrink: 0 }}>{navPathFor('advisor')} →</span>
        </button>
      )}

      {/* ── KPI grid ─────────────────────────────────────────────────────── */}
      <div className="stat-grid" style={{ marginBottom: 16 }}>
        <KpiBox
          label="Cash Balance"
          value={formatMoney(cash)}
          color={cash >= 0 ? 'green' : 'red'}
          sub={
            <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
              {isFinite(weeksOfCash) && (
                <span style={{ color: weeksOfCash < 4 ? 'var(--red)' : 'var(--text-dim)' }}>{weeksOfCash} wks runway</span>
              )}
              {lastReport && (
                <span style={{ color: lastReport.cashDelta >= 0 ? 'var(--green)' : 'var(--red)' }}>
                  {lastReport.cashDelta >= 0 ? '+' : ''}{formatMoney(lastReport.cashDelta)} last wk
                </span>
              )}
            </span>
          }
        />
        <KpiBox
          label="Projected Profit / wk"
          value={(projectedProfit >= 0 ? '+' : '') + formatMoney(projectedProfit)}
          color={projectedProfit >= 0 ? 'green' : 'red'}
          trend={profTrend}
          trendTitle="Last week's net profit against the week before"
          sub={projectedRevenue > 0 ? `${Math.round((projectedProfit / projectedRevenue) * 100)}% margin` : undefined}
        />
        <KpiBox
          label="Revenue / wk"
          value={formatMoney(projectedRevenue)}
          color="green"
          trend={revTrend != null ? revTrend : undefined}
          trendIsPercent
          trendTitle="Last week's revenue against the week before"
        />
        {brandMarketing.show && (() => {
          const { pct, brand, targeted, share, lastBrand } = brandMarketing;
          const fmtShare = (p, dp) => `${+(p * 100).toFixed(dp)}%`;
          const sub = [
            pct != null ? `${fmtShare(pct, 2)} of revenue`
              : share != null ? `fixed · ${fmtShare(share, 1)} of revenue` : 'fixed',
            lastBrand != null ? `${formatMoney(lastBrand)} last wk` : null,
            targeted > 0 ? `+${formatMoney(targeted)} campaigns` : null,
          ].filter(Boolean).join(' · ');
          return (
            <KpiBox
              kpiKey="brand-marketing"
              exact={brand}
              label="Brand Marketing / wk"
              value={formatMoney(brand)}
              color="blue"
              sub={sub}
              onClick={() => requestNav('reputation', { focus: 'marketing-budget' })}
            />
          );
        })()}
        {cargoRoutes.length > 0 && (
          <KpiBox
            label="Cargo / wk"
            value={formatMoney(cargoRevenue)}
            color="green"
            sub={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><PackageIcon size={11} /> {fmtT(Math.round(cargoTonnes))}/wk · {(() => { const n = new Set(cargoRoutes.map(r => [r.origin, r.destination].sort().join('-'))).size; return n + ' route' + (n !== 1 ? 's' : ''); })()}</span>}
            subColor="var(--text-dim)"
          />
        )}
        <KpiBox
          label="Fleet"
          kpiKey="fleet"
          value={`${fleet.length} aircraft`}
          trend={fleetChange ? fleetChange : undefined}
          trendUnit=""
          trendDecimals={0}
          trendTitle="Aircraft added or gone since last week"
          color="blue"
          sub={idleAircraft > 0 ? `${idleAircraft} idle` : `${routeCount} route${routeCount !== 1 ? 's' : ''}`}
          subColor={idleAircraft > 0 ? 'var(--yellow)' : 'var(--text-dim)'}
        />
        <KpiBox
          label="Network"
          value={`${airportCodes.length} airports`}
          color="blue"
          sub={`${countries.length} ${countries.length === 1 ? 'country' : 'countries'}`}
        />
        {networkStats.loadFactor != null && (
          <KpiBox
            label="Load Factor"
            kpiKey="load-factor"
            value={formatPercent(networkStats.loadFactor)}
            trend={wow.loadFactorPt != null && Math.abs(wow.loadFactorPt) >= 0.05 ? wow.loadFactorPt : undefined}
            trendUnit="pt"
            trendTitle="This week (projected) against last week, in percentage points"
            color={networkStats.loadFactor >= 0.75 ? 'green' : networkStats.loadFactor >= 0.5 ? 'blue' : 'yellow'}
            sub={<>
              {Math.round(networkStats.boardedPax).toLocaleString()} pax/wk
              {wow.paxPct != null && Math.abs(wow.paxPct) >= 0.05 && (
                <span data-pax-trend={wow.paxPct} title="Passengers this week (projected) against last week"
                  style={{ color: wow.paxPct >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}>
                  {' '}{wow.paxPct >= 0 ? '↑' : '↓'} {Math.abs(wow.paxPct).toFixed(1)}%
                </span>
              )}
              {networkStats.tagRoutes > 0 ? ' · point-to-point only' : ''}
            </>}
          />
        )}
        {networkStats.yieldPerPkm != null && (
          <KpiBox
            label="Yield"
            kpiKey="yield"
            value={`${(networkStats.yieldPerPkm * 100).toFixed(1)}¢/pkm`}
            trend={wow.yieldPct != null && Math.abs(wow.yieldPct) >= 0.05 ? wow.yieldPct : undefined}
            trendIsPercent
            trendTitle="This week (projected) against last week"
            color="blue"
            sub={networkStats.revPerPax != null ? `${formatMoney(networkStats.revPerPax)} avg / pax` : undefined}
          />
        )}
        {/* What the fuel index is costing THIS airline, in dollars a week
            (utils/fuelImpact.js) — an index alone tells a player nothing. */}
        {fuelKpi && fuelKpi.baseBill > 0 && (() => {
          const up = fuelKpi.excess > 0;
          const flat = Math.abs(fuelKpi.excess) < fuelKpi.baseBill * 0.02;
          const lbl = fuelKpi.status.label;
          const color = lbl === 'Crisis' || lbl === 'Very High' ? 'red'
                      : lbl === 'High' ? 'yellow'
                      : lbl === 'Normal' ? 'blue' : 'green';
          // The efficiency programme's slice, when one is running (the tick
          // records fuelBurnMod only then).
          const progSaved = programmeSavingsFromReport(state.lastReport);
          const sub = (flat ? `${formatMoney(fuelKpi.bill)}/wk · at normal price`
                    : up ? `+${formatMoney(fuelKpi.excess)}/wk above normal · ${formatMoney(fuelKpi.perTenth)} per 0.1`
                    : `−${formatMoney(Math.abs(fuelKpi.excess))}/wk below normal · ${formatMoney(fuelKpi.perTenth)} per 0.1`)
                    + (progSaved > 0 ? ` · programmes −${formatMoney(progSaved)}/wk` : '');
          return (
            <KpiBox
              label="Fuel"
              value={`${fuelKpi.index.toFixed(2)}×`}
              color={color}
              sub={sub}
              subColor={flat ? undefined : up ? 'var(--red)' : 'var(--green)'}
            />
          );
        })()}
      </div>

      {/* ── Where the money went: compact waterfall (Finance's cost bridge) ── */}
      {pnl.projected && (routes.length > 0 || cargoRoutes.length > 0 || pnl.lastWeek) && (
        <CompactWaterfall proj={proj} state={state} onOpenFinance={() => requestNav('finance')} />
      )}

      {/* ── Weekly P&L bridge (incl. cost-mix bar) ───────────────────────── */}
      {pnl.projected && (routes.length > 0 || cargoRoutes.length > 0 || pnl.lastWeek) && (
        <WeeklyPnL lastWeek={pnl.lastWeek} projected={pnl.projected} costBreakdown={totalWeeklyCosts > 0 ? costBreakdown : null}
          depreciation={{
            lw: financialHistory?.[financialHistory.length - 1]?.depreciation ?? 0,
            pj: proj?.depreciation ?? 0,
          }} />
      )}

      {/* ── Board objectives ─────────────────────────────────────────────── */}
      {/* World business cycle (demand model v4 games; nothing elsewhere) */}
      <EconomyIndicator />

      <BoardObjectives />

      {/* ── Financial history chart ──────────────────────────────────────── */}
      {hist.length > 1 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-title">Financial History</div>
          <FinancialChart history={hist} currentWeek={week} />
        </div>
      )}

      {/* ── Fleet utilization ────────────────────────────────────────────── */}
      {fleet.length > 0 && (() => {
        // Cargo routes count too: a freighter flying only cargo comes back
        // 'assigned', not idle (see the reducer's status derivation), and
        // routeBlockHours walks every leg so tag / multi-stop routes aren't
        // understated the way a straight origin->destination distance is.
        const utilByAircraft = new Map();
        for (const r of [...routes, ...cargoRoutes]) {
          if (!r?.aircraftId) continue;
          if (!utilByAircraft.has(r.aircraftId)) utilByAircraft.set(r.aircraftId, []);
          utilByAircraft.get(r.aircraftId).push(r);
        }
        const utilEntries = fleet.map(a => {
          const type = getAircraftType(a.typeId);
          const bh = (utilByAircraft.get(a.id) ?? []).reduce((s, r) =>
            s + (type ? routeBlockHours(r, type, r.weeklyFrequency) : 0), 0);
          return {
            grounded: a.status === 'grounded',
            oos:      isOutOfService(a),
            reserve:  isReserve(a),
            idle:     a.status === 'idle' && !isReserve(a),
            p:        Math.min(1, bh / bhCap),
          };
        });
        // Headline average matches fleetAvgUtilization (the figure the sim itself
        // feeds into on-time / labour): in-service aircraft only, so airframes in
        // the shop don't drag it down.
        const inService = utilEntries.filter(e => !e.oos);
        const avgPct = inService.length
          ? inService.reduce((s, e) => s + e.p, 0) / inService.length
          : 0;
        // Grounded aircraft get their own bucket; "Idle" is the same
        // status === 'idle' the Fleet tab and the idle-aircraft alert count, and
        // reserves are split out so a standby cover doesn't read as slack.
        const flying  = utilEntries.filter(e => !e.grounded);
        const spare   = e => !e.idle && !e.reserve;
        const buckets = {
          idle:     flying.filter(e => e.idle).length,
          reserve:  flying.filter(e => e.reserve).length,
          grounded: utilEntries.filter(e => e.grounded).length,
          low:      flying.filter(e => spare(e) && e.p < 0.5).length,
          good:     flying.filter(e => spare(e) && e.p >= 0.5 && e.p < 0.9).length,
          full:     flying.filter(e => spare(e) && e.p >= 0.9).length,
        };
        // Colour by what utilisation costs as well as what it earns. Green used
        // to run from 75% all the way up, while the engine starts taking on-time
        // points above OTP_UTILIZATION_FREE and, in demand-model-v4 games, puts
        // a fleet past 85% at risk of a meltdown (models/incidents.js).
        const avgColor = avgPct > INCIDENT.utilisationSafe ? 'var(--yellow)'
          : avgPct >= 0.6 ? 'var(--green)' : avgPct >= 0.4 ? 'var(--yellow)' : 'var(--red)';
        const meltdown = economyCycleWorld(state) ? incidentRisk(state, avgPct,
          state.crewPipeline ? opsReserveCover(state.labor, state.fleet ?? [], (a) => getAircraftType(a.typeId)) : 0) : null;
        const slackNote = meltdown?.prob > 0
          ? `Meltdown risk this week: ${(meltdown.prob * 100).toFixed(0)}% (${incidentCauseLine(meltdown.causes)}). Add spare aircraft, trim hours or lift crew morale.`
          : avgPct > INCIDENT.utilisationSafe
            ? `Past ${Math.round(INCIDENT.utilisationSafe * 100)}% the schedule has no slack: on-time suffers${economyCycleWorld(state) ? ' and the risk of an operational meltdown starts to build' : ''}.`
            : avgPct > OTP_UTILIZATION_FREE
              ? `Above ${Math.round(OTP_UTILIZATION_FREE * 100)}% the timetable starts to lose the slack that absorbs delays, so on-time slips a little.`
              : null;
        return (
          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="card-title" style={{ marginBottom: 0 }}>Fleet Utilisation</div>
              <span style={{ fontSize: 13, fontWeight: 700, color: avgColor }}>{Math.round(avgPct * 100)}% avg</span>
            </div>
            {/* Aggregate bar */}
            <div style={{ height: 10, background: 'var(--surface3)', borderRadius: 5, overflow: 'hidden', marginBottom: 10 }}>
              <div style={{ height: '100%', width: `${avgPct * 100}%`, background: avgColor, borderRadius: 5, transition: 'width 0.3s' }} />
            </div>
            {/* Bucket summary */}
            <div style={{ display: 'flex', gap: 20, fontSize: 12 }}>
              {[
                { label: 'Idle',     count: buckets.idle,     color: 'var(--text-dim)' },
                { label: 'Reserve',  count: buckets.reserve,  color: 'var(--accent)'   },
                { label: 'Grounded', count: buckets.grounded, color: '#e8833a'         },
                { label: '< 50%',    count: buckets.low,      color: 'var(--yellow)'   },
                { label: '50–90%',   count: buckets.good,     color: 'var(--green)'    },
                { label: 'Full',     count: buckets.full,     color: 'var(--red)'      },
              ].map(b => b.count > 0 && (
                <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: 8, height: 8, borderRadius: 2, background: b.color, flexShrink: 0 }} />
                  <span style={{ color: 'var(--text-muted)' }}>{b.label}</span>
                  <span style={{ fontWeight: 700, color: b.color }}>{b.count}</span>
                </div>
              ))}
            </div>
            {slackNote && (
              <div data-utilisation-note style={{ fontSize: 12, marginTop: 8, color: meltdown?.prob > 0 ? 'var(--red)' : 'var(--text-muted)' }}>
                {slackNote}
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Route performance ────────────────────────────────────────────── */}
      {routes.length > 0 && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="card-title" style={{ marginBottom: 0 }}>Top Routes</div>
              <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
                {[
                  ['projected', 'Projected'],
                  ...(hasLastWeekRoutes ? [['lastweek', 'Last Week']] : []),
                  ['true', 'Fully loaded'],
                ].map(([key, lbl]) => (
                  <button
                    key={key}
                    onClick={() => setRouteView(key)}
                    style={{
                      padding: '3px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                      border: 'none',
                      background: routeView === key ? 'var(--accent)' : 'transparent',
                      color: routeView === key ? '#fff' : 'var(--text-muted)',
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {routeView === 'true' && (
                <InfoTip text={PROFIT_HELP[BASIS_FULL]} />
              )}
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>
              {showLastWeekRoutes ? 'operating profit last week'
                : routeView === 'true' ? 'incl. aircraft lease + maintenance'
                : 'sorted by profit'} · Finance → By Route for full list
            </span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Route</th>
                <th>Aircraft</th>
                <th>Freq</th>
                <th>Load</th>
                <th>Revenue / wk</th>
                <th>{routeView === 'true' ? PROFIT_SHORT[BASIS_FULL] : PROFIT_SHORT[BASIS_CONTRIBUTION]}</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                // Consolidate by origin→destination pair
                const grouped = {};
                displayedResults.forEach(({ route, result }) => {
                  const key = `${route.origin}→${route.destination}`;
                  if (!grouped[key]) grouped[key] = { route, entries: [] };
                  grouped[key].entries.push({ route, result });
                });
                // Sort by total profit descending, cap at 8
                const allGroups = Object.values(grouped).sort((a, b) => {
                  const pa = a.entries.reduce((s, { result }) => s + (result?.profit ?? 0), 0);
                  const pb = b.entries.reduce((s, { result }) => s + (result?.profit ?? 0), 0);
                  return pb - pa;
                });
                const shown  = allGroups.slice(0, 8);
                const hidden = allGroups.length - shown.length;

                const rows = shown.map(({ route: firstRoute, entries }) => {
                  const totalRevenue = entries.reduce((s, { result }) => s + (result?.revenue ?? 0), 0);
                  const totalProfit  = entries.reduce((s, { result }) => s + (result?.profit ?? 0), 0);
                  const totalFreq    = entries.reduce((s, { route }) => s + route.weeklyFrequency, 0);
                  const totalWeightedLF = entries.reduce((s, { route, result }) => s + (result?.loadFactor ?? 0) * route.weeklyFrequency, 0);
                  const avgLF = totalFreq > 0 ? totalWeightedLF / totalFreq : 0;
                  const hasResult = entries.some(e => e.result);

                  const aircraftNames = [...new Set(
                    entries.map(({ route: r }) => {
                      const ac = fleet.find(a => a.id === r.aircraftId);
                      return ac ? getAircraftType(ac.typeId)?.name : null;
                    }).filter(Boolean)
                  )];
                  const aircraftLabel = aircraftNames.length === 0 ? '—'
                    : aircraftNames.length === 1 && entries.length === 1 ? aircraftNames[0]
                    : aircraftNames.length === 1 ? `${aircraftNames[0]} ×${entries.length}`
                    : `${entries.length} aircraft`;

                  return (
                    <tr key={`${firstRoute.origin}-${firstRoute.destination}`}>
                      <td>
                        <strong><AirportLink code={firstRoute.origin} /> → <AirportLink code={firstRoute.destination} /></strong>
                        <SeasonalityBar route={firstRoute} week={week} />
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{aircraftLabel}</td>
                      <td>{totalFreq}×</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ color: avgLF > .7 ? 'var(--green)' : avgLF > .4 ? 'var(--yellow)' : 'var(--red)', fontSize: 12 }}>
                            {formatPercent(avgLF)}
                          </span>
                          <div className="mini-bar" style={{ width: 50, flexShrink: 0 }}>
                            <div className="mini-bar-fill" style={{ width: `${avgLF * 100}%`, background: avgLF > .7 ? 'var(--green)' : avgLF > .4 ? 'var(--yellow)' : 'var(--red)' }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        {hasResult ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ color: 'var(--green)', fontSize: 12, fontWeight: 500 }}>
                              {formatMoney(totalRevenue)}
                            </span>
                            <div className="mini-bar" style={{ width: 40, flexShrink: 0 }}>
                              <div className="mini-bar-fill" style={{ width: `${Math.min(100, (totalRevenue / maxRouteRevenue) * 100)}%`, background: 'var(--accent)' }} />
                            </div>
                          </div>
                        ) : '—'}
                      </td>
                      <td>
                        {hasResult ? (
                          <div>
                            <span style={{ fontWeight: 600, color: totalProfit >= 0 ? 'var(--green)' : 'var(--red)' }}>
                              {totalProfit >= 0 ? '+' : ''}{formatMoney(totalProfit)}
                            </span>
                            <div className="mini-bar" style={{ width: 56, marginTop: 2 }}>
                              <div className="mini-bar-fill" style={{ width: `${Math.min(100, (Math.abs(totalProfit) / maxAbsRouteProfit) * 100)}%`, background: totalProfit >= 0 ? 'var(--green)' : 'var(--red)' }} />
                            </div>
                          </div>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                });

                if (hidden > 0) {
                  rows.push(
                    <tr key="__more__">
                      <td colSpan={6} style={{ textAlign: 'center', padding: '8px 16px', fontSize: 12, color: 'var(--text-dim)', borderTop: '1px solid var(--border)' }}>
                        +{hidden} more route{hidden !== 1 ? 's' : ''} — Finance → By Route for full list
                      </td>
                    </tr>
                  );
                }
                return rows;
              })()}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Getting started ──────────────────────────────────────────────── */}
      {routes.length === 0 && fleet.length === 0 && (
        <div className="card">
          <div className="card-title">Getting Started</div>
          <ol style={{ paddingLeft: 20, lineHeight: 2.2, color: 'var(--text-muted)' }}>
            <li>Go to <strong style={{ color: 'var(--text)' }}>Market</strong> and lease an aircraft.</li>
            <li>Go to <strong style={{ color: 'var(--text)' }}>Routes</strong> and open your first route.</li>
            <li>Click <strong style={{ color: 'var(--accent)' }}>Next Week →</strong> to collect revenue.</li>
            <li>Keep expanding, but watch your cash!</li>
          </ol>
        </div>
      )}
    </div>
  );
}

// ── KPI box with trend indicator ──────────────────────────────────────────────

// Network figures from one weekly report (the projection's, or a stored one):
// passenger routes only — a tag rotation's seats and ground distance are not
// a load factor or pax-km.
export function networkStatsOf(report) {
  let pax = 0, seats = 0, rpk = 0, rev = 0, tagRoutes = 0;
  for (const rr of report?.routeResults ?? []) {
    if (rr.tag || rr.configuredSeatsOneWay == null) { tagRoutes++; continue; }
    pax   += rr.passengers ?? 0;
    seats += rr.configuredSeatsOneWay ?? 0;
    rpk   += (rr.passengers ?? 0) * 2 * (rr.distance ?? 0);
    rev   += rr.revenue ?? 0;
  }
  return {
    loadFactor:  seats > 0 ? pax / seats : null,
    boardedPax:  pax * 2,
    yieldPerPkm: rpk > 0 ? rev / rpk : null,   // $ per passenger-km
    revPerPax:   pax > 0 ? rev / (pax * 2) : null,
    tagRoutes,                                 // excluded above; surfaced in the tile
  };
}

// This week (projected) against last week (actual): load factor in
// percentage points, passengers and yield in percent. Null where either side
// is missing (no week flown yet, no passenger routes).
export function weekOnWeek(now, last) {
  if (!now || !last) return { loadFactorPt: null, paxPct: null, yieldPct: null };
  const pct = (a, b) => (a != null && b != null && b > 0 ? ((a - b) / b) * 100 : null);
  return {
    loadFactorPt: now.loadFactor != null && last.loadFactor != null ? (now.loadFactor - last.loadFactor) * 100 : null,
    paxPct: pct(now.boardedPax, last.boardedPax),
    yieldPct: pct(now.yieldPerPkm, last.yieldPerPkm),
  };
}

function KpiBox({ label, value, color, trend, trendIsPercent, trendUnit, trendDecimals, trendTitle, sub, subColor, onClick, kpiKey, exact }) {
  const clickable = typeof onClick === 'function';
  return (
    <div
      className="stat-box"
      data-kpi={kpiKey}
      data-kpi-exact={exact == null ? undefined : String(exact)}
      onClick={onClick}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      title={clickable ? 'Open details →' : undefined}
      style={clickable ? { cursor: 'pointer' } : undefined}
    >
      <div className="stat-label">{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div className={`stat-value ${color}`}>{value}</div>
        {trend != null && (
          <TrendBadge value={trend} isPercent={trendIsPercent} unit={trendUnit} decimals={trendDecimals} title={trendTitle} />
        )}
      </div>
      {sub && (
        <div style={{ fontSize: 11, color: subColor ?? 'var(--text-dim)', marginTop: 2 }}>{sub}</div>
      )}
    </div>
  );
}

function TrendBadge({ value, isPercent, unit, decimals = 1, title }) {
  const up    = value >= 0;
  const color = up ? 'var(--green)' : 'var(--red)';
  const mag   = isPercent ? `${Math.abs(value).toFixed(decimals)}%`
              : unit != null ? `${Math.abs(value).toFixed(decimals)}${unit}`
              :             formatMoney(Math.abs(value));
  return (
    <span data-trend={value} title={title} style={{ fontSize: 11, color, fontWeight: 600 }}>{`${up ? '↑' : '↓'} ${mag}`}</span>
  );
}

// ── Weekly P&L bridge card ────────────────────────────────────────────────────
// Reconciles per-route operating profit (the Top Routes table) down to the real
// bottom line, side by side for last week (actual) and this week (projected).

function WeeklyPnL({ lastWeek, projected, costBreakdown, depreciation }) {
  const [showFixed, setShowFixed] = useState(false);
  const two = !!lastWeek;

  // Aircraft ownership is no longer a line here: the FLYING fleet's lease and
  // maintenance is already inside the route figure above (that is the whole
  // point of the change), and what remains is the fleet that flew nothing —
  // which is a cost of a real decision and deserves saying out loud rather than
  // being averaged into "aircraft leases".
  const FIXED_DETAIL = [
    ['ownParked',    'Leases & maintenance (parked fleet)'],
    ['gates',        'Gates & slots'],
    ['labor',        'Staff & labor'],
    ['overhead',     'HQ, insurance & admin'],
    ['marketing',    'Marketing, loyalty & hubs'],
    ['distribution', 'Distribution & partner fees'],
  ];

  const signed = (v, { forceSign = true } = {}) =>
    v == null ? '—' : (v > 0 && forceSign ? '+' : '') + formatMoney(v);

  const rows = [];
  rows.push({
    key: 'routeOp', kind: 'line',
    label: 'Route operating profit',
    tip: 'Every route’s fully-loaded profit added up — revenue less direct flying costs (fuel, crew, service, landing fees) and less each route’s share of its aircraft’s lease and maintenance. This is the figure in the Top Routes table above, and every line below is a cost no single route carries.',
    lw: lastWeek?.routeOp, pj: projected.routeOp,
  });
  if ((lastWeek?.otherRev ?? 0) !== 0 || projected.otherRev !== 0) rows.push({
    key: 'otherRev', kind: 'line',
    label: 'Partner & other revenue',
    tip: 'Alliance and codeshare revenue not tied to a single route.',
    lw: lastWeek?.otherRev, pj: projected.otherRev,
  });
  rows.push({
    key: 'fixed', kind: 'line',
    label: 'Fixed & overhead costs',
    tip: 'Costs you pay regardless of how full the planes are: gates, staff, HQ, insurance, marketing, loyalty, distribution — and lease and maintenance on any aircraft that flew nothing this week. The flying fleet’s ownership is already inside the line above.',
    lw: lastWeek ? -lastWeek.fixed : null, pj: -projected.fixed,
    expandable: true,
  });
  if (showFixed) {
    for (const [key, label] of FIXED_DETAIL) {
      const lwv = lastWeek?.breakdown?.[key] ?? 0;
      const pjv = projected.breakdown?.[key] ?? 0;
      if (lwv === 0 && pjv === 0) continue;
      rows.push({ key: `fixed.${key}`, kind: 'detail', label, lw: lastWeek ? -lwv : null, pj: -pjv, detail: true });
    }
  }
  if ((lastWeek?.strike ?? 0) !== 0) rows.push({
    key: 'strike', kind: 'line',
    label: 'Strike impact (net)',
    tip: 'Revenue forfeited to flights cancelled by industrial action, LESS the '
       + 'fuel, crew and service cost those cancelled flights did not incur. '
       + 'The engine credits that saving back, so this line is the net damage.',
    lw: -lastWeek.strike, pj: 0,
  });
  // Should never appear. If it does, a cost line reached weeklyTick without
  // reaching the bridge, and this row is the money it would otherwise have
  // swallowed between two subtotals.
  if ((lastWeek?.residual ?? 0) !== 0 || projected.residual !== 0) rows.push({
    key: 'residual', kind: 'line',
    label: 'Unattributed',
    tip: 'Costs this breakdown could not account for. This should always be zero — if you can see it, please report it.',
    lw: lastWeek ? -lastWeek.residual : null, pj: -projected.residual,
  });
  rows.push({
    key: 'operating', kind: 'subtotal',
    label: 'Operating profit',
    tip: 'Revenue minus ALL operating and fixed costs (EBITDA), before financing and tax.',
    lw: lastWeek?.operating, pj: projected.operating,
    subtotal: true,
  });
  if ((lastWeek?.loans ?? 0) !== 0 || projected.loans !== 0) rows.push({
    key: 'loans', kind: 'line',
    label: 'Loan payments',
    tip: 'Weekly interest + principal on outstanding loans.',
    lw: lastWeek ? -lastWeek.loans : null, pj: -projected.loans,
  });
  if ((lastWeek?.oneOff ?? 0) !== 0 || projected.oneOff !== 0) rows.push({
    key: 'oneOff', kind: 'line',
    label: 'One-time charges',
    tip: 'Lease redelivery and seasonal route reactivation fees.',
    lw: lastWeek ? -lastWeek.oneOff : null, pj: -projected.oneOff,
  });
  if ((lastWeek?.deposits ?? 0) !== 0 || (projected.deposits ?? 0) !== 0) rows.push({
    key: 'deposits', kind: 'line',
    label: 'Lease deposits returned',
    tip: 'Security deposits refunded when leased aircraft went back to the lessor. '
       + 'You paid these up front when the aircraft was ordered; they are your own '
       + 'money coming home, so no tax is charged on them.',
    lw: lastWeek ? lastWeek.deposits : null, pj: projected.deposits ?? 0,
  });
  if ((lastWeek?.unplanned ?? 0) !== 0 || (projected.unplanned ?? 0) !== 0) rows.push({
    key: 'unplanned', kind: 'line',
    label: 'Heavy checks & AOG',
    tip: 'Scheduled heavy maintenance (C and D checks) that fell due this week, '
       + 'plus unplanned AOG repairs after a mechanical failure, net of any '
       + 'insurance recovery. Real cash, and it does not sit in your weekly '
       + 'fixed costs — a D check lands in one week, not spread over the year. '
       + 'Because it is lumpy and event-driven, the projection does not forecast '
       + 'it: the column shows a dash rather than pretending the answer is zero.',
    lw: lastWeek ? -lastWeek.unplanned : null,
    pj: projected.unplanned == null ? null : -projected.unplanned,
    pjNote: 'Not forecast — heavy checks and AOG are lumpy and event-driven.',
  });
  if ((lastWeek?.aircraftPay ?? 0) !== 0 || (projected.aircraftPay ?? 0) !== 0) rows.push({
    key: 'aircraftPay', kind: 'line',
    label: 'Aircraft purchase payments',
    tip: 'Deposits, pre-delivery instalments and delivery balances on aircraft '
       + 'you have ordered. This is the price of the airframe paid in stages — '
       + 'capital, not an operating cost — so it is not deducted from taxable '
       + 'profit; the aircraft reaches your tax bill through depreciation instead. '
       + 'The projection shows what falls due next week.',
    lw: lastWeek ? -lastWeek.aircraftPay : null, pj: -(projected.aircraftPay ?? 0),
  });
  if ((lastWeek?.tax ?? 0) !== 0 || projected.tax !== 0) rows.push({
    key: 'tax', kind: 'line',
    label: 'Corporate tax',
    tip: '21% of taxable profit — and taxable profit is NOT the operating profit '
       + 'shown above. The base is earnings before tax: operating profit LESS '
       + 'fleet depreciation, loan INTEREST (principal is not deductible), '
       + 'one-time charges, and heavy-check/AOG spend. Depreciation is deducted '
       + 'for tax but costs no cash, so the tax charged will usually read as '
       + 'less than 21% of the operating profit on this card. That gap is the '
       + 'depreciation memo below, not a discount.',
    lw: lastWeek ? -lastWeek.tax : null, pj: -projected.tax,
  });
  if ((lastWeek?.netResidual ?? 0) !== 0 || (projected.netResidual ?? 0) !== 0) rows.push({
    key: 'netResidual', kind: 'line',
    label: 'Other',
    tip: 'Money the engine moved between operating profit and the bottom line '
       + 'that this card cannot name. It should ALWAYS be zero — if you can see '
       + 'this row, a charge was added to the weekly tick without being added '
       + 'to this breakdown. Please report it.',
    lw: lastWeek ? -lastWeek.netResidual : null, pj: -(projected.netResidual ?? 0),
  });
  rows.push({
    key: 'net', kind: 'total',
    label: 'Net profit',
    tip: 'The actual change in your cash balance for the week. Every row above '
       + 'adds up to this figure exactly.',
    lw: lastWeek?.net, pj: projected.net,
    total: true,
  });
  if ((depreciation?.lw ?? 0) !== 0 || (depreciation?.pj ?? 0) !== 0) rows.push({
    key: 'depreciation', kind: 'memo',
    label: 'Depreciation (tax only, non-cash)',
    tip: 'How much value your fleet lost this week on paper. It is deducted when '
       + 'the tax base is worked out, but no money leaves the airline — which is '
       + 'why it sits BELOW the net profit line as a memo and changes none of '
       + 'the totals above. It is also the main reason the tax bill reads as '
       + 'less than 21% of the operating profit shown.',
    lw: lastWeek ? -(depreciation?.lw ?? 0) : null,
    pj: -(depreciation?.pj ?? 0),
    memo: true,
  });

  const colStyle = { textAlign: 'right', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'nowrap' };
  const valColor = (v, strong) =>
    v == null ? 'var(--text-dim)'
    : strong ? (v >= 0 ? 'var(--green)' : 'var(--red)')
    : 'var(--text)';

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <div className="card-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
          Weekly P&amp;L
          <InfoTip text="Why route profit doesn't add up to total profit: a route carries its own flying costs and its share of its aircraft, and nothing else. Gates, staff, HQ, marketing, financing and tax sit below the line. This bridge reconciles the two, and it is checked to account for every dollar." />
        </div>
        {!two && <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>last-week actuals appear after your first full week</span>}
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: two ? 'minmax(0,1fr) auto auto' : 'minmax(0,1fr) auto',
        columnGap: 18, rowGap: 0, maxWidth: 560,
      }}>
        {/* Column headers */}
        <span />
        {two && <span style={{ ...colStyle, fontSize: 10, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '.06em', paddingBottom: 4 }}>Last Week</span>}
        <span style={{ ...colStyle, fontSize: 10, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '.06em', paddingBottom: 4 }}>This Week (proj.)</span>

        {rows.map((r, i) => {
          const strong = r.subtotal || r.total;
          const memo   = r.kind === 'memo';
          const rowPad = strong ? '6px 0' : r.detail ? '2px 0' : '4px 0';
          // The memo sits below the bottom line and must never be mistaken for a
          // cash cost: dashed rule, dimmed, italic, and no red/green treatment.
          const border = memo ? '1px dashed var(--border)' : strong ? '1px solid var(--border)' : 'none';
          const labelColor = memo ? 'var(--text-dim)'
            : (r.key === 'netResidual' || r.key === 'residual') ? 'var(--red)'
            : r.detail ? 'var(--text-dim)' : strong ? 'var(--text)' : 'var(--text-muted)';
          const cellColor = (v) => memo ? 'var(--text-dim)' : valColor(v, strong);
          const cellFont  = r.detail || memo ? 11 : strong ? 13 : 12;
          return [
            <span key={`l${i}`} data-pnl-row={r.key ?? `row${i}`} data-pnl-kind={r.kind ?? 'line'} style={{
              padding: rowPad, borderTop: border,
              paddingLeft: r.detail ? 16 : 0,
              fontSize: r.detail || memo ? 11 : 12.5,
              fontStyle: memo ? 'italic' : 'normal',
              fontWeight: strong ? 700 : r.detail || memo ? 400 : 500,
              color: labelColor,
              display: 'flex', alignItems: 'center', gap: 5,
            }}>
              {r.expandable ? (
                <button
                  onClick={() => setShowFixed(s => !s)}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', font: 'inherit', display: 'flex', alignItems: 'center', gap: 5 }}
                  title={showFixed ? 'Hide breakdown' : 'Show breakdown'}
                >
                  <span style={{ fontSize: 9, width: 10, display: 'inline-block' }}>{showFixed ? '▾' : '▸'}</span>
                  {r.label}
                </button>
              ) : r.label}
              {r.tip && !r.detail && <InfoTip text={r.tip} />}
            </span>,
            ...(two ? [
              <span key={`w${i}`} data-pnl-col="lw" data-pnl-row={r.key ?? `row${i}`}
                data-pnl-kind={r.kind ?? 'line'} data-pnl-exact={r.lw == null ? '' : String(r.lw)}
                style={{ ...colStyle, padding: rowPad, borderTop: border, fontWeight: strong ? 700 : 400, fontStyle: memo ? 'italic' : 'normal', fontSize: cellFont, color: cellColor(r.lw) }}>
                {signed(r.lw)}
              </span>,
            ] : []),
            <span key={`p${i}`} data-pnl-col="pj" data-pnl-row={r.key ?? `row${i}`}
              data-pnl-kind={r.kind ?? 'line'} data-pnl-exact={r.pj == null ? '' : String(r.pj)}
              title={r.pj == null ? r.pjNote : undefined}
              style={{ ...colStyle, padding: rowPad, borderTop: border, fontWeight: strong ? 700 : 400, fontStyle: memo ? 'italic' : 'normal', fontSize: cellFont, color: cellColor(r.pj) }}>
              {signed(r.pj)}
            </span>,
          ];
        })}
      </div>

      {/* Cost mix — the full weekly cost stack (variable + fixed), absorbed from
          the old standalone "Weekly Cost Breakdown" card. */}
      {costBreakdown && (
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
              Cost Mix {costBreakdown.fromReport ? '· last week' : '· projected'}
            </span>
            <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>{formatMoney(costBreakdown.total)} total</span>
          </div>
          <CostBreakdownChart breakdown={costBreakdown} />
        </div>
      )}
    </div>
  );
}

// ── Multi-line financial chart (enhanced) ────────────────────────────────────

function FinancialChart({ history, currentWeek }) {
  const [hover, setHover] = useState(null);
  const wrapRef = useRef(null);
  const [w, setW] = useState(900);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect?.width;
      if (cw) setW(Math.max(320, Math.round(cw)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const PAD_L = 58, PAD_R = 12, PAD_T = 10, PAD_B = 22;
  const W = w, H = 180;
  const dW = W - PAD_L - PAD_R;
  const dH = H - PAD_T - PAD_B;

  const n = history.length;
  if (n < 2) return null;

  // The three series must reconcile so the chart reads profit = revenue − cost.
  // Profit is the true after-tax cash delta, which folds in two things the raw
  // revenue/cost fields exclude: active-event demand swings (added to revenue)
  // and corporate tax (a cost). Fold them back in here so the lines add up.
  const revenues = history.map(h => (h.revenue ?? 0) + (h.eventDemandAdj ?? 0) - (h.strikeLoss ?? 0));
  const costs    = history.map(h => {
    const base = h.totalCost ?? ((h.leases ?? 0) + (h.maintenance ?? 0) + (h.fuel ?? 0) + (h.crew ?? 0) + (h.quality ?? 0) + (h.gates ?? 0));
    return (base ?? 0) + (h.corporateTax ?? 0);
  });
  const profits  = history.map(h => h.profit ?? 0);

  const allVals = [...revenues, ...costs, ...profits];
  const minV = Math.min(0, ...allVals);
  const maxV = Math.max(...allVals);
  const range = maxV - minV || 1;

  const py = v => PAD_T + dH - ((v - minV) / range) * dH;
  const px = i => PAD_L + (i / (n - 1)) * dW;

  const line = (arr, color, dash = '') => {
    const pts = arr.map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(' ');
    return (
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2"
        strokeLinejoin="round" strokeLinecap="round"
        strokeDasharray={dash} opacity=".9" />
    );
  };

  // Area fill under profit curve
  const profitAreaPts =
    profits.map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(' ');
  const profitArea = `M${px(0).toFixed(1)},${py(profits[0]).toFixed(1)} L${profitAreaPts} L${px(n-1).toFixed(1)},${(PAD_T + dH).toFixed(1)} L${px(0).toFixed(1)},${(PAD_T + dH).toFixed(1)} Z`;

  // Y-axis grid lines
  const gridCount = 4;
  const gridLines = Array.from({ length: gridCount + 1 }, (_, i) => {
    const v   = minV + (range * i / gridCount);
    const y   = py(v);
    const abs = Math.abs(v);
    const lbl = abs >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M`
              : abs >= 1_000     ? `${(v / 1_000).toFixed(0)}K`
              :                    `${v.toFixed(0)}`;
    return { y, v, lbl };
  });

  // X-axis labels — up to 6 evenly spaced, showing approx game week
  const startWeek = (currentWeek ?? n) - n + 1;
  const xStep = Math.max(1, Math.ceil(n / 6));
  const xLabels = [];
  for (let i = 0; i < n; i += xStep) {
    xLabels.push({ i, x: px(i), lbl: `W${startWeek + i}` });
  }

  const lastPct = profits[n - 1] > 0 && revenues[n - 1] > 0
    ? `${Math.round((profits[n - 1] / revenues[n - 1]) * 100)}% margin`
    : '';

  const hasEventWeeks = history.some(h => (h.events?.length ?? 0) > 0);

  // Map mouse x → nearest history index (viewBox coordinates).
  const handleMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const xPx = ((e.clientX - rect.left) / rect.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((xPx - PAD_L) / dW) * (n - 1)))));
  };

  return (
    <div style={{ position: 'relative' }} ref={wrapRef}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: H, display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        {/* Grid lines + y-axis labels */}
        {gridLines.map(({ y, v, lbl }, idx) => (
          <g key={idx}>
            <line
              x1={PAD_L} y1={y.toFixed(1)} x2={W - PAD_R} y2={y.toFixed(1)}
              stroke={v === 0 ? 'var(--border)' : 'var(--border-subtle)'}
              strokeWidth={v === 0 ? 1.2 : 0.7}
              strokeDasharray={v === 0 ? '' : '3 4'}
            />
            <text x={PAD_L - 5} y={(y + 4).toFixed(1)}
              textAnchor="end" fontSize="9" fill="var(--text-dim)"
              fontFamily="monospace">
              {lbl}
            </text>
          </g>
        ))}

        {/* X-axis labels */}
        {xLabels.map(({ x, lbl }) => (
          <text key={lbl} x={x.toFixed(1)} y={H - 6}
            textAnchor="middle" fontSize="9" fill="var(--text-dim)"
            fontFamily="monospace">
            {lbl}
          </text>
        ))}

        {/* Profit area fill */}
        <path d={profitArea} fill="#38d39f" opacity="0.07" />

        {/* Lines */}
        {line(revenues, '#3ea6ff')}
        {line(costs,    '#ff5d6c', '5 3')}
        {line(profits,  '#38d39f')}

        {/* World-event week markers */}
        {history.map((h, i) => (h.events?.length ?? 0) > 0 && (
          <circle key={`ev${i}`} cx={px(i).toFixed(1)} cy={PAD_T + 3} r="2.5"
            fill={h.events[0]?.color ?? 'var(--yellow)'} opacity=".9" />
        ))}

        {/* Hover guide + markers */}
        {hover != null && (
          <g pointerEvents="none">
            <line x1={px(hover).toFixed(1)} x2={px(hover).toFixed(1)} y1={PAD_T} y2={PAD_T + dH}
              stroke="var(--text-dim)" strokeWidth="0.8" strokeDasharray="2 3" />
            <circle cx={px(hover).toFixed(1)} cy={py(revenues[hover]).toFixed(1)} r="3" fill="#3ea6ff" />
            <circle cx={px(hover).toFixed(1)} cy={py(costs[hover]).toFixed(1)}    r="3" fill="#ff5d6c" />
            <circle cx={px(hover).toFixed(1)} cy={py(profits[hover]).toFixed(1)}  r="3" fill="#38d39f" />
          </g>
        )}

        {/* End dots */}
        <circle cx={px(n-1).toFixed(1)} cy={py(revenues[n-1]).toFixed(1)} r="3.5" fill="#3ea6ff" />
        <circle cx={px(n-1).toFixed(1)} cy={py(costs[n-1]).toFixed(1)}    r="3.5" fill="#ff5d6c" />
        <circle cx={px(n-1).toFixed(1)} cy={py(profits[n-1]).toFixed(1)}  r="3.5" fill="#38d39f" />
      </svg>

      {/* Hover tooltip */}
      {hover != null && (() => {
        const h = history[hover];
        const leftPct = (px(hover) / W) * 100;
        const flip = leftPct > 62;
        return (
          <div style={{
            position: 'absolute', top: 2, left: `${leftPct}%`,
            transform: flip ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)',
            background: 'var(--surface2)', border: '1px solid var(--border)',
            borderRadius: 6, padding: '6px 10px', fontSize: 11,
            pointerEvents: 'none', zIndex: 5, whiteSpace: 'nowrap',
            boxShadow: 'var(--shadow-sm)',
          }}>
            <div style={{ fontWeight: 700, marginBottom: 3, color: 'var(--text)' }}>
              {h.label ?? `W${h.week ?? hover + 1}`}
            </div>
            <div style={{ color: '#3ea6ff' }}>Revenue&nbsp; {formatMoney(revenues[hover])}</div>
            <div style={{ color: '#ff5d6c' }}>Costs&nbsp;&nbsp;&nbsp;&nbsp; {formatMoney(costs[hover])}</div>
            <div style={{ color: '#38d39f', fontWeight: 600 }}>Profit&nbsp;&nbsp;&nbsp; {(profits[hover] >= 0 ? '+' : '') + formatMoney(profits[hover])}</div>
            {(h.events?.length ?? 0) > 0 && (
              <div style={{ marginTop: 4, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                {h.events.map((ev, j) => (
                  <div key={ev.id ?? j} style={{ color: ev.color ?? 'var(--yellow)' }}>
                    {ev.icon ? `${ev.icon} ` : ''}{ev.name}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      <div style={{ display: 'flex', gap: 16, fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
        <span><span style={{ color: '#3ea6ff' }}>—</span> Revenue</span>
        <span><span style={{ color: '#ff5d6c' }}>- -</span> Costs</span>
        <span><span style={{ color: '#38d39f' }}>—</span> Profit</span>
        {hasEventWeeks && <span><span style={{ color: 'var(--yellow)' }}>●</span> world event</span>}
        {lastPct && <span style={{ marginLeft: 'auto', color: 'var(--green)' }}>{lastPct}</span>}
      </div>
    </div>
  );
}

// ── Cost breakdown stacked bar ────────────────────────────────────────────────

function CostBreakdownChart({ breakdown }) {
  const { fuel, crew, leases, maintenance, gates, service, overhead, growth, total, fromReport } = breakdown;
  if (total === 0) return null;

  const segments = [
    { label: 'Fuel',         value: fuel,        color: '#f0883e' },
    { label: 'Crew',         value: crew,        color: '#3ea6ff' },
    { label: 'Leases',       value: leases,      color: '#ff5d6c' },
    { label: 'Maintenance',  value: maintenance, color: '#a98bff' },
    { label: 'Gates & Fees', value: gates,       color: '#d2a679' },
    { label: 'Service',      value: service,     color: '#79c0ff' },
    { label: 'Overhead',     value: overhead,    color: '#93a4ba' },
    { label: 'Growth',       value: growth,      color: '#56d364' },
  ].filter(s => s.value > 0);

  return (
    <div>
      {/* Stacked bar */}
      <div style={{ display: 'flex', height: 22, borderRadius: 4, overflow: 'hidden', marginBottom: 10, gap: 1 }}>
        {segments.map(s => (
          <div
            key={s.label}
            style={{ width: `${(s.value / total) * 100}%`, background: s.color, flexShrink: 0, minWidth: 2 }}
            title={`${s.label}: ${formatMoney(s.value)} (${Math.round((s.value / total) * 100)}%)`}
          />
        ))}
      </div>
      {/* Legend */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 11 }}>
        {segments.map(s => (
          <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{ width: 8, height: 8, borderRadius: 2, background: s.color, flexShrink: 0 }} />
            <span style={{ color: 'var(--text-muted)' }}>{s.label}</span>
            <span style={{ color: 'var(--text-dim)', fontFamily: 'monospace' }}>
              {Math.round((s.value / total) * 100)}%
            </span>
            <span style={{ color: 'var(--text)' }}>{formatMoney(s.value)}</span>
          </div>
        ))}
      </div>
      {!fromReport && (
        <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 6 }}>
          Projected — gates, overhead &amp; growth costs will appear after week 1
        </div>
      )}
    </div>
  );
}

// ── Seasonality mini-chart inline in route table ──────────────────────────────
// Shows a 12-bar sparkline of relative demand per month for this specific route.

function SeasonalityBar({ route, week }) {
  // getSeasonalProfile returns [null, Jan, Feb, ..., Dec] (1-indexed)
  const profile     = getSeasonalProfile(route.origin, route.destination);
  const values      = profile.slice(1);  // [Jan..Dec], length 12
  const currentMonth = weekToGameDate(week).monthIndex - 1; // 0-indexed
  const currentVal  = values[currentMonth] ?? 1;
  const label       = currentVal >= 1.1 ? 'peak' : currentVal <= 0.85 ? 'off-peak' : '';
  return (
    <div style={{ display: 'flex', gap: 1.5, marginTop: 3, height: 14, alignItems: 'flex-end' }}>
      {values.map((v, i) => {
        const isCurrent = i === currentMonth;
        const h = Math.round(v * 10);
        return (
          <div key={i} style={{
            width: 5,
            height: h,
            borderRadius: 1,
            background: isCurrent ? 'var(--accent)' : v >= 1.1 ? 'var(--green)' : v <= 0.85 ? 'var(--red)' : 'var(--surface3)',
            opacity: isCurrent ? 1 : 0.65,
            flexShrink: 0,
          }} />
        );
      })}
      {label && (
        <span style={{ fontSize: 9, color: 'var(--text-dim)', marginLeft: 3, lineHeight: '14px' }}>
          {label}
        </span>
      )}
    </div>
  );
}
