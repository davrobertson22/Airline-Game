import { useState, useMemo } from 'react';
import { useGame } from '../store/GameContext.jsx';
import { getAirport } from '../data/airports.js';
import AirportLink from './AirportLink.jsx';
import { referencePrice, formatMoney, formatPercent, SLOTS_PER_GATE, isRouteActive, weekToGameDate, routeQualityBreakdown } from '../utils/simulation.js';
// The projected-share row asks the demand model itself — never a hand-rolled
// ratio (models/pairShare.js is the single source of truth for share previews).
import { pairMarketShare } from '../models/pairShare.js';
import { rivalIndexFor, rivalOneStopOffersFor, rivalsOn, RIVAL_CONN_PREFIX } from '../models/network.js';
import { awarenessDemandMultiplier, AWARENESS_PARITY } from '../data/overhead.js';
import { ARCHETYPES, FIRE_SALE_PREMIUM, ACQUISITION_PREMIUM, acquisitionQuote, acquisitionPrice } from '../models/competitorAI.js';
import { getAlliance, effectiveAllianceId } from '../data/alliances.js';
import { getAircraftType } from '../data/aircraft.js';
import AirlineLogo from './AirlineLogo.jsx';
import { carrierLogo } from '../utils/logoBranding.js';
import { worldAirlineCodes } from '../models/departureBoard.js';
import { Glyph, GlyphLabel } from './Icons.jsx';
import { buyoutNudgeToast } from '../utils/headwinds.js';
import { exportRivalSet } from '../models/rivalSets.js';
import { acquisitionSlotDenial, groupBrands, unlockedSlots } from '../models/brands.js';
import { metroPairKeyOf } from '../data/metros.js';
import { groupLots, LIQUIDATION_WEEKS } from '../models/liquidation.js';


import { fmtT } from '../utils/units.js';
// ─── Helpers ──────────────────────────────────────────────────────────────────

const TIER_META = {
  budget:  { label: 'Budget',  color: 'var(--yellow)' },
  legacy:  { label: 'Legacy',  color: 'var(--accent)'  },
  premium: { label: 'Premium', color: '#a78bfa'         },
};

/** Seats on the aircraft flying a route (null when the tail can't be resolved). */
function seatsOfRoute(route, fleet) {
  const aircraft = fleet.find(a => a.id === route.aircraftId);
  if (!aircraft) return null;
  return getAircraftType(aircraft.typeId)?.seats ?? null;
}

/** Build routeKey → *aggregated* player presence on that city pair.
 *
 *  A city pair routinely carries several route objects: the reducer only merges
 *  routes that share BOTH the same aircraft and the same season window, so two
 *  aircraft on JFK–LAX are two rows, as is one aircraft with a summer and a
 *  winter schedule. Every player-vs-competitor comparison has to fold those
 *  together — otherwise whichever row happened to be written last was the only
 *  one shown and your own frequency/seats were silently undercounted.
 *
 *  Seasonal rows dormant this month are excluded (they aren't flying now); if
 *  every row on a pair is dormant we still keep the pair, using all of its rows,
 *  so the route doesn't vanish from the contested list mid-off-season.
 *
 *  The returned object keeps the shape of a route (so existing consumers can
 *  read .origin/.destination/.ticketPrice/.weeklyFrequency) with:
 *    legs         — every route object on the pair that this aggregate covers
 *    weeklyFrequency — Σ frequency
 *    seatsPerWeek — Σ seats(tail) × frequency  (null if no tail resolvable)
 *    ticketPrice  — frequency-weighted average fare
 */
export function buildPlayerPairMap(routes = [], fleet = [], month = null) {
  const byPair = {};
  for (const r of routes) {
    const key = [r.origin, r.destination].sort().join('-');
    (byPair[key] ??= []).push(r);
  }

  const map = {};
  for (const [key, all] of Object.entries(byPair)) {
    const active = month == null ? all : all.filter(r => isRouteActive(r, month));
    const legs = active.length > 0 ? active : all;

    let freq = 0, fareFreq = 0, seatsWk = null;
    for (const leg of legs) {
      const f = leg.weeklyFrequency ?? 0;
      freq += f;
      fareFreq += (leg.ticketPrice ?? 0) * f;
      const seats = seatsOfRoute(leg, fleet);
      if (seats != null) seatsWk = (seatsWk ?? 0) + seats * f;
    }

    // Representative row = the one carrying the most seats (falls back to the
    // first) — used for any single-aircraft detail the UI still shows.
    const primary = legs.reduce((best, leg) => {
      const s = (seatsOfRoute(leg, fleet) ?? 0) * (leg.weeklyFrequency ?? 0);
      const bs = (seatsOfRoute(best, fleet) ?? 0) * (best.weeklyFrequency ?? 0);
      return s > bs ? leg : best;
    }, legs[0]);

    map[key] = {
      ...primary,
      legs,
      weeklyFrequency: freq,
      seatsPerWeek: seatsWk,
      ticketPrice: freq > 0 ? Math.round(fareFreq / freq) : (primary.ticketPrice ?? 0),
    };
  }
  return map;
}

/** Player quality on a pair — the engine's own per-route figure
 *  (routeQualityBreakdown().total), the number Route Details shows and the
 *  weekly tick scores the offer with. It stacks ground handling, cabin space,
 *  catering, ancillaries and the hub bonus on top of the on-time / cabin /
 *  age / rating core; rebuilding only that core here showed players a raw
 *  subtotal (Discord, 2026-09-21: 63 on Rivals vs 100 on Route Details).
 *
 *  Several aircraft on the pair are pooled exactly as
 *  buildPlayerPairOffer pools it for the share fight (plain mean of each
 *  route's engine total), so the card and the tick cannot disagree. */
function playerPairQuality(agg, fleet, state) {
  const legs = agg?.legs ?? (agg ? [agg] : []);
  let sum = 0, n = 0;
  for (const leg of legs) {
    const aircraft = fleet.find(a => a.id === leg.aircraftId);
    const total = aircraft ? routeQualityBreakdown(leg, aircraft, state)?.total : null;
    if (total == null) continue;
    sum += total; n++;
  }
  return n === 0 ? null : Math.round(sum / n);
}

// ─── Root component ───────────────────────────────────────────────────────────

export default function Competition() {
  const { state, dispatch } = useGame();
  const { competitors = [], routes, fleet, financialHistory = [] } = state;
  const [expandedCarrier, setExpandedCarrier] = useState(null);
  const [acquireTarget, setAcquireTarget] = useState(null); // competitor object pending confirmation

  // routeKey → the player's TOTAL presence on that pair (all aircraft, all
  // schedules folded together — see buildPlayerPairMap).
  const playerRouteMap = buildPlayerPairMap(routes, fleet, weekToGameDate(state.week).monthIndex);
  // Metro lanes your freighters fly — a rival freight lane on one is contested.
  const playerCargoLanes = useMemo(
    () => new Set((state.cargoRoutes ?? []).map(r => metroPairKeyOf(r.origin, r.destination))),
    [state.cargoRoutes]);

  // Routes where at least one competitor overlaps with the player
  // A pair is contested by a rival NONSTOP or by a rival ONE-STOP over its hub
  // (HUB_CONNECTIVITY_PLAN.md Phase 1b) — a player losing JFK–AMS to Rhine
  // Air via Frankfurt has to be able to see it here.
  const rivalIdx = rivalIndexFor(state);
  const contestedKeys = Object.keys(playerRouteMap).filter(k => {
    if (competitors.some(c => k in c.routes)) return true;
    if (!rivalsOn(rivalIdx)) return false;
    const [o, d] = k.split('-');
    return rivalOneStopOffersFor(rivalIdx, { origin: o, destination: d }).length > 0;
  });

  // Prior week profit for player
  const playerLastWeek = financialHistory.length > 0
    ? financialHistory[financialHistory.length - 1].profit ?? null
    : null;

  return (
    <div>
      {/* ── Acquisition confirmation modal ────────────────────────────────── */}
      {acquireTarget && (
        <AcquisitionModal
          target={acquireTarget}
          playerCash={state.cash}
          onConfirm={(asSubsidiary) => {
            dispatch({ type: 'ACQUIRE_COMPETITOR', competitorId: acquireTarget.id, ...(asSubsidiary ? { asSubsidiary: true } : {}) });
            // First buyout in this browser: point at Headwinds (see utils/headwinds.js).
            let storage = null;
            try { storage = window.localStorage; } catch { /* private mode */ }
            const nudge = buyoutNudgeToast({ rivalsBefore: competitors.length, storage });
            if (nudge) dispatch({ type: 'PUSH_TOAST', toast: nudge });
            setAcquireTarget(null);
          }}
          onCancel={() => setAcquireTarget(null)}
        />
      )}

      {/* ── Leaderboard ───────────────────────────────────────────────────── */}
      <Leaderboard
        competitors={competitors}
        playerLastWeek={playerLastWeek}
        playerName={state.airlineName}
        playerLogoId={state.logoId}
        playerHub={state.hub}
        playerCash={state.cash}
        playerMarketCap={state.marketCap ?? null}
        playerSharePrice={state.sharePrice ?? null}
      />

      {/* ── Liquidation sale (models/liquidation.js) ──────────────────────── */}
      <LiquidationSale
        lots={state.liquidationLots}
        absWeek={((state.year ?? 1) - 1) * 52 + (state.week ?? 1)}
        cash={state.cash}
        onBuy={(lotId) => dispatch({ type: 'BUY_LIQUIDATION_AIRCRAFT', lotId })}
      />

      {/* ── Contested routes ──────────────────────────────────────────────── */}
      <SectionHeader><Glyph e="⚔" /> Contested Routes</SectionHeader>
      {contestedKeys.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 24px' }}>
          No contested routes yet. Open a route a competitor also flies to see the head-to-head.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
          {contestedKeys.map(key => (
            <ContestedRouteRow
              key={key}
              routeKey={key}
              playerRoute={playerRouteMap[key]}
              competitors={competitors.filter(c => key in c.routes)}
              fleet={fleet}
            />
          ))}
        </div>
      )}

      {/* ── Full competitor networks ──────────────────────────────────────── */}
      <SectionHeader>Competitor Networks</SectionHeader>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {competitors.map(c => (
          <NetworkPanel
            key={c.id}
            carrier={c}
            playerRouteMap={playerRouteMap}
            playerCargoLanes={playerCargoLanes}
            playerCash={state.cash}
            expanded={expandedCarrier === c.id}
            onToggle={() => setExpandedCarrier(p => p === c.id ? null : c.id)}
            onAcquire={() => setAcquireTarget(c)}
          />
        ))}
      </div>

      <RivalSetShare state={state} />
    </div>
  );
}

// ─── Liquidation sale (models/liquidation.js) ────────────────────────────────
// A closed rival's aircraft, on sale for a few weeks at book value and
// delivered the moment they are bought. Renders nothing when nothing is listed.
export function LiquidationSale({ lots, absWeek, cash, onBuy }) {
  const rows = groupLots(lots, absWeek);
  if (rows.length === 0) return null;
  const cell = { padding: '6px 10px', fontSize: 13, textAlign: 'left', whiteSpace: 'nowrap' };
  const head = { ...cell, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' };
  return (
    <>
      <SectionHeader><Glyph e="🏷️" /> Liquidation sale</SectionHeader>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 8px', lineHeight: 1.5 }}>
        Aircraft from airlines that have closed. Each is sold at its book value, owned outright and
        delivered straight away — no order queue. A sale runs for {LIQUIDATION_WEEKS} weeks.
      </div>
      <div style={{ overflowX: 'auto', marginBottom: 24 }}>
        <table className="m-cards" style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={head}>From</th>
              <th style={head}>Aircraft</th>
              <th style={head}>Age</th>
              <th style={head}>Seats</th>
              <th style={head}>Left</th>
              <th style={head}>Closes in</th>
              <th style={{ ...head, textAlign: 'right' }}>Price each</th>
              <th style={head} />
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const type = getAircraftType(r.typeId);
              const short = cash < r.price;
              return (
                <tr key={r.key} className="m-row" style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="m-stat m-wide" data-label="From" style={cell}>{r.airlineName}</td>
                  <td className="m-head" style={cell}>{type?.name ?? r.typeId}</td>
                  <td className="m-stat" data-label="Age" style={cell}>{r.ageYears < 1 ? 'Under a year' : `${r.ageYears} yr`}</td>
                  <td className="m-stat" data-label="Seats" style={cell}>{type?.seats ?? '—'}</td>
                  <td className="m-stat" data-label="Left" style={cell}>{r.count}</td>
                  <td className="m-stat" data-label="Closes in" style={cell}>{r.weeksLeft} wk</td>
                  <td className="m-stat" data-label="Price each" style={{ ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatMoney(r.price)}</td>
                  <td className="m-act" style={{ ...cell, textAlign: 'right' }}>
                    <button type="button" className="btn" disabled={short}
                      title={short ? `You need ${formatMoney(r.price - cash)} more` : 'Joins your fleet now, idle'}
                      onClick={() => onBuy(r.lotId)}>
                      Buy one
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ─── Share this field (models/rivalSets.js) ──────────────────────────────────
// Copies the rivals flying now, plus any a custom set has still to found, as a
// rival set someone can paste into a new game's setup screen.
export function RivalSetShare({ state }) {
  const [open, setOpen]     = useState(false);
  const [copied, setCopied] = useState(false);
  const entrants = state.rivalEntrants ?? [];
  const text = useMemo(() => exportRivalSet({
    competitors: state.competitors ?? [], entrants,
    name: state.rivalSetName ?? `${state.airlineName || 'My'} game rivals`,
    startYear: state.startYear ?? null,
  }), [state.competitors, entrants, state.rivalSetName, state.airlineName, state.startYear]); // eslint-disable-line react-hooks/exhaustive-deps
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { setOpen(true); }   // no clipboard access: show the text to copy by hand
  }
  return (
    <>
      <SectionHeader>Share this field</SectionHeader>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 8px', lineHeight: 1.5 }}>
        Copy these rivals as a rival set{entrants.length > 0 ? `, with the ${entrants.length} airline${entrants.length === 1 ? '' : 's'} your set has still to found` : ''}.
        Anyone can paste it into <strong>Rivals → Custom set</strong> when they start a new game.
        {state.rivalSetName && <> This game was started with <strong>{state.rivalSetName}</strong>.</>}
      </div>
      {entrants.length > 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
          <Glyph e="🕰" /> Still to be founded: {entrants.slice(0, 8).map(r => `${r.name} (${r.founded})`).join(', ')}{entrants.length > 8 ? `, and ${entrants.length - 8} more` : ''}.
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginBottom: open ? 8 : 24 }}>
        <button type="button" className="btn" onClick={copy}>{copied ? '✓ Copied' : 'Copy rival set'}</button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'} text</button>
      </div>
      {open && (
        <textarea readOnly value={text} rows={10} aria-label="Rival set to copy"
          onFocus={e => e.target.select()}
          style={{ width: '100%', boxSizing: 'border-box', marginBottom: 24, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11.5 }} />
      )}
    </>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Leaderboard({ competitors, playerLastWeek, playerName, playerLogoId, playerHub, playerCash,
                        playerMarketCap, playerSharePrice }) {
  const { state } = useGame();
  // Build unified list with player + competitors
  const entries = [
    {
      id:          '__player__',
      name:        playerName,
      logoId:      playerLogoId,
      hub:         playerHub,
      cash:        playerCash,
      tier:        null,
      weeklyProfit: playerLastWeek,
      marketCap:   playerMarketCap,
      sharePrice:  playerSharePrice,
      isPlayer:    true,
    },
    ...competitors.map(c => ({
      id:          c.id,
      name:        c.name,
      logoId:      c.logoId,
      hub:         c.homeHub,
      cash:        c.cash ?? null,
      tier:        c.tier,
      weeklyProfit: c.weeklyStats?.weeklyProfit ?? null,
      marketCap:   c.marketCap ?? null,
      sharePrice:  c.sharePrice ?? null,
      isPlayer:    false,
    })),
  ];

  const hasMarketCapData = entries.some(e => e.marketCap !== null);

  // Sort by market cap descending; fall back to weekly profit; nulls last
  const sorted = [...entries].sort((a, b) => {
    const aVal = a.marketCap ?? a.weeklyProfit ?? null;
    const bVal = b.marketCap ?? b.weeklyProfit ?? null;
    if (aVal === null && bVal === null) return 0;
    if (aVal === null) return 1;
    if (bVal === null) return -1;
    return bVal - aVal;
  });

  const maxMarketCap = Math.max(...sorted.map(e => e.marketCap ?? 0), 1);

  return (
    <div style={{ marginBottom: 28 }}>
      <SectionHeader><Glyph e="🏆" /> Industry Leaderboard · Market Capitalisation</SectionHeader>

      {!hasMarketCapData && (
        <div className="empty-state" style={{ marginBottom: 8 }}>
          <div className="empty-state-icon"><Glyph e="📊" /></div>
          <div className="empty-state-text">Advance a few weeks to populate the leaderboard</div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {sorted.map((entry, idx) => {
          const profit = entry.weeklyProfit;
          const isPositive = profit !== null && profit >= 0;
          const profitColor = profit === null ? 'var(--text-muted)' : isPositive ? 'var(--green)' : '#f87171';
          const mcap = entry.marketCap;
          const barWidth = mcap !== null ? (mcap / maxMarketCap) * 100 : 0;
          const tier = entry.tier ? TIER_META[entry.tier] : null;
          const rankBadge = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;

          return (
            <div
              key={entry.id}
              className="card"
              style={{
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                border: entry.isPlayer ? '1px solid rgba(59,130,246,0.4)' : undefined,
                background: entry.isPlayer ? 'rgba(59,130,246,0.06)' : undefined,
              }}
            >
              {/* Rank */}
              <div style={{ width: 28, display: 'flex', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: idx < 3 ? ['#e0b341', '#b8bcc4', '#c8853f'][idx] : 'var(--text-muted)', flexShrink: 0 }}>
                <Glyph e={rankBadge} size={idx < 3 ? 18 : 13} />
              </div>

              {/* Logo */}
              <AirlineLogo {...carrierLogo(state, entry)} size={32} />

              {/* Name + hub */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 14 }}>{entry.name}</span>
                  {entry.isPlayer && (
                    <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 99, background: 'rgba(59,130,246,0.2)', color: '#60a5fa', fontWeight: 700 }}>
                      YOU
                    </span>
                  )}
                  {tier && (
                    <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 99, background: 'var(--surface2)', color: tier.color, fontWeight: 600 }}>
                      {tier.label}
                    </span>
                  )}
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    <AirportLink code={entry.hub} style={{ color: 'var(--text-muted)' }} />
                  </span>
                </div>

                {/* Market cap bar */}
                <div style={{ marginTop: 5, height: 4, background: 'var(--surface2)', borderRadius: 2, overflow: 'hidden' }}>
                  <div style={{
                    height: '100%',
                    width: `${barWidth}%`,
                    background: entry.isPlayer ? '#60a5fa' : 'var(--accent)',
                    borderRadius: 2,
                    transition: 'width 0.4s ease',
                  }} />
                </div>
              </div>

              {/* Market cap + share price */}
              <div style={{ textAlign: 'right', flexShrink: 0, minWidth: 110 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>
                  {mcap !== null ? formatMoney(mcap) : '–'}
                </div>
                <div style={{ fontSize: 11, color: profitColor, marginTop: 1 }}>
                  {entry.sharePrice !== null
                    ? `$${entry.sharePrice.toFixed(2)}/share`
                    : profit !== null
                      ? `${isPositive ? '+' : ''}${formatMoney(profit)}/wk`
                      : 'market cap'}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SectionHeader({ children }) {
  return (
    <div style={{
      fontWeight: 700, fontSize: 13, marginBottom: 10,
      color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em',
    }}>
      {children}
    </div>
  );
}

function CompetitorCard({ carrier, playerRouteMap }) {
  const { state } = useGame();
  const code = worldAirlineCodes(state)[carrier.id ?? carrier.name];
  const tier        = TIER_META[carrier.tier] ?? { label: carrier.tier, color: 'var(--text-muted)' };
  const totalRoutes  = Object.keys(carrier.routes).length;
  const sharedRoutes = Object.keys(carrier.routes).filter(k => k in playerRouteMap).length;
  const s           = carrier.weeklyStats;

  return (
    <div className="card" style={{ padding: '14px 16px' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <AirlineLogo {...carrierLogo(state, carrier)} size={36} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.2 }}>
            {carrier.name}
            {code && <span title="Airline code" style={{ marginLeft: 6, fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{code}</span>}
          </div>
          <span style={{
            fontSize: 10, padding: '1px 7px', borderRadius: 99,
            background: 'var(--surface2)', color: tier.color, fontWeight: 600,
          }}>
            {tier.label}
          </span>
        </div>
      </div>

      {/* Identity row */}
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
        Hub: <AirportLink code={carrier.homeHub} style={{ fontWeight: 700, color: 'var(--text)' }} />
        <span style={{ marginLeft: 12 }}>
          Quality: <strong style={{ color: qualityColor(carrier.baseQualityScore) }}>{carrier.baseQualityScore}/100</strong>
        </span>
      </div>

      {/* Weekly stats — show once first tick has run */}
      {s ? (
        <>
          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr',
            gap: '6px 16px', fontSize: 12, marginBottom: 10,
          }}>
            <StatLine label="Weekly profit" value={formatMoney(s.weeklyProfit)}
              color={s.weeklyProfit >= 0 ? 'var(--green)' : '#f87171'}
              prefix={s.weeklyProfit >= 0 ? '+' : ''} />
            <StatLine label="Weekly revenue" value={formatMoney(s.weeklyRevenue)} />
            <StatLine label="Weekly flights" value={s.weeklyFlights.toLocaleString()} />
            <StatLine label="Weekly pax" value={s.weeklyPax.toLocaleString()} />
          </div>

          {/* Cash */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '7px 10px', background: 'var(--surface2)', borderRadius: 6, fontSize: 12,
          }}>
            <span style={{ color: 'var(--text-muted)' }}>Cash balance</span>
            <strong style={{ color: carrier.cash >= 0 ? 'var(--text)' : '#f87171' }}>
              {formatMoney(carrier.cash ?? 0)}
            </strong>
          </div>
        </>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
          Advance one week to see financials
        </div>
      )}

      {/* Routes summary */}
      <div style={{ display: 'flex', gap: 12, fontSize: 12, marginTop: 8, color: 'var(--text-muted)' }}>
        <span>{totalRoutes} routes</span>
        {sharedRoutes > 0 && (
          <span style={{ color: 'var(--yellow)', fontWeight: 600 }}><Glyph e="⚔" /> {sharedRoutes} shared</span>
        )}
      </div>
    </div>
  );
}

function StatLine({ label, value, color, prefix = '' }) {
  return (
    <div>
      <div style={{ color: 'var(--text-muted)', marginBottom: 1 }}>{label}</div>
      <div style={{ fontWeight: 700, color: color ?? 'var(--text)' }}>{prefix}{value}</div>
    </div>
  );
}

export function ContestedRouteRow({ routeKey, playerRoute, competitors, fleet }) {
  const { state } = useGame();
  const [a, b] = routeKey.split('-');
  const oAirport = getAirport(a);
  const dAirport = getAirport(b);
  const refP = referencePrice(a, b);
  // playerRoute is a pair AGGREGATE (all your aircraft on this city pair).
  const pQual = playerPairQuality(playerRoute, fleet, state);
  const pLegs = playerRoute.legs ?? [playerRoute];

  // Projected share — the demand model's split for this pair, from the same
  // pairMarketShare the weekly tick agrees with. It sees what the comparison
  // rows below structurally CANNOT: brand awareness/reputation, marketing,
  // connectivity, cabin mix and capacity caps. Without it a player who wins
  // every visible row can lose the pair and reads the game as broken
  // (Discord, 2026-09-02: $140/q92 vs $184/q82 and still half-empty — the
  // missing input was awareness, which no cell on this card displayed).
  const shareInfo = useMemo(() => {
    try { return pairMarketShare(state, a, b); }
    catch { return null; }   // a malformed entry must never take down the page
  }, [state, a, b]);
  // Rival share by airline id. Summed, not assigned: on a pooled metro lane one
  // airline can bring several offers (JFK and EWR are different products), and
  // its column should carry the airline's whole slice.
  const rivalShares = useMemo(() => {
    const map = {};
    if (!shareInfo || !(shareInfo.totalPax > 0)) return map;
    shareInfo.offers.forEach((o, i) => {
      if (o.airlineId && o.airlineId !== 'player') {
        map[o.airlineId] = (map[o.airlineId] ?? 0)
          + (shareInfo.results[i]?.totalPax ?? 0) / shareInfo.totalPax;
      }
    });
    return map;
  }, [shareInfo]);

  // Rival ONE-STOP routings on this pair — one column each, named "Rival via
  // HUB". Read straight off the share fight's offers, so the column exists
  // exactly when the tick sells that itinerary against you.
  const viaRoutings = useMemo(() => {
    if (!shareInfo) return [];
    return shareInfo.offers
      .map((o, i) => ({ o, r: shareInfo.results[i] }))
      .filter(({ o }) => String(o.airlineId).startsWith(RIVAL_CONN_PREFIX) && o.via)
      .map(({ o, r }) => ({
        id: o.airlineId, name: o.via.name ?? o.via.competitorId, hub: o.via.hub, tier: o.via.tier,
        price: o.economyPrice, quality: o.qualityScore, freq: o.weeklyFrequency,
        seats: o.totalSeats ?? ((o.economySeats ?? 0) + (o.businessSeats ?? 0)),
        share: shareInfo.totalPax > 0 ? (r?.totalPax ?? 0) / shareInfo.totalPax : null,
      }));
  }, [shareInfo]);

  const cols = 1 + competitors.length + viaRoutings.length; // you + nonstop rivals + rival one-stops

  return (
    <div className="card" style={{ padding: '12px 14px' }}>
      {/* Route header */}
      <div style={{ marginBottom: 10 }}>
        <span style={{ fontWeight: 700, fontSize: 15 }}><AirportLink code={a} /> → <AirportLink code={b} /></span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 10 }}>
          {oAirport?.city} – {dAirport?.city}
        </span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>
          · ref ${refP}
        </span>
        {pLegs.length > 1 && (
          <span
            style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}
            title="Your figures below combine every aircraft you fly on this pair"
          >
            · your {pLegs.length} aircraft combined
          </span>
        )}
      </div>

      {/* Comparison grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: `140px repeat(${cols}, 1fr)`,
        fontSize: 12,
        gap: 0,
      }}>
        {/* Column headers */}
        <div />
        <ColHeader isPlayer>You</ColHeader>
        {competitors.map(c => {
          const via = c.routes[routeKey]?.via;
          return (
            <ColHeader key={c.id}>
              {via
                ? <span title={`${c.name} flies this pair through a refuelling stop at ${via} — passengers stay on board, but the stop costs it trip time against a nonstop.`}>
                    {c.name}<span style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)' }}>stops at {via}</span>
                  </span>
                : c.name}
            </ColHeader>
          );
        })}
        {viaRoutings.map(v => (
          <ColHeader key={v.id}>
            <span title={`${v.name} sells this pair as a connection over its ${v.hub} hub — one itinerary, two of its flights. This column is that itinerary, not a nonstop.`}>
              {v.name}<span style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--purple)' }}>via {v.hub}</span>
            </span>
          </ColHeader>
        ))}

        {/* Price */}
        <RowLabel>Price (economy)</RowLabel>
        <PriceCell price={playerRoute.ticketPrice} refP={refP} isPlayer />
        {competitors.map(c => {
          const price = Math.round(refP * c.routes[routeKey].priceMultiplier);
          return <PriceCell key={c.id} price={price} refP={refP} />;
        })}
        {viaRoutings.map(v => <PriceCell key={v.id} price={v.price} refP={refP} />)}

        {/* Quality */}
        <RowLabel>Quality score</RowLabel>
        <QualityCell score={pQual} isPlayer />
        {competitors.map(c => <QualityCell key={c.id} score={c.baseQualityScore} />)}
        {viaRoutings.map(v => <QualityCell key={v.id} score={v.quality} />)}

        {/* Frequency — summed across every aircraft you fly on the pair */}
        <RowLabel>Flights / week</RowLabel>
        <FreqCell freq={playerRoute.weeklyFrequency} isPlayer />
        {competitors.map(c => (
          <FreqCell key={c.id} freq={c.routes[routeKey].frequency} />
        ))}
        {viaRoutings.map(v => (
          <div key={v.id} style={{ padding: '7px 8px', textAlign: 'center' }} title="The thinner of the two legs — a connection can only run as often as its weaker flight">
            {v.freq}×
          </div>
        ))}

        {/* Seats/week — total weekly capacity, not one aircraft's */}
        <RowLabel>Seats / week</RowLabel>
        <div style={{ padding: '7px 8px', textAlign: 'center', color: 'var(--text-muted)' }}>
          {playerRoute.seatsPerWeek != null ? playerRoute.seatsPerWeek.toLocaleString() : '–'}
        </div>
        {competitors.map(c => {
          const cfg = c.routes[routeKey];
          const seats = cfg.seats ?? (cfg.aircraftType ? getAircraftType(cfg.aircraftType)?.seats ?? null : null);
          return (
            <div key={c.id} style={{ padding: '7px 8px', textAlign: 'center', color: 'var(--text-muted)' }}>
              {seats != null ? (seats * (cfg.frequency ?? 0)).toLocaleString() : '–'}
            </div>
          );
        })}
        {viaRoutings.map(v => (
          <div key={v.id} style={{ padding: '7px 8px', textAlign: 'center', color: 'var(--text-muted)' }}
            title="Seats the rival protects for connecting passengers on this itinerary — a fraction of the thinner leg, by hub tier">
            {v.seats.toLocaleString()}
          </div>
        ))}
        {/* Projected share — the model's answer, not a departure count */}
        {shareInfo?.playerShare != null && shareInfo.totalPax > 0 && (<>
          <RowLabel>
            <span title="How this week's passengers split between the carriers on this pair, according to the demand model that books them — including brand awareness, reputation, marketing, connectivity and cabin mix, not just the rows above.">
              Projected share
            </span>
          </RowLabel>
          <ShareCell share={shareInfo.playerShare} isPlayer />
          {competitors.map(c => <ShareCell key={c.id} share={rivalShares[c.id] ?? null} />)}
          {viaRoutings.map(v => <ShareCell key={v.id} share={v.share} />)}
        </>)}
      </div>

      {/* Hints */}
      <CompetitiveHints
        playerRoute={playerRoute}
        playerQual={pQual}
        competitors={competitors}
        routeKey={routeKey}
        refP={refP}
        shareInfo={shareInfo}
        awareness={state.awareness ?? 5}
        viaRoutings={viaRoutings}
      />
    </div>
  );
}

function ColHeader({ children, isPlayer }) {
  return (
    <div style={{
      padding: '4px 8px',
      background: isPlayer ? 'rgba(59,130,246,0.12)' : 'var(--surface2)',
      textAlign: 'center',
      fontWeight: 600,
      borderRadius: 4,
      margin: '0 2px 2px',
    }}>
      {children}
    </div>
  );
}

function RowLabel({ children }) {
  return (
    <div style={{ padding: '7px 0', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
      {children}
    </div>
  );
}

function PriceCell({ price, refP, isPlayer }) {
  const ratio = price / refP;
  const color = ratio < 0.95 ? 'var(--green)' : ratio > 1.20 ? '#f87171' : 'var(--text)';
  return (
    <div style={{ padding: '7px 8px', textAlign: 'center' }}>
      <span style={{ fontWeight: 700, color }}>${price}</span>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 3 }}>
        ({Math.round(ratio * 100)}%)
      </span>
    </div>
  );
}

function QualityCell({ score }) {
  if (score == null) return (
    <div style={{ padding: '7px 8px', textAlign: 'center', color: 'var(--text-muted)' }}>–</div>
  );
  const color = qualityColor(score);
  return (
    <div style={{ padding: '7px 8px', textAlign: 'center' }}>
      <span style={{ fontWeight: 700, color }}>{score}</span>
      <div style={{ height: 3, background: 'var(--surface2)', borderRadius: 2, marginTop: 3, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${score}%`, background: color, borderRadius: 2, transition: 'width 0.3s' }} />
      </div>
    </div>
  );
}

function FreqCell({ freq }) {
  return (
    <div style={{ padding: '7px 8px', textAlign: 'center' }}>
      {freq}×
    </div>
  );
}

/** One cell of the projected-share row. `data-share` carries the rounded figure
 *  so the SSR agreement test can read exactly what the player was shown. */
function ShareCell({ share, isPlayer }) {
  if (share == null) return (
    <div style={{ padding: '7px 8px', textAlign: 'center', color: 'var(--text-muted)' }}>–</div>
  );
  const pct = Math.round(share * 100);
  return (
    <div data-share={pct} data-carrier={isPlayer ? 'player' : 'rival'} style={{ padding: '7px 8px', textAlign: 'center' }}>
      <span style={{ fontWeight: 700, color: isPlayer ? 'var(--accent)' : 'var(--text)' }}>{pct}%</span>
      <div style={{ height: 3, background: 'var(--surface2)', borderRadius: 2, marginTop: 3, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: isPlayer ? 'var(--accent)' : 'var(--text-muted)', borderRadius: 2 }} />
      </div>
    </div>
  );
}

function CompetitiveHints({ playerRoute, playerQual, competitors, routeKey, refP, shareInfo, awareness, viaRoutings = [] }) {
  const hints = [];

  // Rival one-stops — the column a player is least likely to expect. Name the
  // routing and what it costs, so a lost pair is never blamed on the fare alone.
  for (const v of viaRoutings) {
    if (v.share == null || v.share < 0.08) continue;
    const cheaper = playerRoute.ticketPrice > v.price;
    hints.push({ type: 'warn', text: `${v.name}'s connection over ${v.hub} takes ~${Math.round(v.share * 100)}% of this pair — you're competing with their hub, not a nonstop. Their itinerary sells at $${v.price}${cheaper ? ` against your $${playerRoute.ticketPrice}` : ''}; a connection is penalised for the stop, so you win it on fare, frequency and quality.` });
  }

  for (const c of competitors) {
    const compPrice = Math.round(refP * c.routes[routeKey].priceMultiplier);
    const priceDiff = playerRoute.ticketPrice - compPrice;
    const qualDiff  = (playerQual ?? 0) - c.baseQualityScore;

    if (priceDiff > compPrice * 0.12)
      hints.push({ type: 'warn', text: `Your price is ${Math.round(priceDiff / refP * 100)}% above ${c.name}'s · you may be losing price-sensitive passengers.` });

    if (qualDiff < -20)
      hints.push({ type: 'info', text: `${c.name} has a ${Math.abs(qualDiff)}-point quality advantage. Consider upgrading seat or service quality in Fleet.` });

    if (priceDiff < -compPrice * 0.12 && qualDiff > 15)
      hints.push({ type: 'good', text: `You lead ${c.name} on both price and quality, strong position.` });
  }

  // Brand awareness — the biggest input the comparison grid cannot show. Below
  // parity, part of the market simply never considers you, whatever your price
  // or quality (awarenessDemandMultiplier: awareness 5 reaches ~45% of demand).
  if (awareness != null && awareness < AWARENESS_PARITY - 15) {
    const reach = Math.round(awarenessDemandMultiplier(awareness) * 100);
    hints.push({ type: 'warn', text: `Brand awareness is ${Math.round(awareness)}/100 — only ~${reach}% of this market considers flying with you at all, whatever your price or quality. Brand marketing builds awareness (parity at ${AWARENESS_PARITY}).` });
  }

  // Business cabin — an economy-only offer is excluded from the business
  // segment outright, so a rival with the only J cabin takes every business
  // traveller on the pair no matter how it compares on the rows above.
  if (shareInfo?.playerResult && shareInfo.offers?.length > 1) {
    const pOffer = shareInfo.offers[0];
    const playerSellsJ = pOffer.businessPrice != null && (pOffer.businessSeats ?? 0) > 0;
    const rivalSellsJ = shareInfo.offers.some((o, i) =>
      i > 0 && o.airlineId !== 'player' && o.businessPrice != null && (o.businessSeats ?? 0) > 0);
    const bizD = shareInfo.market?.businessDemand ?? 0;
    const bizPct = Math.round(100 * bizD / Math.max(1, bizD + (shareInfo.market?.leisureDemand ?? 0)));
    if (!playerSellsJ && rivalSellsJ && bizPct >= 5) {
      hints.push({ type: 'info', text: `You sell no business cabin on this pair — the business segment (~${bizPct}% of this market) can only book with rivals. Add business seats in your aircraft's cabin configuration to compete for it.` });
    }
  }

  if (hints.length === 0) return null;

  const colors = { warn: '#fbbf24', info: 'var(--accent)', good: 'var(--green)' };
  return (
    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
      {hints.map((h, i) => (
        <div key={i} style={{ fontSize: 12, color: colors[h.type], padding: '4px 8px', background: 'var(--surface2)', borderRadius: 4 }}>
          <Glyph e={h.type === 'warn' ? '⚠' : h.type === 'good' ? '✓' : 'ℹ'} size={12} /> {h.text}
        </div>
      ))}
    </div>
  );
}

function NetworkPanel({ carrier, playerRouteMap, playerCargoLanes = new Set(), playerCash, expanded, onToggle, onAcquire }) {
  const tier   = TIER_META[carrier.tier] ?? { label: carrier.tier, color: 'var(--text-muted)' };
  const routes = Object.entries(carrier.routes).sort(([a], [b]) => a.localeCompare(b));
  const cargoLanes = Object.entries(carrier.cargoRoutes ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const arch     = carrier._archetype ? ARCHETYPES[carrier._archetype] : null;
  const alliance = getAlliance(effectiveAllianceId(carrier));
  const atWar    = carrier._fareWars && Object.keys(carrier._fareWars).length > 0;

  const acquisitionCost = acquisitionPrice(carrier);
  const canAfford       = acquisitionCost !== null && playerCash >= acquisitionCost;
  const hasMarketCap    = carrier.marketCap != null;

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <button
        onClick={onToggle}
        style={{
          width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '12px 14px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text)',
        }}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700 }}>{carrier.name}</span>
          <span style={{ fontSize: 11, color: tier.color, fontWeight: 600 }}>{tier.label}</span>
          {arch && (
            <span
              title={arch.blurb}
              style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600,
                       padding: '1px 7px', borderRadius: 10, border: '1px solid var(--border)' }}
            >
              <GlyphLabel size={12} text={`${arch.icon} ${arch.label}`} />
            </span>
          )}
          {carrier.fireSale && (
            <span style={{ fontSize: 11, fontWeight: 700, color: '#f87171',
                           padding: '1px 7px', borderRadius: 10,
                           border: '1px solid rgba(248,113,113,0.5)', background: 'rgba(248,113,113,0.12)' }}>
              <GlyphLabel size={12} text="💸 Fire sale" />
            </span>
          )}
          {carrier.isStartup && (
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--green)',
                           padding: '1px 7px', borderRadius: 10, border: '1px solid rgba(16,185,129,0.4)' }}>
              <GlyphLabel size={12} text="🛫 Startup" />
            </span>
          )}
          {atWar && (
            <span
              title="This carrier is waging a fare war on a route you share. It is pricing below cost to push you off."
              style={{ fontSize: 11, fontWeight: 700, color: '#fb923c',
                       padding: '1px 7px', borderRadius: 10,
                       border: '1px solid rgba(251,146,60,0.5)', background: 'rgba(251,146,60,0.12)' }}>
              <GlyphLabel size={12} text="🔥 Fare war" />
            </span>
          )}
          {alliance && (
            <span
              title={alliance.name}
              style={{ fontSize: 11, fontWeight: 600, color: alliance.color ?? 'var(--text-muted)',
                       padding: '1px 7px', borderRadius: 10, border: '1px solid var(--border)' }}>
              <GlyphLabel size={12} text={`${alliance.icon} ${alliance.name}`} />
            </span>
          )}
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            hub {carrier.homeHub}{carrier.secondaryHub ? ` +${carrier.secondaryHub}` : ''}
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{routes.length} routes</span>
          {cargoLanes.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              · <Glyph e="📦" /> {cargoLanes.length} freight lane{cargoLanes.length === 1 ? '' : 's'}
            </span>
          )}
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>· quality {carrier.baseQualityScore}/100</span>
          {hasMarketCap && (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              · mkt cap <strong style={{ color: 'var(--text)' }}>{formatMoney(carrier.marketCap)}</strong>
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {hasMarketCap && (
            <button
              onClick={e => { e.stopPropagation(); onAcquire(); }}
              disabled={!canAfford}
              style={{
                fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 6, cursor: canAfford ? 'pointer' : 'not-allowed',
                background: canAfford ? 'rgba(16,185,129,0.15)' : 'var(--surface2)',
                color: canAfford ? 'var(--green)' : 'var(--text-muted)',
                border: `1px solid ${canAfford ? 'rgba(16,185,129,0.4)' : 'var(--border)'}`,
              }}
              title={canAfford ? `Acquire for ${formatMoney(acquisitionCost)}` : `Need ${formatMoney(acquisitionCost ?? 0)} to acquire`}
            >
              <GlyphLabel size={13} text={canAfford ? '🤝 Acquire' : `🔒 ${formatMoney(acquisitionCost ?? 0)}`} />
            </button>
          )}
          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{expanded ? '▲' : '▼'}</span>
        </div>
      </button>

      {expanded && (
        <div style={{ borderTop: '1px solid var(--border)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ color: 'var(--text-muted)', background: 'var(--surface2)' }}>
                <th style={{ textAlign: 'left',  padding: '6px 14px', fontWeight: 500 }}>Route</th>
                <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>Price</th>
                <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>vs ref</th>
                <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>Freq</th>
                <th style={{ textAlign: 'left', padding: '6px 12px', fontWeight: 500 }}>Aircraft</th>
                <th style={{ padding: '6px 14px' }} />
              </tr>
            </thead>
            <tbody>
              {routes.map(([key, cfg]) => {
                const [a, b] = key.split('-');
                const refP  = referencePrice(a, b);
                const price = Math.round(refP * cfg.priceMultiplier);
                const oCity = getAirport(a)?.city ?? a;
                const dCity = getAirport(b)?.city ?? b;
                const isShared = key in playerRouteMap;

                return (
                  <tr key={key} style={{
                    borderTop: '1px solid var(--border)',
                    background: isShared ? 'rgba(251,191,36,0.05)' : 'transparent',
                  }}>
                    <td style={{ padding: '7px 14px' }}>
                      <span style={{ fontWeight: 600 }}><AirportLink code={a} />–<AirportLink code={b} /></span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>
                        {oCity}–{dCity}
                      </span>
                      {isShared && (
                        <span style={{ marginLeft: 8, fontSize: 10, color: 'var(--yellow)', fontWeight: 600 }}>
                          <Glyph e="⚔" /> contested
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right', padding: '7px 12px', fontWeight: 700 }}>
                      <span style={{ color: priceColor(cfg.priceMultiplier) }}>${price}</span>
                    </td>
                    <td style={{ textAlign: 'right', padding: '7px 12px', color: 'var(--text-muted)' }}>
                      {Math.round(cfg.priceMultiplier * 100)}%
                    </td>
                    <td style={{ textAlign: 'right', padding: '7px 12px' }}>{cfg.frequency}×/wk</td>
                    <td style={{ padding: '7px 12px', color: 'var(--text-muted)', fontSize: 11 }}>
                      {cfg.aircraftType
                        ? `${cfg.tails ?? 1}× ${getAircraftType(cfg.aircraftType)?.name ?? cfg.aircraftType}`
                        : '—'}
                    </td>
                    <td style={{ padding: '7px 14px' }} />
                  </tr>
                );
              })}
            </tbody>
          </table>
          {cargoLanes.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, borderTop: '1px solid var(--border)' }}>
              <thead>
                <tr style={{ color: 'var(--text-muted)', background: 'var(--surface2)' }}>
                  <th style={{ textAlign: 'left',  padding: '6px 14px', fontWeight: 500 }}><Glyph e="📦" /> Freight lane</th>
                  <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>Rate</th>
                  <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>vs ref</th>
                  <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>Freq</th>
                  <th style={{ textAlign: 'right', padding: '6px 12px', fontWeight: 500 }}>Lift</th>
                  <th style={{ textAlign: 'left',  padding: '6px 14px', fontWeight: 500 }}>Freighters</th>
                </tr>
              </thead>
              <tbody>
                {cargoLanes.map(([key, cfg]) => {
                  const [a, b] = key.split('-');
                  const isShared = playerCargoLanes.has(metroPairKeyOf(a, b));
                  const mult = cfg.yieldMultiplier ?? 1;
                  return (
                    <tr key={key} style={{
                      borderTop: '1px solid var(--border)',
                      background: isShared ? 'rgba(251,191,36,0.05)' : 'transparent',
                    }}>
                      <td style={{ padding: '7px 14px' }}>
                        <span style={{ fontWeight: 600 }}><AirportLink code={a} />–<AirportLink code={b} /></span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>
                          {getAirport(a)?.city ?? a}–{getAirport(b)?.city ?? b}
                        </span>
                        {isShared && (
                          <span style={{ marginLeft: 8, fontSize: 10, color: 'var(--yellow)', fontWeight: 600 }}
                            title="Your freighters fly this lane too: you split its freight">
                            <Glyph e="⚔" /> contested
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', padding: '7px 12px', fontWeight: 700 }}>
                        <span style={{ color: priceColor(mult) }}>${(cfg.yieldPrice ?? 0).toFixed(3)}</span>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>/t-km</span>
                      </td>
                      <td style={{ textAlign: 'right', padding: '7px 12px', color: 'var(--text-muted)' }}>
                        {Math.round(mult * 100)}%
                      </td>
                      <td style={{ textAlign: 'right', padding: '7px 12px' }}>{cfg.frequency}×/wk</td>
                      <td style={{ textAlign: 'right', padding: '7px 12px' }}>{fmtT(cfg.tonnesPerWeek ?? 0)}/wk</td>
                      <td style={{ padding: '7px 14px', color: 'var(--text-muted)', fontSize: 11 }}>
                        {`${cfg.tails ?? 1}× ${getAircraftType(cfg.aircraftType)?.name ?? cfg.aircraftType}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Acquisition modal ────────────────────────────────────────────────────────

function AcquisitionModal({ target, playerCash, onConfirm, onCancel }) {
  const { state } = useGame();
  const quote           = acquisitionQuote(target) ?? {};
  const premium         = target.fireSale ? FIRE_SALE_PREMIUM : ACQUISITION_PREMIUM;
  const acquisitionCost = quote.price ?? Math.round((target.marketCap ?? 0) * premium);
  const netCost         = acquisitionCost - (target.cash ?? 0);
  const canAfford       = playerCash >= acquisitionCost;
  const routeCount      = Object.keys(target.routes ?? {}).length;
  const cargoCount      = Object.keys(target.cargoRoutes ?? {}).length;
  const tier            = TIER_META[target.tier] ?? { label: target.tier, color: 'var(--text-muted)' };
  // Keep it as an airline of its own (models/brands.js) when the group has a
  // free airline slot.
  const slotDenial      = acquisitionSlotDenial(state);
  const [keepAsAirline, setKeepAsAirline] = useState(false);
  const keep            = keepAsAirline && !slotDenial;

  // Preview the fleet + gates that transfer with the airline.
  const slotsByAirport = {};
  Object.entries(target.routes ?? {}).forEach(([key, cfg]) => {
    const [a, b] = key.split('-');
    const f = cfg.frequency ?? 7;
    slotsByAirport[a] = (slotsByAirport[a] ?? 0) + f;
    slotsByAirport[b] = (slotsByAirport[b] ?? 0) + f;
  });
  Object.entries(target.cargoRoutes ?? {}).forEach(([key, cfg]) => {
    const [a, b] = key.split('-');
    const f = cfg.frequency ?? 0;
    slotsByAirport[a] = (slotsByAirport[a] ?? 0) + f;
    slotsByAirport[b] = (slotsByAirport[b] ?? 0) + f;
  });
  const gatesGained    = Object.values(slotsByAirport)
    .reduce((s, sl) => s + Math.max(1, Math.ceil(sl / SLOTS_PER_GATE)), 0);
  const aircraftGained = (target.fleet ?? []).length;  // the carrier's real fleet

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'rgba(0,0,0,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16,
    }}>
      <div className="card" style={{ width: '100%', maxWidth: 420, padding: '24px 24px 20px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <AirlineLogo {...carrierLogo(state, target)} size={44} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 17 }}>{target.name}</div>
            <span style={{ fontSize: 11, padding: '1px 7px', borderRadius: 99, background: 'var(--surface2)', color: tier.color, fontWeight: 600 }}>
              {tier.label}
            </span>
          </div>
        </div>

        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>Acquisition Summary</div>

        {/* Deal breakdown */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, marginBottom: 16 }}>
          <DealRow label="Market cap" value={formatMoney(target.marketCap ?? 0)} />
          <DealRow
            label={target.fireSale
              ? `Fire-sale discount (${Math.round((1 - premium) * 100)}%)`
              : `Acquisition premium (${Math.round((premium - 1) * 100)}%)`}
            value={`${premium >= 1 ? '+' : '−'}${formatMoney(Math.abs(Math.round((target.marketCap ?? 0) * (premium - 1))))}`}
            color={target.fireSale ? 'var(--green)' : 'var(--yellow)'} />
          {quote.floorBinds && (
            <DealRow
              label="Break-up floor (cash + fleet)"
              value={formatMoney(quote.floorPrice)}
              color="var(--yellow)" />
          )}
          <DealRow label="Total acquisition cost" value={formatMoney(acquisitionCost)} bold />
          {quote.floorBinds && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45, marginTop: -2 }}>
              {target.name} is worth more broken up than as a going concern — the board
              won't sell below its cash and fleet value, so that sets the price.
            </div>
          )}
          <div style={{ borderTop: '1px solid var(--border)', margin: '4px 0' }} />
          <DealRow label="You receive. Their cash" value={`+${formatMoney(target.cash ?? 0)}`} color="var(--green)" />
          <DealRow label="You receive · routes" value={`+${routeCount}`} color="var(--green)" />
          {cargoCount > 0 && (
            <DealRow label="You receive · freight lanes" value={`+${cargoCount}`} color="var(--green)" />
          )}
          <DealRow label="You receive · aircraft" value={`+${aircraftGained}`} color="var(--green)" />
          <DealRow label="You receive · staff" value="Their crews" color="var(--green)" />
          <DealRow label="You receive, gate slots" value={`+${gatesGained}`} color="var(--green)" />
          <div style={{ borderTop: '1px solid var(--border)', margin: '4px 0' }} />
          <DealRow label="Net cash outlay" value={formatMoney(netCost)} bold color={netCost > 0 ? '#f87171' : 'var(--green)'} />
          <DealRow label="Your cash after" value={formatMoney(playerCash - acquisitionCost + (target.cash ?? 0))}
                   color={(playerCash - acquisitionCost + (target.cash ?? 0)) >= 0 ? 'var(--text)' : '#f87171'} />
        </div>

        {/* Routes you'll absorb */}
        {routeCount > 0 && (
          <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '10px 12px', marginBottom: 16, fontSize: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 6, color: 'var(--text-muted)' }}>Routes to absorb (fleet, crews & gates come with them)</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {Object.keys(target.routes).slice(0, 12).map(key => {
                const [a, b] = key.split('-');
                return (
                  <span key={key} style={{ background: 'var(--surface)', padding: '2px 7px', borderRadius: 4, fontWeight: 600 }}>
                    {a}–{b}
                  </span>
                );
              })}
              {routeCount > 12 && (
                <span style={{ color: 'var(--text-muted)', padding: '2px 4px' }}>+{routeCount - 12} more</span>
              )}
              {Object.keys(target.cargoRoutes ?? {}).map(key => {
                const [a, b] = key.split('-');
                return (
                  <span key={`cargo:${key}`} style={{ background: 'var(--surface)', padding: '2px 7px', borderRadius: 4, fontWeight: 600 }}
                    title="Freight lane: its freighters become yours and keep flying it">
                    <Glyph e="📦" /> {a}–{b}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {(groupBrands(state).length > 1 || unlockedSlots(state) > 1) && (
          <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '10px 12px', marginBottom: 16, fontSize: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 6, color: 'var(--text-muted)' }}>After the deal</div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', marginBottom: 6 }}>
              <input type="radio" name="acq-keep" checked={!keep} onChange={() => setKeepAsAirline(false)} />
              <span><b>Fold it into {state.airlineName}</b>: its aircraft and routes fly under your starting airline.</span>
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: slotDenial ? 'not-allowed' : 'pointer', opacity: slotDenial ? 0.55 : 1 }}>
              <input type="radio" name="acq-keep" checked={keep} disabled={!!slotDenial} onChange={() => setKeepAsAirline(true)} />
              <span>
                <b>Keep {target.name} as its own airline</b> in your group, with its name, fares and home base.
                It takes an airline slot and keeps the brand travellers know.
                {slotDenial && <span style={{ display: 'block', color: 'var(--text-muted)' }}>{slotDenial}</span>}
              </span>
            </label>
          </div>
        )}

        {!canAfford && (
          <div style={{ color: '#f87171', fontSize: 12, marginBottom: 12, padding: '8px 10px', background: 'rgba(248,113,113,0.1)', borderRadius: 6 }}>
            You need {formatMoney(acquisitionCost - playerCash)} more to complete this acquisition.
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onCancel}
            style={{
              flex: 1, padding: '9px 0', borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer',
              background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)',
            }}
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(keep)}
            disabled={!canAfford}
            style={{
              flex: 2, padding: '9px 0', borderRadius: 8, fontWeight: 700, fontSize: 13,
              cursor: canAfford ? 'pointer' : 'not-allowed',
              background: canAfford ? 'var(--green)' : 'var(--surface2)',
              border: 'none', color: canAfford ? '#fff' : 'var(--text-muted)',
            }}
          >
            {canAfford ? `Acquire for ${formatMoney(acquisitionCost)}` : 'Insufficient funds'}
          </button>
        </div>
      </div>
    </div>
  );
}

function DealRow({ label, value, bold, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontWeight: bold ? 700 : 500, color: color ?? 'var(--text)' }}>{value}</span>
    </div>
  );
}

// ─── Colour helpers ───────────────────────────────────────────────────────────

function qualityColor(score) {
  if (score >= 70) return 'var(--green)';
  if (score >= 45) return 'var(--yellow)';
  return '#f87171';
}

function priceColor(multiplier) {
  if (multiplier < 0.90) return 'var(--green)';
  if (multiplier > 1.25) return '#a78bfa';
  return 'var(--text)';
}
