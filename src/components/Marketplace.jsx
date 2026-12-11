import { groupBrands, kindAllowsType } from '../models/brands.js';
import { useState, useEffect, useMemo } from 'react';
import { useConfirm } from './ConfirmModal.jsx';
import { useGame } from '../store/GameContext.jsx';
import {
  AIRCRAFT_TYPES,
  aircraftAvailability,
  eraDeliveredAgeWeeks,
  isVintage,
  AIRCRAFT_CATEGORIES,
  getAircraftType,
  buyDiscount,
  effectivePurchasePrice,
  eraWeeklyLease,
  efficiencyScore,
  seatEfficiency,
  fuelCostPerKm,
} from '../data/aircraft.js';
import { formatMoney, weekToGameDate, maintenanceMultiplier, calendarYear, cruiseSpeedKmh, typicalSeatsOf, fullCabinRangeKm } from '../utils/simulation.js';
import { useProgressiveCount } from '../utils/useProgressiveCount.js';
import { passesMarketKind, groupMarketByFamily, familySummary, MARKET_KINDS, MARKET_KIND_LABELS } from '../utils/marketFamilies.js';
import { absoluteWeek } from '../utils/fuel.js';
import { nextDeliveryWeeks, orderProgress } from '../data/delivery.js';
import AircraftCheckout from './AircraftCheckout.jsx';
import FleetConfig from './FleetConfig.jsx';
import { OrderReplacementLine, OrderFilterBar, useOrderFilter } from './FleetRenewal.jsx';
import { hasPaymentSchedule, amountPaid } from '../models/orderPayments.js';
import { lineStatus, launchWindow, slotPremiumPct, MAX_TOTAL_DISCOUNT, lineGapWeeks, lineOf } from '../data/productionLines.js';
import { withLineBook, soloFleetBoard, orderCancelTerms } from '../models/lineBook.js';
import { instantDeliveryOn } from '../models/sandbox.js';
import { cancelOrdersDialog } from '../utils/cancelOrdersCopy.js';
import InfoTip from './InfoTip.jsx';
import { marketLockReason, marketLeaseLockReason, passesMarketFilters, DEFAULT_MARKET_FILTERS, ownedFamilyIds } from '../utils/marketFilters.js';
import { designAgeQualityPts, DESIGN_AGE_GRACE_YEARS, DESIGN_AGE_CAP_YEARS, DESIGN_AGE_MAX_PENALTY } from '../models/demand.js';
import { LABOR_GROUPS, CREW_LEAD_WEEKS, crewBodiesForAircraft } from '../data/labor.js';
import { Glyph } from './Icons.jsx';
import FoldOnPhone from './FoldOnPhone.jsx';

import { fmtFt, fmtKm, fmtKmh, fmtT } from '../utils/units.js';
import { useProjection } from '../utils/projectionStore.js';
// ── Delivered-age economics ───────────────────────────────────────────────────
//
// An out-of-production type is not a new build: it arrives already `deliveredAgeWeeks`
// old, so from its very first week it pays a higher maintenanceMultiplier(). Quoting
// the factory-fresh `baseMaintenancePerWk` on the store card hides the single largest
// cost difference between two candidates — a 10y-old Classic bills 1.5x base on
// delivery while a 6y-old NG bills 1.18x, which can invert the running-cost ranking
// the card appears to show. Always quote the bill the player will actually pay.

/** Weekly maintenance a fresh delivery of this type will actually bill, in $. */
// Era games: the age a frame arrives at depends on the calendar (a 737-400
// is new in 1990 and 20 years old in 2010) — eraDeliveredAgeWeeks reproduces
// the published band at 2026 and is the published band when calYear is null.
function deliveredMaint(type, calYear = null) {
  return Math.round(
    (type?.baseMaintenancePerWk ?? 0) * maintenanceMultiplier(eraDeliveredAgeWeeks(type, calYear))
  );
}

/** Whole years old this type arrives at, or 0 for anything still in production. */
// Design-age badge for the market card (era worlds only; classic → null).
// Warns DESIGN_AGE_WARN_YEARS ahead so a buyer knows when the type starts to date.
const DESIGN_AGE_WARN_YEARS = 5;
// First calendar year passengers mark the design down. designAgeQualityPts is
// zero while (calYear - eis) <= GRACE, so the first markdown lands at GRACE + 1.
function designDatesFrom(type) {
  return type.eis + DESIGN_AGE_GRACE_YEARS + 1;
}
function designAgeBadge(type, calYear) {
  if (calYear == null || type?.eis == null || type.category === 'Supersonic') return null;
  const pts = designAgeQualityPts(type, calYear);
  const datesFrom = designDatesFrom(type);
  if (pts < 0) {
    return { pts, label: `Dated design \u00b7 ${Math.round(pts)} quality`,
      title: `A ${type.eis} design. Passengers mark it down ${Math.round(-pts)} quality points today, rising to ${DESIGN_AGE_MAX_PENALTY} by ${type.eis + DESIGN_AGE_CAP_YEARS}.` };
  }
  if (calYear >= datesFrom - DESIGN_AGE_WARN_YEARS) {
    return { pts: 0, label: `Dates from ${datesFrom}`,
      title: `Passengers start marking this ${type.eis} design down in ${datesFrom} \u2014 1 quality point a year, up to ${DESIGN_AGE_MAX_PENALTY} by ${type.eis + DESIGN_AGE_CAP_YEARS}.` };
  }
  return null;
}

// Second line under the release year in the market table (era worlds only):
// when the design starts to date, or how far it has dated already.
function designDatingLine(type, calYear) {
  if (calYear == null || type?.eis == null || type.category === 'Supersonic') return null;
  const pts = designAgeQualityPts(type, calYear);
  if (pts < 0) return { text: `dated \u00b7 ${Math.round(pts)} qual`, color: 'var(--red)' };
  const datesFrom = designDatesFrom(type);
  return {
    text: `dates ${datesFrom}`,
    color: calYear >= datesFrom - DESIGN_AGE_WARN_YEARS ? 'var(--yellow)' : 'var(--text-muted)',
  };
}

function deliveredAgeYears(type, calYear = null) {
  return Math.round(eraDeliveredAgeWeeks(type, calYear) / 52);
}

// Category accent colors
const CAT_COLORS = {
  'Turboprop':    '#ffb43d',
  'Regional Jet': '#38d39f',
  'Narrow Body':  '#3ea6ff',
  'Wide Body':    '#a98bff',
  'Double Deck':  '#7c5cff',
  'Supersonic':   '#f778ba',
  'Freighter':    '#e8833a',
};

const CAT_ICONS = {
  'Turboprop':    '🌀',
  'Regional Jet': '✈',
  'Narrow Body':  '✈',
  'Wide Body':    '🛫',
  'Double Deck':  '🛬',
  'Supersonic':   '💨',
  'Freighter':    '📦',
};

// Display labels for category filter tabs (falls back to the raw category key).
const CAT_LABELS = {
  'Double Deck': 'Double Decker',
};

/** What a type's card calls it. Business jets ride the regional-jet tables but
 *  are not regional jets to a player reading the market, so they say so. */
const typeLabel = (t) => (t?.bizjet ? 'Business Jet' : (CAT_LABELS[t?.category] || t?.category));

function AircraftPhoto({ src, alt, category }) {
  const [failed, setFailed] = useState(false);
  // Reset failed state if the src URL changes
  useEffect(() => { setFailed(false); }, [src]);
  const color = CAT_COLORS[category] || '#93a4ba';

  if (failed || !src) {
    return (
      <div className="aircraft-photo-placeholder" style={{
        background: `linear-gradient(160deg, ${color}18 0%, transparent 100%)`,
        borderBottom: `1px solid ${color}30`,
      }}>
        <div style={{ fontSize: 52, opacity: 0.25 }}><Glyph e="✈" /></div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6, opacity: 0.7 }}>{alt}</div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className="aircraft-photo"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

// ── Orders & Deliveries tab ───────────────────────────────────────────────────

function deliveryDateLabel(absWeek) {
  const year = Math.floor((absWeek - 1) / 52) + 1;
  const wiy  = ((absWeek - 1) % 52) + 1;
  const { monthName, weekInMonth } = weekToGameDate(wiy);
  return `Wk ${weekInMonth} ${monthName} Y${year}`;
}

const CABIN_CLASSES = [
  { key: 'firstClass',     label: 'First',      color: '#a98bff' },
  { key: 'businessClass',  label: 'Business',   color: '#3ea6ff' },
  { key: 'premiumEconomy', label: 'Prem Econ',  color: '#38d39f' },
  { key: 'economy',        label: 'Economy',    color: '#93a4ba' },
];

function statTile(label, value, sub) {
  return (
    <div style={{
      flex: '1 1 140px', minWidth: 130,
      background: 'var(--surface2)', border: '1px solid var(--border)',
      borderRadius: 8, padding: '10px 14px',
    }}>
      <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        {label}
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, marginTop: 3 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 1 }}>{sub}</div>}
    </div>
  );
}

function DeliveryForecast({ pendingOrders, currentAbsWeek }) {
  // Group orders by delivery week, soonest first
  const groups = {};
  for (const o of pendingOrders) {
    (groups[o.deliverAbsWeek] ??= []).push(o);
  }
  const weeks = Object.keys(groups).map(Number).sort((a, b) => a - b);

  return (
    <div style={{
      background: 'var(--surface2)', border: '1px solid var(--border)',
      borderRadius: 8, overflow: 'hidden', marginBottom: 20,
    }}>
      <div style={{
        padding: '10px 16px', borderBottom: '1px solid var(--border)',
        fontSize: 12, fontWeight: 600, color: 'var(--text-muted)',
        textTransform: 'uppercase', letterSpacing: '0.07em',
        display: 'flex', alignItems: 'center', gap: 8,
      }}>
        <span><Glyph e="📅" /></span>
        <span>Delivery Forecast</span>
      </div>
      <div style={{ padding: '10px 16px' }}>
        {weeks.map((wk, i) => {
          const weeksAway = wk - currentAbsWeek;
          const arriving  = weeksAway <= 0;
          return (
            <div key={wk} style={{ display: 'flex', gap: 14, position: 'relative' }}>
              {/* Timeline column */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 12, flexShrink: 0 }}>
                <div style={{
                  width: 10, height: 10, borderRadius: '50%', marginTop: 5,
                  background: arriving ? 'var(--green)' : 'var(--accent)',
                  boxShadow: arriving ? '0 0 0 3px rgba(63,185,80,0.2)' : '0 0 0 3px rgba(56,139,253,0.15)',
                  flexShrink: 0,
                }} />
                {i < weeks.length - 1 && (
                  <div style={{ width: 2, flex: 1, background: 'var(--border)', marginTop: 2, marginBottom: 2 }} />
                )}
              </div>
              {/* Week content */}
              <div style={{ flex: 1, paddingBottom: i < weeks.length - 1 ? 14 : 2, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 13, color: arriving ? 'var(--green)' : 'var(--text)' }}>
                    {arriving ? 'Arriving now' : `In ${weeksAway} week${weeksAway !== 1 ? 's' : ''}`}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{deliveryDateLabel(wk)}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    · {groups[wk].length} aircraft
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  {groups[wk].map(o => {
                    const t        = getAircraftType(o.typeId);
                    const catColor = CAT_COLORS[t?.category] || '#93a4ba';
                    return (
                      <span key={o.id} style={{
                        display: 'inline-flex', alignItems: 'center', gap: 6,
                        fontSize: 11, padding: '3px 10px', borderRadius: 20,
                        background: 'var(--surface1)', border: `1px solid ${catColor}40`,
                      }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: catColor }} />
                        <span style={{ fontWeight: 600 }}>{o.name}</span>
                        <span style={{ color: o.ownershipType === 'owned' ? 'var(--green)' : 'var(--accent)', fontWeight: 600 }}>
                          {o.ownershipType === 'owned' ? 'Buy' : 'Lease'}
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function OrderCard({ order, currentAbsWeek, onCancel, onRename, onEditCabin = null, linesWorld = false }) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft]     = useState('');

  function startRename() {
    setNameDraft(order.name);
    setEditingName(true);
  }
  function commitRename() {
    const name = nameDraft.trim();
    if (name && name !== order.name) onRename(order, name);
    setEditingName(false);
  }

  const type      = getAircraftType(order.typeId);
  const catColor  = CAT_COLORS[type?.category] || '#93a4ba';
  const weeksLeft = order.deliverAbsWeek - currentAbsWeek;
  const progress  = orderProgress(order, type, currentAbsWeek, absoluteWeek);
  const isOwned   = order.ownershipType === 'owned';
  // Signed under the order book: paid in stages (models/orderPayments.js).
  const staged    = hasPaymentSchedule(order);
  const nextPay   = staged ? order.payments.find(p => !p.paid) : null;
  // What cancelling returns, from the function CANCEL_ORDER uses
  // (models/lineBook.js): production lines make launch frames firm and price
  // the forfeit by how near the slot is.
  const terms     = orderCancelTerms({ productionLinesWorld: linesWorld }, order, currentAbsWeek);
  const cfg       = order.config;
  const totalSeats = cfg
    ? CABIN_CLASSES.reduce((s, c) => s + (cfg[c.key] || 0), 0)
    : null;

  const labelStyle = { fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' };

  return (
    <div style={{
      background: 'linear-gradient(180deg, var(--surface), var(--bg-elev))',
      border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '12px 16px', borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', gap: 10,
      }}>
        <div style={{ width: 10, height: 10, borderRadius: '50%', background: catColor, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          {editingName ? (
            <input
              autoFocus
              value={nameDraft}
              maxLength={40}
              onChange={e => setNameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={e => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setEditingName(false);
              }}
              style={{
                fontWeight: 700, fontSize: 14, padding: '1px 6px', width: '100%',
                background: 'var(--surface2)', color: 'var(--text)',
                border: '1px solid var(--accent)', borderRadius: 5, outline: 'none',
              }}
            />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              <span style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {order.name}
              </span>
              <button
                onClick={startRename}
                title="Rename aircraft"
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: 'var(--text-muted)', padding: '0 2px', flexShrink: 0,
                  display: 'inline-flex', alignItems: 'center',
                }}
              >
                <Glyph e="✏️" size={12} />
              </button>
            </div>
          )}
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
            {type?.manufacturer} {type?.name} · <span style={{ color: catColor }}>{typeLabel(type)}</span>
          </div>
        </div>
        <span style={{
          fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 4, flexShrink: 0,
          background: isOwned ? 'rgba(63,185,80,0.15)' : 'rgba(56,139,253,0.15)',
          color: isOwned ? 'var(--green)' : 'var(--accent)',
          border: `1px solid ${isOwned ? 'rgba(63,185,80,0.35)' : 'rgba(56,139,253,0.35)'}`,
        }}>
          {isOwned ? 'PURCHASE' : 'LEASE'}
        </span>
      </div>

      <div style={{ padding: '12px 16px' }}>
        {/* Configuration */}
        <div style={labelStyle}>Configuration</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6, marginBottom: 12 }}>
          {order.engineLabel && (
            <span style={{
              fontSize: 11, padding: '2px 8px', borderRadius: 4,
              background: 'rgba(163,113,247,0.12)', color: '#a98bff',
              border: '1px solid rgba(163,113,247,0.3)',
            }}>
              <Glyph e="⚙" /> {order.engineLabel}
            </span>
          )}
          <span style={{
            fontSize: 11, padding: '2px 8px', borderRadius: 4,
            background: order.hasWingtips ? 'rgba(56,211,159,0.12)' : 'var(--surface3)',
            color: order.hasWingtips ? '#38d39f' : 'var(--text-dim)',
            border: `1px solid ${order.hasWingtips ? 'rgba(56,211,159,0.3)' : 'var(--border)'}`,
          }}>
            {order.hasWingtips ? '✓ Wingtips' : 'No wingtips'}
          </span>
          {type?.freighter && (
            <span style={{
              fontSize: 11, padding: '2px 8px', borderRadius: 4,
              background: 'rgba(232,131,58,0.12)', color: '#e8833a',
              border: '1px solid rgba(232,131,58,0.3)',
            }}>
              <Glyph e="📦" /> {fmtT(type.payloadTonnes)} payload
            </span>
          )}
        </div>

        {/* Cabin layout */}
        {cfg && totalSeats > 0 && (
          <>
            <div style={labelStyle}>Cabin Layout · {totalSeats} seats</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 6, marginBottom: 4 }}>
              {CABIN_CLASSES.filter(c => (cfg[c.key] || 0) > 0).map(c => (
                <div key={c.key} style={{
                  flex: 1, textAlign: 'center', padding: '5px 4px', borderRadius: 6,
                  background: 'var(--surface2)', border: `1px solid ${c.color}35`,
                }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: c.color }}>{cfg[c.key]}</div>
                  <div style={{ fontSize: 9, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{c.label}</div>
                </div>
              ))}
            </div>
            {/* Cabin mix bar */}
            <div style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', marginBottom: 12 }}>
              {CABIN_CLASSES.filter(c => (cfg[c.key] || 0) > 0).map(c => (
                <div key={c.key} style={{ width: `${(cfg[c.key] / totalSeats) * 100}%`, background: c.color }} />
              ))}
            </div>
          </>
        )}

        {/* The cabin it is delivered with: fitted on the line, so a frame
            ordered before the designer reached the order form needs no refit
            after delivery. */}
        {onEditCabin && !order.used && type && !type.freighter && (
          <button
            className="btn btn-ghost"
            data-order-cabin={order.id}
            onClick={() => onEditCabin(order)}
            style={{ width: '100%', padding: '5px 8px', fontSize: 11, marginBottom: 12 }}
          >
            <Glyph e="💺" /> {cfg ? 'Edit cabin' : 'Choose cabin'} · delivered fitted, no refit
          </button>
        )}

        {/* Financials */}
        <div style={{
          display: 'flex', gap: 16, padding: '8px 0 10px',
          borderTop: '1px solid var(--border-subtle)', marginTop: 2,
        }}>
          {isOwned && staged ? (
            <>
              <div>
                <div style={labelStyle}>Contract Price</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--green)', marginTop: 2 }}>
                  {formatMoney(order.contractPrice ?? order.totalPrice)}
                </div>
              </div>
              <div>
                <div style={labelStyle}>Paid So Far</div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                  {formatMoney(amountPaid(order))}
                </div>
              </div>
              {nextPay && (
                <div>
                  <div style={labelStyle}>{nextPay.kind === 'balance' ? 'Balance on Delivery' : 'Next Instalment'}</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--yellow)', marginTop: 2 }}>
                    {formatMoney(nextPay.amount)}
                    <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--text-muted)' }}>
                      {' '}{nextPay.absWeek - currentAbsWeek <= 0 ? 'due now' : `in ${nextPay.absWeek - currentAbsWeek}w`}
                    </span>
                  </div>
                </div>
              )}
            </>
          ) : isOwned ? (
            <div>
              <div style={labelStyle}>Purchase Price</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--green)', marginTop: 2 }}>
                {formatMoney(order.totalPrice)}
              </div>
            </div>
          ) : (
            <>
              <div>
                <div style={labelStyle}>Weekly Lease</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent)', marginTop: 2 }}>
                  {formatMoney(order.weeklyLease)}<span style={{ fontSize: 10, fontWeight: 400, color: 'var(--text-muted)' }}>/wk</span>
                </div>
              </div>
              <div>
                <div style={labelStyle}>Deposit Paid</div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                  {formatMoney(order.leaseDeposit)}
                </div>
              </div>
            </>
          )}
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={labelStyle}>Ordered</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Wk {order.orderedWeek} Y{order.orderedYear}
            </div>
          </div>
        </div>

        <OrderReplacementLine order={order} />

        {/* Delivery progress */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 5 }}>
            <span style={{ fontSize: 11, color: weeksLeft <= 1 ? 'var(--green)' : 'var(--text-muted)', fontWeight: 600 }}>
              {weeksLeft <= 0 ? 'Arriving…' : `${weeksLeft} week${weeksLeft !== 1 ? 's' : ''} until delivery`}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{deliveryDateLabel(order.deliverAbsWeek)}</span>
          </div>
          <div style={{ height: 4, background: 'var(--surface3)', borderRadius: 2, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${progress * 100}%`, background: catColor, borderRadius: 2, transition: 'width 0.3s' }} />
          </div>
          {(order.launch || order.slotPremium > 0) && (
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
              {order.launch && <span className="market-chip market-chip-blue" style={{ marginLeft: 0 }}><Glyph e="🚀" /> Launch customer · firm</span>}
              {order.slotPremium > 0 && <span className="market-chip market-chip-yellow" style={{ marginLeft: order.launch ? 6 : 0 }}>Early slot +{formatMoney(order.slotPremium)}</span>}
            </div>
          )}
          <button
            onClick={() => terms.allowed && onCancel(order)}
            disabled={!terms.allowed}
            title={!terms.allowed ? terms.reason : undefined}
            style={{
              marginTop: 10, width: '100%', padding: '5px 8px', fontSize: 11,
              borderRadius: 5, border: '1px solid rgba(248,81,73,0.3)',
              background: 'rgba(248,81,73,0.08)', color: 'var(--red)',
              cursor: terms.allowed ? 'pointer' : 'not-allowed', opacity: terms.allowed ? 1 : 0.5,
            }}
          >
            {!terms.allowed
              ? 'Firm order: cannot be cancelled'
              : terms.rule === 'classic'
                ? <>Cancel Order{staged
                    ? ` (${formatMoney(terms.refund)} back)`
                    : isOwned && order.totalPrice > 0 ? ' (95% refund)' : ' (free)'}</>
                : terms.forfeit > 0
                  ? `Cancel Order (${formatMoney(terms.refund)} back, ${formatMoney(terms.forfeit)} forfeit)`
                  : `Cancel Order (${terms.refund > 0 ? 'full refund' : 'free'})`}
          </button>
        </div>
      </div>
    </div>
  );
}

export function OrdersTab({ pendingOrders, year, week, onCancel, onCancelMany = null, onRename, onEditCabin = null, onBrowse, linesWorld = false }) {
  const currentAbsWeek = absoluteWeek(year, week);
  const sortedAll = useMemo(() => [...(pendingOrders ?? [])].sort((a, b) => a.deliverAbsWeek - b.deliverAbsWeek), [pendingOrders]);
  const orderFilter = useOrderFilter(sortedAll);

  if (!pendingOrders || pendingOrders.length === 0) {
    return (
      <div style={{
        textAlign: 'center', padding: '60px 20px',
        background: 'var(--surface2)', border: '1px dashed var(--border)', borderRadius: 10,
      }}>
        <div style={{ fontSize: 40, opacity: 0.3, marginBottom: 10 }}><Glyph e="📦" /></div>
        <div style={{ fontWeight: 600, fontSize: 15 }}>No aircraft on order</div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, marginBottom: 16 }}>
          Orders you place in the market will appear here with delivery forecasts.
        </div>
        <button className="btn btn-primary" onClick={onBrowse}>Browse Market →</button>
      </div>
    );
  }

  const sorted = [...pendingOrders].sort((a, b) => a.deliverAbsWeek - b.deliverAbsWeek);
  const purchases      = sorted.filter(o => o.ownershipType === 'owned');
  const leases         = sorted.filter(o => o.ownershipType !== 'owned');
  const capitalSpent   = purchases.reduce((s, o) => s + (o.totalPrice || 0), 0);
  const incomingLease  = leases.reduce((s, o) => s + (o.weeklyLease || 0), 0);
  const nextDelivery   = sorted[0]?.deliverAbsWeek - currentAbsWeek;

  return (
    <div>
      {/* Summary stats */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
        {statTile('On Order', sorted.length, `${purchases.length} purchase · ${leases.length} lease`)}
        {statTile('Next Delivery', nextDelivery <= 0 ? 'Arriving' : `${nextDelivery}w`, deliveryDateLabel(sorted[0].deliverAbsWeek))}
        {statTile('Capital Committed', formatMoney(capitalSpent), 'purchases (paid)')}
        {statTile('Incoming Lease Costs', `${formatMoney(incomingLease)}/wk`, 'starts on delivery')}
      </div>

      {/* Delivery forecast timeline */}
      <DeliveryForecast pendingOrders={sorted} currentAbsWeek={currentAbsWeek} />

      {/* Order detail cards */}
      <div style={{
        fontSize: 12, fontWeight: 600, color: 'var(--text-muted)',
        textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10,
      }}>
        Order Details ({sorted.length})
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 auto' }}>
          <OrderFilterBar orders={sorted} filter={orderFilter.filter} setFilter={orderFilter.setFilter} />
        </div>
        {/* Bulk cancel: every order the filter shows (narrow it by type,
            purchase/lease or search first). Firm orders are left alone. */}
        {onCancelMany && orderFilter.visible.length > 1 && (
          <button
            data-order-cancel-shown
            onClick={() => onCancelMany(orderFilter.visible)}
            style={{
              padding: '5px 10px', fontSize: 11, borderRadius: 5, marginBottom: 10,
              border: '1px solid rgba(248,81,73,0.3)', background: 'rgba(248,81,73,0.08)',
              color: 'var(--red)', cursor: 'pointer', whiteSpace: 'nowrap',
            }}
          >
            Cancel {orderFilter.visible.length === sorted.length ? 'all' : 'the'} {orderFilter.visible.length} shown…
          </button>
        )}
      </div>
      {orderFilter.visible.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-dim)', fontStyle: 'italic', margin: '8px 0' }}>No orders match the filter.</div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 16 }}>
        {orderFilter.visible.map(order => (
          <OrderCard key={order.id} order={order} currentAbsWeek={currentAbsWeek} onCancel={onCancel} onRename={onRename} onEditCabin={onEditCabin} linesWorld={linesWorld} />
        ))}
      </div>
    </div>
  );
}

// ── Table (list) view ─────────────────────────────────────────────────────────

const TABLE_COLS = [
  { key: 'name',     label: 'Aircraft',     align: 'left'  },
  { key: 'seats',    label: 'Seats',        align: 'right' },
  { key: 'range',    label: 'Range',        align: 'right' },
  { key: 'speed',    label: 'Cruise',       align: 'right', title: 'Cruise speed (km/h). Sets block time, so it decides how many rotations a week a frame can fly \u2014 a 350 km/h propliner flies a third of the sectors a jet does on the same route.' },
  { key: 'runway',   label: 'Runway',       align: 'right', title: 'Minimum runway length required (ft)' },
  { key: 'fuel',     label: 'Fuel/seat',    align: 'right', title: 'Litres per seat per 100 km (per tonne for freighters)' },
  { key: 'eff',      label: 'Fuel eff.',    align: 'right', title: 'Fuel cost per seat, scored 0-100 across the passenger fleet. FUEL ONLY — maintenance, crew and ownership are not in this number.' },
  { key: 'eis',      label: 'Year',         align: 'right', title: 'Year the type entered service. In era games passengers start marking a design down once it is more than 15 years old; the line underneath says when.' },
  { key: 'age',      label: 'Age',          align: 'right', title: 'How old the airframe is on delivery. Out-of-production types arrive used.' },
  { key: 'maint',    label: 'Maint/wk',     align: 'right', title: 'Weekly maintenance as delivered — base rate already scaled for delivered age.' },
  { key: 'maintPer', label: 'Maint/seat',   align: 'right', title: 'Weekly maintenance as delivered, per seat (per tonne for freighters). The fuel efficiency score does not include this.' },
  { key: 'worldFleet',  label: 'World fleet',  align: 'right', title: 'Flying with every airline in this game, yours included. Tap or hover a number to see who flies it.' },
  { key: 'worldOrders', label: 'World orders', align: 'right', title: 'On order across every airline in this game, yours included.' },
  { key: 'lease',    label: 'Lease/wk',     align: 'right' },
  { key: 'buy',      label: 'Buy',          align: 'right' },
  { key: 'delivery', label: 'Delivery',     align: 'right', title: 'Weeks until the first aircraft of a new order arrives. With production lines: the next slot at list price.' },
  { key: null,       label: '',             align: 'right' },
];

function MarketTable({ rows, sort, setSort, onCheckout, calYearRef = null }) {
  const sorted = [...rows].sort((a, b) => {
    const { key, dir } = sort;
    const av = a[key], bv = b[key];
    if (typeof av === 'string') return av.localeCompare(bv) * dir;
    return ((av ?? 0) - (bv ?? 0)) * dir;
  });

  function clickSort(key) {
    if (!key) return;
    setSort(s => s.key === key ? { key, dir: -s.dir } : { key, dir: key === 'name' ? 1 : -1 });
  }

  return (
    <div className="market-table-wrap">
      <table className="market-table">
        <thead>
          <tr>
            {TABLE_COLS.map((c, i) => (
              <th
                key={i}
                title={c.title}
                style={{ textAlign: c.align, cursor: c.key ? 'pointer' : 'default' }}
                onClick={() => clickSort(c.key)}
              >
                {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map(r => {
            const t = r.type;
            return (
              <tr key={t.id}>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: r.catColor, flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {t.name}
                        {r.eraBlock && <span className="market-chip market-chip-yellow" title={r.eraBlock}>{r.eraBlock}</span>}
                        {r.owned > 0 && <span className="market-chip market-chip-blue">{r.owned} in fleet</span>}
                        {r.onOrder > 0 && <span className="market-chip market-chip-yellow">{r.onOrder} ordered</span>}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {t.manufacturer} · <span style={{ color: r.catColor }}>{typeLabel(t)}</span>
                      </div>
                    </div>
                  </div>
                </td>
                <td style={{ textAlign: 'right' }}>{t.freighter ? `${fmtT(t.payloadTonnes)}` : t.seats}</td>
                <td style={{ textAlign: 'right' }}><RangeValue type={t} /></td>
                <td style={{ textAlign: 'right' }}>{fmtKmh(r.speed)}</td>
                <td style={{ textAlign: 'right' }}>{t.runwayFt ? `${fmtFt(t.runwayFt)}` : '–'}</td>
                <td style={{ textAlign: 'right' }}>{r.fuel.toFixed(2)}</td>
                <td style={{ textAlign: 'right', color: r.effColor, fontWeight: 600 }}>{t.freighter ? '–' : r.eff}</td>
                <td style={{ textAlign: 'right' }}>
                  {t.eis ?? '\u2013'}
                  {(() => {
                    const d = designDatingLine(t, calYearRef);
                    return d && (
                      <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: d.color, whiteSpace: 'nowrap' }}
                            title={`A ${t.eis} design. Passengers mark it down 1 quality point a year from ${designDatesFrom(t)}, up to ${DESIGN_AGE_MAX_PENALTY} by ${t.eis + DESIGN_AGE_CAP_YEARS}.`}>
                        {d.text}
                      </span>
                    );
                  })()}
                </td>
                <td style={{ textAlign: 'right', color: r.age > 0 ? 'var(--yellow)' : 'var(--text-muted)' }}>
                  {r.age > 0 ? `${r.age}y used` : 'new'}
                </td>
                <td style={{ textAlign: 'right' }}>{formatMoney(r.maint)}</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(r.maintPer)}</td>
                <td style={{ textAlign: 'right' }} title={r.customers || undefined}>{r.worldFleet}</td>
                <td style={{ textAlign: 'right', color: r.worldOrders > 0 ? 'var(--yellow)' : 'var(--text-muted)' }}>{r.worldOrders}</td>
                <td style={{ textAlign: 'right', color: 'var(--accent)', fontWeight: 600 }}>{formatMoney(r.lease)}</td>
                <td style={{ textAlign: 'right' }}>
                  <span style={{ color: r.canAffordBuy ? 'var(--green)' : 'var(--text-dim)', fontWeight: 600 }}>
                    {formatMoney(r.buy)}
                  </span>
                  {r.discPct > 0 && <span className="market-chip market-chip-green">-{r.discPct}%</span>}
                </td>
                <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>{r.launch ? '—' : r.delivery === 0 ? 'Now' : `${r.delivery}w`}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <button
                    className="btn btn-primary"
                    style={{ fontSize: 11, padding: '4px 10px', marginRight: 6, opacity: r.leaseBlock ? 0.4 : 1, cursor: r.leaseBlock ? 'not-allowed' : 'pointer' }}
                    disabled={!!r.leaseBlock}
                    title={r.leaseBlock || undefined}
                    onClick={() => !r.leaseBlock && onCheckout({ typeId: t.id, mode: 'lease' })}
                  >
                    Lease
                  </button>
                  <button
                    className="btn"
                    style={{
                      fontSize: 11, padding: '4px 10px',
                      background: r.canAffordBuy ? 'rgba(63,185,80,0.15)' : 'var(--surface3)',
                      color: r.canAffordBuy ? 'var(--green)' : 'var(--text-dim)',
                      border: `1px solid ${r.canAffordBuy ? 'rgba(63,185,80,0.4)' : 'var(--border)'}`,
                      cursor: r.canAffordBuy ? 'pointer' : 'not-allowed',
                    }}
                    disabled={!r.canAffordBuy}
                    title={r.eraBlock || undefined}
                    onClick={() => r.canAffordBuy && onCheckout({ typeId: t.id, mode: 'buy' })}
                  >
                    {r.eraBlock ? (r.type.eis > (calYearRef ?? 0) ? `In service ${r.type.eis}` : 'Unavailable') : r.launch ? 'Launch order' : 'Buy'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

// Range as the maker quotes it, and the seats it is quoted at. A passenger type's
// headline range applies at its TYPICAL cabin; packed to the exit limit it flies
// less (payloadRangeMod in utils/simulation.js), and the tooltip says how much.
// Some types (DC-8-30, DC-6B, the small turboprops...) are quoted with every seat
// filled; they still say so, or the figure reads as missing its cabin.
function RangeValue({ type }) {
  const typical = type.freighter ? 0 : typicalSeatsOf(type);
  const seats   = type.seats ?? 0;
  const light   = typical > 0 && typical < seats;
  const full    = typical > 0 && typical >= seats;
  const title = light
    ? `${fmtKm(type.range)} with ${typical} seats, the cabin the maker quotes. Packed to all ${seats} seats: ${fmtKm(fullCabinRangeKm(type))}.`
    : `${fmtKm(type.range)} with all ${seats} seats filled: the maker quotes this type at full payload. A lighter cabin flies further.`;
  return (
    <>
      {fmtKm(type.range)}
      {(light || full) && (
        <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}
              title={title}>
          {light ? `at ${typical} seats` : `at all ${seats} seats`}
        </span>
      )}
    </>
  );
}

export default function Marketplace() {
  const { state, dispatch } = useGame();
  const confirm = useConfirm();
  const { cash, fleet, pendingOrders = [], year, week } = state;
  // Crew requirements are only meaningful where hiring has a lead time.
  const crewOn = state.crewPipeline === true;
  // Production lines (data/productionLines.js): factory lines shared with the
  // rivals, early slots at a premium, launch customers in era games.
  const linesWorld = state.productionLinesWorld === true;
  // Sandbox instant deliveries: every order arrives at signing (models/sandbox.js).
  const instantDel = instantDeliveryOn(state);
  const nowAbsWeek = absoluteWeek(year, week);
  const lineState  = useMemo(() => withLineBook(state, nowAbsWeek),
    [state.productionLinesWorld, state.productionLineScale, state.competitors, pendingOrders, nowAbsWeek]); // eslint-disable-line react-hooks/exhaustive-deps
  // Order board (every game): each rival's fleet and orders plus your own.
  const board = useMemo(() => soloFleetBoard(state, nowAbsWeek),
    [state.competitors, fleet, pendingOrders, state.airlineName, nowAbsWeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const customersTitle = (b) => (b?.customers ?? [])
    .filter(c => c.inService + c.onOrder > 0)
    .slice(0, 12)
    .map(c => `${c.self ? 'You' : c.name}: ${c.inService} flying${c.onOrder ? `, ${c.onOrder} on order` : ''}`)
    .join('\n');

  const [view, setView]                     = useState('browse'); // 'browse' | 'orders'
  const [cabinOrderIds, setCabinOrderIds]   = useState(null); // order ids → cabin designer
  const [activeCategory, setActiveCategory] = useState('All');
  const [activeMfr, setActiveMfr]           = useState('All');
  const [query, setQuery]                   = useState('');
  // Card gallery vs compact comparison table. Remembered across sessions.
  const [layout, setLayoutState] = useState(() => {
    try { return localStorage.getItem('market_layout') === 'table' ? 'table' : 'cards'; }
    catch { return 'cards'; }
  });
  function setLayout(l) {
    setLayoutState(l);
    try { localStorage.setItem('market_layout', l); } catch { /* private mode */ }
  }
  // Grouped by family (utils/marketFamilies.js): one tile per family, a tap
  // opens its variants. On unless the player turned it off; remembered.
  const [grouped, setGroupedState] = useState(() => {
    try { return localStorage.getItem('market_grouped') !== 'off'; } catch { return true; }
  });
  function setGrouped(on) {
    setGroupedState(on);
    try { localStorage.setItem('market_grouped', on ? 'on' : 'off'); } catch { /* private mode */ }
  }
  // Passenger / Cargo / All. Remembered.
  const [marketKind, setMarketKindState] = useState(() => {
    try { const k = localStorage.getItem('market_kind'); return MARKET_KINDS.includes(k) ? k : 'all'; } catch { return 'all'; }
  });
  function setMarketKind(k) {
    setMarketKindState(k);
    try { localStorage.setItem('market_kind', k); } catch { /* private mode */ }
  }
  // Families the player opened or closed by hand. Unset: closed, or open
  // while a search is typed (a search for "737-8" shows the type, not a tile).
  const [familyOpen, setFamilyOpen] = useState(() => new Map());
  const toggleFamily = (key, isOpen) => setFamilyOpen((m) => { const n = new Map(m); n.set(key, !isOpen); return n; });
  const [sort, setSort] = useState({ key: 'name', dir: 1 });
  // "Show only" chips (utils/marketFilters.js). Remembered across sessions, like
  // the layout: twenty years into an era save the list is long every visit.
  const [marketFilters, setMarketFiltersState] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('market_filters') ?? 'null');
      return { ...DEFAULT_MARKET_FILTERS, ...(saved && typeof saved === 'object' ? saved : {}) };
    } catch { return { ...DEFAULT_MARKET_FILTERS }; }
  });
  function toggleMarketFilter(key) {
    setMarketFiltersState(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem('market_filters', JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }

  // Checkout modal state: { typeId, mode: 'lease'|'buy' } or null
  const [checkout, setCheckout] = useState(null);

  async function handleCancelOrder(order) {
    // One refund function for the dialog and the reducer (models/lineBook.js).
    const terms     = orderCancelTerms(state, order, absoluteWeek(year, week));
    if (!terms.allowed) return;
    if (terms.rule === 'line') {
      const body = terms.forfeit > 0
        ? `The slot is ${terms.weeksOut} week${terms.weeksOut === 1 ? '' : 's'} away, so ${order.ownershipType === 'lease' ? 'the deposit is forfeit' : `${Math.round(terms.forfeitPct * 100)}% is forfeit`}: you get ${formatMoney(terms.refund)} back and lose ${formatMoney(terms.forfeit)}. The slot goes back on the line for anyone to take.`
        : `You get ${formatMoney(terms.refund)} back in full. The slot goes back on the line for anyone to take.`;
      if (await confirm({ title: `Cancel the order for ${order.name}?`, body, danger: true, confirmLabel: 'Cancel order' })) {
        dispatch({ type: 'CANCEL_ORDER', orderId: order.id });
      }
      return;
    }
    const staged    = hasPaymentSchedule(order);
    const hasRefund = order.ownershipType === 'owned' && order.totalPrice > 0;
    const refund    = terms.refund;
    const deposit = order.ownershipType === 'lease' ? (order.leaseDeposit ?? 0) : 0;
    const body = staged
      ? `You've paid ${formatMoney(amountPaid(order))} on this aircraft so far. The deposit is not refundable and paid instalments come back at 80%, so you'll be refunded ${formatMoney(refund)}. Nothing further will be charged.${terms.rule === 'staged' ? ' The slot goes back on the line for anyone to take.' : ''}`
      : hasRefund
      ? `You'll be refunded ${formatMoney(refund)} (a 5% cancellation fee applies).`
      : deposit > 0
        ? `Lease orders are free to cancel before delivery — your ${formatMoney(deposit)} security deposit is returned in full.`
        : `Lease orders are free to cancel before delivery.`;
    if (await confirm({ title: `Cancel the order for ${order.name}?`, body, danger: true, confirmLabel: 'Cancel order' })) {
      dispatch({ type: 'CANCEL_ORDER', orderId: order.id });
    }
  }

  async function handleCancelMany(orders) {
    const d = cancelOrdersDialog(state, orders);
    if (!d.allowed) {
      await confirm({ title: 'These orders are firm', body: d.body, confirmLabel: 'OK' });
      return;
    }
    if (await confirm({ title: d.title, body: d.body, danger: true, confirmLabel: `Cancel ${d.count} order${d.count === 1 ? '' : 's'}` })) {
      dispatch({ type: 'CANCEL_ORDER', orderIds: d.ids });
    }
  }

  const ownedCounts = fleet.reduce((acc, a) => {
    acc[a.typeId] = (acc[a.typeId] || 0) + 1;
    return acc;
  }, {});

  const pendingCounts = pendingOrders.reduce((acc, o) => {
    acc[o.typeId] = (acc[o.typeId] || 0) + 1;
    return acc;
  }, {});

  // The rate each tail SIGNED at, not the list rate in the type table: lease term
  // multipliers (1.15 / 1.00 / 0.90 / 0.83) stamp `a.weeklyLease` at signing, so
  // on almost every lease the two differ.
  const currentWeeklyLease = fleet.reduce((sum, a) => {
    const t = AIRCRAFT_TYPES.find(x => x.id === a.typeId);
    return sum + (a.ownershipType === 'lease' ? (a.weeklyLease ?? t?.weeklyLease ?? 0) : 0);
  }, 0);

  // This week's whole cash burn, from the canonical projection the Dashboard and
  // Finance both read — NOT lease rent alone. "Weeks of cash" below used to be
  // cash ÷ (existing rent + this lease's rent), which ignores fuel, crew,
  // maintenance, landing fees, overhead, loan payments and tax, i.e. most of what
  // actually empties the account.
  const marketProj = useProjection(state);
  const weeklyNetBurn = Math.max(0, -marketProj.netCash);

  const categories = ['All', ...AIRCRAFT_CATEGORIES];

  // Era game (src/data/era.js): types are locked until their entry into
  // service and vanish once no airworthy frames remain. Mirrors the reducer's
  // orderDenial() so a disabled button and a rejected action always agree.
  // Null in classic games.
  const calYear = calendarYear(state);
  // Announced type with the launch-customer window open (engine orderDenial
  // 'launch_only'): buyable on launch terms, never leasable.
  const launchInfo = (type) => {
    if (!linesWorld) return null;
    const lw = launchWindow(state, type);
    return lw?.open ? lw : null;
  };
  const eraLockReason = (type) => (launchInfo(type) ? null : marketLockReason(type, calYear));
  // Lease button only: vintage metal in a classic game is buy-only (mirrors
  // the reducer's leaseDenial()).
  // In era games lessors take a type only 10 years after it enters service.
  const leaseLockReason = (type) => (launchInfo(type)
    ? 'Launch customers buy outright: no lessor carries it before it flies'
    : marketLeaseLockReason(type, calYear));

  const mfrsInCategory = ['All', ...[...new Set(
    (activeCategory === 'All' ? AIRCRAFT_TYPES : AIRCRAFT_TYPES.filter(t => t.category === activeCategory))
      .map(t => t.manufacturer)
  )].sort()];

  const safeMfr = mfrsInCategory.includes(activeMfr) ? activeMfr : 'All';

  // The dated-design chip only exists in era worlds (classic designs never
  // date), so a remembered "on" can't hide anything in a classic save.
  const activeFilters = { ...marketFilters, hideDated: calYear != null && marketFilters.hideDated };
  // The families you fly or have on order (utils/marketFilters.js). The chip
  // only exists once there is something to narrow to.
  const ownedFamilies = useMemo(() => ownedFamilyIds(fleet, pendingOrders), [fleet, pendingOrders]);
  const filterChips = [
    ...(ownedFamilies.size > 0 ? [{ key: 'yourFamilies', label: 'Your families',
      title: 'Show only the aircraft families you already fly or have on order — your types plus their stretches, shrinks and freighters, which share your crews\' type ratings and your maintenance set-up.' }] : []),
    { key: 'inProduction', label: 'In production',
      title: 'Hide types whose production line has closed — they can only be bought second-hand.' },
    ...(calYear != null ? [{ key: 'hideDated', label: 'Hide dated designs',
      title: 'Hide designs passengers already mark down for age (the "Dated design" badge).' }] : []),
    { key: 'leasable', label: 'Leasable now',
      title: 'Show only types a lessor will lease you right now.' },
  ];

  const groupKinds = groupBrands(state).map(b => b.kind);
  // The Passenger / Cargo switch only where both are on sale to this airline
  // (a cargo-only airline sees freighters and nothing else anyway).
  const canFly = (t) => groupKinds.some(k => kindAllowsType(k, t));
  const showKindSwitch = AIRCRAFT_TYPES.some(t => t.freighter && canFly(t)) && AIRCRAFT_TYPES.some(t => !t.freighter && canFly(t));
  const kindChoice = showKindSwitch ? marketKind : 'all';
  const q = query.trim().toLowerCase();
  const filtered = AIRCRAFT_TYPES.filter(t =>
    // Era: show what flies now plus what's announced for the next three years
    // (locked rows), hide types whose last frames have left the market.
    (calYear == null ? t.withdrawnYear == null : ((t.eis ?? 0) <= calYear + 3 && aircraftAvailability(t, calYear) !== 'expired')) &&
    (activeCategory === 'All' || t.category === activeCategory) &&
    (safeMfr        === 'All' || t.manufacturer === safeMfr) &&
    (!q || `${t.manufacturer} ${t.name} ${t.category}`.toLowerCase().includes(q)) &&
    passesMarketFilters(t, calYear, activeFilters, { ownedFamilies }) &&
    passesMarketKind(t, kindChoice) &&
    // Pax or cargo airlines: only aircraft some airline in the group can fly
    // (models/brands.js).
    groupKinds.some(k => kindAllowsType(k, t))
  );
  // ~200 cards, each with a photo: build them a slice per frame (and load the
  // photos only as they scroll into view) instead of all in one click.
  // What the card grid shows: every type, or (grouped) a tile per family with
  // more than one variant on show — open families list their variants — and
  // a family of one as its ordinary card.
  const familyGroups = grouped ? groupMarketByFamily(filtered) : null;
  const gridItems = familyGroups
    ? familyGroups.map(g => (g.types.length === 1
        ? { kind: 'card', type: g.types[0] }
        : { kind: 'family', group: g, open: familyOpen.has(g.key) ? familyOpen.get(g.key) : q !== '' }))
    : filtered.map(type => ({ kind: 'card', type }));
  const shownCards = useProgressiveCount(gridItems.length, {
    first: 24, step: 24,
    resetKey: `${layout}|${activeCategory}|${safeMfr}|${q}|${JSON.stringify(activeFilters)}|${kindChoice}|${grouped}`,
  });

  // One aircraft's card (the Market grid and an open family's variants).
  const renderCard = (type) => {
    const currentAbsWeek = absoluteWeek(year, week);
    // Runway AFTER signing this lease: the burn the projection already sees
    // (which includes every lease currently on the books) plus this one's
    // rent. A profitable airline has no runway problem — Infinity, same as
    // the Dashboard's own "weeks of cash".
    const newWeeklyTotal = weeklyNetBurn + eraWeeklyLease(type, calYear);
    const weeksOfCash    = newWeeklyTotal > 0 ? Math.floor(cash / newWeeklyTotal) : Infinity;
    const catColor       = CAT_COLORS[type.category] || '#93a4ba';
    const cashWarning    = isFinite(weeksOfCash) && weeksOfCash < 4;

    const alreadyOwned  = ownedCounts[type.id] || 0;
    const onOrder       = pendingCounts[type.id] || 0;
    const discount      = 0;
    const buyPrice      = effectivePurchasePrice(type, 1, calYear);   // era new-build premium while the line is open
    const discPct       = Math.round(discount * 100);
    const effScore      = efficiencyScore(type) ?? 0;
    const effRaw        = (seatEfficiency(type) ?? 0).toFixed(2);
    const eraLock       = eraLockReason(type);
    const leaseLock     = leaseLockReason(type);
    const canAffordBuy  = cash >= buyPrice && !eraLock;
    const effColor      = effScore >= 70 ? 'var(--green)' : effScore >= 40 ? 'var(--yellow)' : 'var(--red)';

    // Delivery note. Production lines: the next slot at list price on the
    // shared line (rivals' orders included), plus the earliest slot.
    const launch        = launchInfo(type);
    const ls            = linesWorld && !launch && !instantDel ? lineStatus(lineState, type, currentAbsWeek) : null;
    const deliveryIn    = ls ? ls.nextStandard - currentAbsWeek : nextDeliveryWeeks(type, pendingOrders, currentAbsWeek);
    const boardRow      = board[type.id];
    const boardAirlines = (boardRow?.customers ?? []).filter(c => c.inService + c.onOrder > 0);

    const hasOptions = (type.configOptions?.engines?.length > 1) || !!type.configOptions?.wingtips;

    return (
      <div className="aircraft-market-card" key={type.id}>
        {/* Photo banner */}
        <div className="aircraft-photo-wrap">
          <AircraftPhoto src={type.image} alt={type.name} category={type.category} />
          <div className="aircraft-photo-overlay">
            <span
              className="aircraft-cat-badge"
              style={{ background: `${catColor}25`, color: catColor, border: `1px solid ${catColor}50` }}
            >
              {typeLabel(type)}
            </span>
            {eraLock && (
              <span className="badge" title={eraLock} style={{
                marginLeft: 6,
                background: 'rgba(210,153,34,0.2)', color: 'var(--yellow)',
                border: '1px solid rgba(210,153,34,0.4)',
              }}>
                <Glyph e="🔒" /> {type.eis > calYear ? `Not yet in service · ${type.eis}` : 'No frames left'}
              </span>
            )}
            {!eraLock && (() => {
              // Era worlds: passengers mark down an old DESIGN (years since
              // EIS), not just an old airframe — flag it before the purchase.
              const d = designAgeBadge(type, calYear);
              return d && (
                <span className="badge" title={d.title} style={{
                  marginLeft: 6,
                  background: d.pts < 0 ? 'rgba(248,81,73,0.15)' : 'rgba(210,153,34,0.15)',
                  color: d.pts < 0 ? 'var(--red)' : 'var(--yellow)',
                  border: `1px solid ${d.pts < 0 ? 'rgba(248,81,73,0.4)' : 'rgba(210,153,34,0.4)'}`,
                }}>{d.label}</span>
              );
            })()}
            {launch && (
              <span className="badge" title={`Announced for ${type.eis}. Launch customers may order until ${deliveryDateLabel(launch.closesAbs)}.`} style={{
                marginLeft: 6,
                background: 'rgba(163,113,247,0.2)', color: '#a98bff',
                border: '1px solid rgba(163,113,247,0.45)',
              }}>
                <Glyph e="🚀" /> Launch customers · until {deliveryDateLabel(launch.closesAbs)}
              </span>
            )}
            {alreadyOwned > 0 && (
              <span className="badge badge-blue" style={{ marginLeft: 6 }}>{alreadyOwned} in fleet</span>
            )}
            {onOrder > 0 && (
              <span className="badge" style={{
                marginLeft: 4,
                background: 'rgba(210,153,34,0.2)', color: 'var(--yellow)',
                border: '1px solid rgba(210,153,34,0.4)',
              }}>
                {onOrder} on order
              </span>
            )}
          </div>
        </div>

        {/* Card body */}
        <div className="aircraft-market-body">
          {/* Title */}
          <div style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', rowGap: 2 }}>
              <span style={{ fontWeight: 700, fontSize: 17 }}>{type.name}</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {type.manufacturer}
                {type.eis != null && <span title="Year the type entered service"> · Introduced {type.eis}</span>}
              </span>
            </div>
            <div className="amc-desc" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, lineHeight: 1.5 }}>
              {type.description}
            </div>
          </div>

          {/* Stat pills */}
          <div className="aircraft-stat-row">
            <div className="aircraft-stat-pill">
              <span className="aircraft-stat-pill-label">{type.freighter ? 'Payload' : 'Seats'}</span>
              <span className="aircraft-stat-pill-value">{type.freighter ? `${fmtT(type.payloadTonnes)}` : type.seats}</span>
            </div>
            <div className="aircraft-stat-pill">
              <span className="aircraft-stat-pill-label">Range</span>
              <span className="aircraft-stat-pill-value"><RangeValue type={type} /></span>
            </div>
            <div className="aircraft-stat-pill" title="Cruise speed. Block time is flight time plus turnaround, so this is what caps how many rotations a week the frame can fly.">
              <span className="aircraft-stat-pill-label">Cruise</span>
              <span className="aircraft-stat-pill-value">{fmtKmh(cruiseSpeedKmh(type))}</span>
            </div>
            <div className="aircraft-stat-pill">
              <span className="aircraft-stat-pill-label">Runway</span>
              <span className="aircraft-stat-pill-value">{type.runwayFt ? `${fmtFt(type.runwayFt)}` : '–'}</span>
            </div>
            {!type.freighter && (
              <div className="aircraft-stat-pill">
                <span className="aircraft-stat-pill-label">Fuel burn</span>
                <span className="aircraft-stat-pill-value">{type.fuelBurnPer100km.toFixed(0)} L/100km</span>
              </div>
            )}
            <div className="aircraft-stat-pill">
              <span className="aircraft-stat-pill-label">{type.freighter ? 'Fuel/tonne' : 'L/seat/100km'}</span>
              <span className="aircraft-stat-pill-value">
                {type.freighter
                  ? (type.fuelBurnPer100km / type.payloadTonnes).toFixed(2)
                  : (type.fuelBurnPer100km / type.seats).toFixed(2)}
              </span>
            </div>
            <div className="aircraft-stat-pill">
              <span className="aircraft-stat-pill-label">Maint/wk</span>
              <span className="aircraft-stat-pill-value">{formatMoney(deliveredMaint(type, calYear))}</span>
            </div>
            <div className="aircraft-stat-pill" title="Weekly maintenance as delivered, spread across capacity. The fuel bar below does not include it.">
              <span className="aircraft-stat-pill-label">{type.freighter ? 'Maint/tonne' : 'Maint/seat'}</span>
              <span className="aircraft-stat-pill-value">
                {formatMoney(deliveredMaint(type, calYear) / (type.freighter ? (type.payloadTonnes || 1) : (type.seats || 1)))}
              </span>
            </div>
          </div>

          {/* Fuel-per-seat bar — passenger aircraft only (freighters have no seat metric).
              FUEL ONLY: seatEfficiency() is fuelCostPerKm/seats and nothing else. Maintenance,
              crew and ownership are excluded, so this is NOT a total-cost ranking — a 10-year-old
              widebody can top the bar and still bill 1.7x the maintenance per seat of the
              narrowbody under it (767-300ER $598/seat/wk vs 737-800 $360, at 95 and 94 on this
              scale). Label it for what it measures; the Maint/seat pill above carries the rest. */}
          {!type.freighter && (
            <div style={{ marginTop: 10, marginBottom: 4 }} title="Fuel cost per seat only — maintenance, crew and ownership are not included.">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Fuel per seat</span>
                <span style={{ fontSize: 11, color: effColor, fontWeight: 600 }}>
                  {effScore}/100 · ${effRaw} fuel/seat/100km
                </span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: 'var(--surface3)', overflow: 'hidden' }}>
                <div style={{ height: '100%', borderRadius: 2, width: `${effScore}%`, background: effColor, transition: 'width 0.3s' }} />
              </div>
            </div>
          )}

          {/* Crew required — the answer to "how many staff does this need?".
              Shown in PEOPLE (see CREW_PER_UNIT in labor.js): the engine sizes crew in
              narrowbody-equivalents, which is why an A319 scores 0.9, and printing that
              index on a shop card is what made players think the model was broken.
              Only in worlds running the crew pipeline — elsewhere crew is instant and
              the number would be trivia. */}
          {crewOn && (
            <div className="amc-crew" style={{ marginTop: 10, padding: '7px 9px', borderRadius: 4, background: 'var(--surface2)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>
                Crew required for one {type.name}
                <InfoTip text={`Staffing for one airframe, sized on aircraft size. Hire before you order: pilots take ${CREW_LEAD_WEEKS.pilots} weeks to train, cabin crew ${CREW_LEAD_WEEKS.cabinCrew}, maintenance ${CREW_LEAD_WEEKS.maintenanceTeam}, ramp ${CREW_LEAD_WEEKS.groundStaff}.`} />
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }}>
                {LABOR_GROUPS.map(g => (
                  <span key={g.id} style={{ color: 'var(--text)' }}>
                    <strong>{crewBodiesForAircraft(g.id, type)}</strong>
                    <span style={{ color: 'var(--text-muted)' }}> {g.name.toLowerCase()}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Config options badge */}
          {hasOptions && (
            <div style={{ marginTop: 8 }}>
              <span style={{
                fontSize: 11, padding: '2px 8px', borderRadius: 4,
                background: 'rgba(163,113,247,0.12)', color: '#a98bff',
                border: '1px solid rgba(163,113,247,0.3)',
              }}>
                <Glyph e="⚙" /> Engine &amp; wingtip options available
              </span>
            </div>
          )}

          {/* Launch-customer terms (era production-line games) */}
          {launch && (
            <div style={{
              marginTop: 8, padding: '7px 9px', borderRadius: 4, fontSize: 11, lineHeight: 1.5,
              background: 'rgba(163,113,247,0.10)', border: '1px solid rgba(163,113,247,0.3)',
            }}>
              <strong><Glyph e="🚀" /> Launch customers wanted.</strong>{' '}
              Announced for {type.eis}. Order at least {launch.minQty}{launch.built ? ` (${launch.built.toLocaleString()} ever built)` : ''} by {deliveryDateLabel(launch.closesAbs)}, paid in full when you order:{' '}
              {Math.round(launch.discount * 100)}% off on top of the bulk discount (up to {Math.round(MAX_TOTAL_DISCOUNT * 100)}% in all),
              first deliveries January {type.eis}, then one every {lineGapWeeks(lineOf(type))} weeks or more. Launch orders are firm.
            </div>
          )}

          {/* Delivery note */}
          {!launch && (
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
              <Glyph e="📅" /> {instantDel ? <><strong>Delivered at signing</strong> (sandbox)</> : <>Delivery in <strong>{deliveryIn} week{deliveryIn !== 1 ? 's' : ''}</strong>
              {ls ? ' at list price' : onOrder > 0 ? ` (${onOrder} already queued)` : ''}</>}
            </div>
          )}
          {ls && (
            <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-muted)' }}
                 title={`One shared line for the whole family. ${ls.capacity} aircraft a week for you and every rival; your own deliveries arrive at least ${ls.gap} week${ls.gap === 1 ? '' : 's'} apart.`}>
              <Glyph e="🏭" /> {ls.name} line · {ls.capacity}/wk · {Math.round(ls.utilisation26 * 100)}% booked next 26 wks
              {ls.nextOpen < ls.nextStandard && (
                <> · earliest {ls.nextOpen - currentAbsWeek}w at +{Math.round(slotPremiumPct(type, ls.nextOpen, currentAbsWeek) * 100)}%</>
              )}
            </div>
          )}

          {/* World order board */}
          <details style={{ marginTop: 4, fontSize: 11, color: 'var(--text-muted)' }}>
            <summary style={{ cursor: boardAirlines.length ? 'pointer' : 'default', listStyle: boardAirlines.length ? undefined : 'none' }}>
              <Glyph e="🌍" /> World: <strong>{boardRow?.inService ?? 0}</strong> flying · <strong>{boardRow?.onOrder ?? 0}</strong> on order
              {boardAirlines.length > 0 && ` · ${boardAirlines.length} airline${boardAirlines.length === 1 ? '' : 's'}`}
            </summary>
            {boardAirlines.length > 0 && (
              <div style={{ marginTop: 4, paddingLeft: 18, display: 'grid', gap: 2 }}>
                {boardAirlines.slice(0, 12).map(c => (
                  <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, color: c.self ? 'var(--accent)' : 'var(--text)' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.self ? 'You' : c.name}</span>
                    <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {c.inService} flying{c.onOrder > 0 ? ` · ${c.onOrder} on order` : ''}
                    </span>
                  </div>
                ))}
                {boardAirlines.length > 12 && <div>+{boardAirlines.length - 12} more</div>}
              </div>
            )}
          </details>
          {deliveredAgeYears(type, calYear) > 0 && (
            <div style={{ marginTop: 4, fontSize: 11, color: 'var(--yellow)' }}>
              <Glyph e="🕐" /> {calYear == null && isVintage(type) ? `Vintage — line closed ${type.oop}, the youngest frame left arrives` : 'Out of production — arrives'}{' '}
              <strong>{`${deliveredAgeYears(type, calYear)} years old`}</strong>
              {`, so maintenance already bills at `}
              {`${(deliveredMaint(type, calYear) / (type.baseMaintenancePerWk || 1)).toFixed(2)}x base `}
              {`and climbs faster from here.`}
            </div>
          )}

          {/* Acquisition footer */}
          <div style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>

            {/* Lease row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                  <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent)' }}>
                    {formatMoney(eraWeeklyLease(type, calYear))}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>/wk</span>
                </div>
                <div style={{ fontSize: 11, color: cashWarning ? 'var(--red)' : 'var(--text-muted)', marginTop: 1 }}>
                  {isFinite(weeksOfCash)
                    ? <>{weeksOfCash} wks runway{cashWarning && <> <Glyph e="⚠" size={11} /></>}</>
                    : 'No lease costs yet'}
                </div>
              </div>
              <button
                className="btn btn-primary aircraft-lease-btn"
                style={leaseLock ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
                disabled={!!leaseLock}
                title={leaseLock || undefined}
                onClick={() => !leaseLock && setCheckout({ typeId: type.id, mode: 'lease' })}
              >
                {leaseLock ? <><Glyph e="🔒" /> {leaseLock}</> : 'Lease →'}
              </button>
            </div>

            {/* Buy row */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              paddingTop: 8, borderTop: '1px solid var(--border-subtle)',
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 18, fontWeight: 700, color: canAffordBuy ? 'var(--green)' : 'var(--text-dim)' }}>
                    {formatMoney(buyPrice)}
                  </span>
                  {discPct > 0 && (
                    <span style={{
                      fontSize: 10, fontWeight: 700, padding: '1px 5px', borderRadius: 4,
                      background: 'rgba(63,185,80,0.15)', color: 'var(--green)',
                      border: '1px solid rgba(63,185,80,0.3)',
                    }}>
                      -{discPct}% fleet
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                  buy outright · no weekly lease
                </div>
              </div>
              <button
                className="btn aircraft-lease-btn"
                style={{
                  background: canAffordBuy ? 'rgba(63,185,80,0.15)' : 'var(--surface3)',
                  color: canAffordBuy ? 'var(--green)' : 'var(--text-dim)',
                  border: `1px solid ${canAffordBuy ? 'rgba(63,185,80,0.4)' : 'var(--border)'}`,
                  cursor: canAffordBuy ? 'pointer' : 'not-allowed',
                }}
                disabled={!canAffordBuy}
                title={eraLock || undefined}
                onClick={() => canAffordBuy && setCheckout({ typeId: type.id, mode: 'buy' })}
              >
                {eraLock ? (type.eis > calYear ? `In service ${type.eis}` : 'Unavailable') : !canAffordBuy ? 'Can\'t afford' : launch ? 'Launch order →' : 'Buy →'}
              </button>
            </div>

          </div>
        </div>
      </div>
    );
  };

  // A family's tile. Closed: one card-sized tile with the family's ranges.
  // Open: a full-width band with the family's variants as ordinary cards.
  const renderFamily = ({ group, open }) => {
    const sum = familySummary(group.types, {
      leaseOf: (t) => eraWeeklyLease(t, calYear),
      ownedOf: (t) => (ownedCounts[t.id] || 0) + (pendingCounts[t.id] || 0),
    });
    const lead = group.types.find(t => t.image) ?? group.types[0];
    const range = (r, f) => (r ? (r[0] === r[1] ? f(r[0]) : `${f(r[0])}–${f(r[1])}`) : null);
    const facts = [
      sum.seats && `${range(sum.seats, String)} seats`,
      sum.payload && `${range(sum.payload, (v) => fmtT(v))} payload`,
      sum.range && `${range(sum.range, (v) => fmtKm(v))}`,
    ].filter(Boolean).join(' · ');
    const lease = sum.lease ? `${range(sum.lease, formatMoney)}/wk lease` : null;
    const head = (
      <>
        <span className="market-family-name">{group.name}</span>
        <span className="market-family-count">{sum.count} variants{sum.freighters > 0 && sum.freighters < sum.count ? ` · ${sum.freighters} freighter${sum.freighters === 1 ? '' : 's'}` : ''}</span>
        {sum.owned > 0 && <span className="market-family-owned" title="Aircraft of this family you fly or have on order">{sum.owned} in your fleet</span>}
      </>
    );
    if (!open) {
      return (
        <button type="button" className="market-family-tile" key={`fam:${group.key}`}
          onClick={() => toggleFamily(group.key, false)} aria-expanded="false"
          title={`Show the ${sum.count} ${group.name} variants`}>
          <div className="aircraft-photo-wrap">
            <AircraftPhoto src={lead.image} alt={group.name} category={lead.category} />
          </div>
          <div className="market-family-body">
            <div className="market-family-head">{head}</div>
            {facts && <div className="market-family-facts">{facts}</div>}
            {lease && <div className="market-family-facts">{lease}</div>}
            <div className="market-family-cta">Show variants ▾</div>
          </div>
        </button>
      );
    }
    return (
      <div className="market-family-open" key={`fam:${group.key}`}>
        <button type="button" className="market-family-bar" onClick={() => toggleFamily(group.key, true)} aria-expanded="true"
          title={`Fold the ${group.name} variants back into one tile`}>
          <span className="market-family-caret">▾</span>
          <span className="market-family-head">{head}</span>
          {facts && <span className="market-family-facts">{facts}</span>}
        </button>
        <div className="aircraft-market-grid market-family-variants">
          {group.types.map(renderCard)}
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* Subtabs: Browse Market / Orders & Deliveries */}
      <div className="category-tabs" style={{ marginBottom: 20 }}>
        <button
          className={`category-tab ${view === 'browse' ? 'active' : ''}`}
          style={{ fontSize: 13, padding: '9px 18px' }}
          onClick={() => setView('browse')}
        >
          <span style={{ marginRight: 6, display: 'inline-flex' }}><Glyph e="🛒" size={14} /></span>
          Browse Market
        </button>
        <button
          className={`category-tab ${view === 'orders' ? 'active' : ''}`}
          style={{ fontSize: 13, padding: '9px 18px' }}
          onClick={() => setView('orders')}
        >
          <span style={{ marginRight: 6, display: 'inline-flex' }}><Glyph e="📦" size={14} /></span>
          Orders &amp; Deliveries
          {pendingOrders.length > 0 && (
            <span style={{
              marginLeft: 7, fontSize: 10, fontWeight: 700,
              padding: '1px 7px', borderRadius: 10,
              background: 'rgba(210,153,34,0.2)', color: 'var(--yellow)',
              border: '1px solid rgba(210,153,34,0.4)',
            }}>
              {pendingOrders.length}
            </span>
          )}
        </button>
      </div>

      {view === 'orders' && (
        <OrdersTab
          pendingOrders={pendingOrders}
          year={year}
          week={week}
          onCancel={handleCancelOrder}
          onCancelMany={handleCancelMany}
          onRename={(order, name) => dispatch({ type: 'RENAME_ORDER', orderId: order.id, name })}
          onEditCabin={(order) => setCabinOrderIds([order.id])}
          onBrowse={() => setView('browse')}
          linesWorld={linesWorld}
        />
      )}
      {cabinOrderIds && (
        <FleetConfig orderIds={cabinOrderIds} onClose={() => setCabinOrderIds(null)} />
      )}

      {view === 'browse' && (
      <>
      {/* Header + category filter */}
      <div style={{ marginBottom: 20 }}>
        <FoldOnPhone id="market" label="How ordering works">
        <div style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 14 }}>
          Order aircraft to grow your fleet. Nothing arrives the week you order it: each type quotes its own delivery wait, shortest for turboprops and longest for the biggest jets.
        </div>
        </FoldOnPhone>

        {/* Search + view toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
            <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)', fontSize: 13, pointerEvents: 'none' }}>
              <Glyph e="🔍" size={13} />
            </span>
            <input
              type="search"
              className="form-input"
              placeholder="Search aircraft or manufacturer…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={{ width: '100%', paddingLeft: 32, fontSize: 13 }}
              aria-label="Search aircraft"
            />
          </div>
          <div className="market-view-toggle" role="group" aria-label="Market layout">
            <button
              className={layout === 'cards' ? 'active' : ''}
              onClick={() => setLayout('cards')}
              title="Card view with photos"
            >
              ▦ Cards
            </button>
            <button
              className={layout === 'table' ? 'active' : ''}
              onClick={() => setLayout('table')}
              title="Compact table for comparing aircraft"
            >
              ☰ Table
            </button>
          </div>
          {layout === 'cards' && (
            <button type="button" className={`market-group-toggle ${grouped ? 'active' : ''}`} aria-pressed={grouped}
              onClick={() => setGrouped(!grouped)}
              title={grouped ? 'Showing one tile per aircraft family. Click to list every variant instead.' : 'Group the aircraft into families (Boeing 737, Airbus A320…), one tile each.'}>
              {grouped ? '✓ ' : ''}Group by family
            </button>
          )}
          {showKindSwitch && (
            <div className="market-view-toggle" role="group" aria-label="Passenger or cargo aircraft">
              {MARKET_KINDS.map(k => (
                <button key={k} className={kindChoice === k ? 'active' : ''} aria-pressed={kindChoice === k}
                  onClick={() => setMarketKind(k)}>
                  {MARKET_KIND_LABELS[k]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Filter by type
          </span>
          <InfoTip side="bottom" text="Tap a category to show only that class of aircraft, then use the manufacturer pills below to narrow further. Pick 'All' to clear a filter." />
        </div>
        <div className="category-tabs">
          {categories.map(cat => {
            const isActive = activeCategory === cat;
            const color = CAT_COLORS[cat];
            return (
              <button
                key={cat}
                className={`category-tab ${isActive ? 'active' : ''}`}
                style={isActive && color ? { color, borderBottomColor: color } : {}}
                onClick={() => { setActiveCategory(cat); setActiveMfr('All'); }}
              >
                {cat !== 'All' && <span style={{ marginRight: 5, display: 'inline-flex' }}><Glyph e={CAT_ICONS[cat]} size={13} /></span>}
                {CAT_LABELS[cat] || cat}
              </button>
            );
          })}
        </div>

        {/* Manufacturer filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, marginBottom: 2 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Filter by manufacturer
          </span>
        </div>
        {/* Phones: one drop-down instead of the wall of chips (~40 makers, 358px
            tall): mfr-select shows and mfr-chips hides below 640px (index.css). */}
        <select className="form-select mfr-select" value={safeMfr} onChange={e => setActiveMfr(e.target.value)}
          aria-label="Filter by manufacturer">
          {mfrsInCategory.map(mfr => <option key={mfr} value={mfr}>{mfr}</option>)}
        </select>
        <div className="mfr-chips" style={{
          display: 'flex', gap: 6, flexWrap: 'wrap',
          paddingBottom: 4, marginTop: 6,
        }}>
          {mfrsInCategory.map(mfr => {
            const isActive = safeMfr === mfr;
            return (
              <button
                key={mfr}
                onClick={() => setActiveMfr(mfr)}
                style={{
                  flexShrink: 0, padding: '4px 12px', borderRadius: 20,
                  border: isActive ? '1px solid var(--accent)' : '1px solid var(--border)',
                  background: isActive ? 'rgba(56,139,253,0.15)' : 'var(--surface2)',
                  color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                  fontSize: 12, fontWeight: isActive ? 600 : 400,
                  cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s',
                }}
              >
                {mfr}
              </button>
            );
          })}
        </div>

        {/* Show-only filters (utils/marketFilters.js) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, marginBottom: 2 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Show only
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingBottom: 4, marginTop: 6 }}>
          {filterChips.map(({ key, label, title }) => {
            const isActive = !!activeFilters[key];
            return (
              <button
                key={key}
                title={title}
                aria-pressed={isActive}
                data-market-filter={key}
                onClick={() => toggleMarketFilter(key)}
                style={{
                  flexShrink: 0, padding: '4px 12px', borderRadius: 20,
                  border: isActive ? '1px solid var(--accent)' : '1px solid var(--border)',
                  background: isActive ? 'rgba(56,139,253,0.15)' : 'var(--surface2)',
                  color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                  fontSize: 12, fontWeight: isActive ? 600 : 400,
                  cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s',
                }}
              >
                {isActive ? '✓ ' : ''}{label}
              </button>
            );
          })}
        </div>
      </div>

      {/* No matches */}
      {filtered.length === 0 && (
        <div style={{
          textAlign: 'center', padding: '48px 20px',
          background: 'var(--surface2)', border: '1px dashed var(--border)', borderRadius: 10,
        }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>No aircraft match</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            Try a different search term or clear the filters above.
          </div>
        </div>
      )}

      {/* Comparison table */}
      {layout === 'table' && filtered.length > 0 && (() => {
        const nowAbs = absoluteWeek(year, week);
        const rows = filtered.map(type => {
          const alreadyOwned  = ownedCounts[type.id] || 0;
          const onOrder       = pendingCounts[type.id] || 0;
          const buyPrice      = effectivePurchasePrice(type, 1, calYear);   // era new-build premium while the line is open
          const effScore      = efficiencyScore(type) ?? 0;
          return {
            type,
            name:     type.name,
            seats:    type.freighter ? (type.payloadTonnes ?? 0) : type.seats,
            range:    type.range,
            speed:    cruiseSpeedKmh(type),
            runway:   type.runwayFt ?? 0,
            eis:      type.eis ?? 0,
            fuel:     type.freighter
              ? type.fuelBurnPer100km / (type.payloadTonnes || 1)
              : type.fuelBurnPer100km / (type.seats || 1),
            eff:      effScore,
            effColor: effScore >= 70 ? 'var(--green)' : effScore >= 40 ? 'var(--yellow)' : 'var(--red)',
            age:      deliveredAgeYears(type, calYear),
            maint:    deliveredMaint(type, calYear),
            maintPer: deliveredMaint(type, calYear) / (type.freighter ? (type.payloadTonnes || 1) : (type.seats || 1)),
            lease:    eraWeeklyLease(type, calYear),
            buy:      buyPrice,
            discPct:  0,
            delivery: instantDel && !launchInfo(type) ? 0
              : linesWorld && !launchInfo(type)
              ? lineStatus(lineState, type, nowAbs).nextStandard - nowAbs
              : nextDeliveryWeeks(type, pendingOrders, nowAbs),
            worldFleet:  board[type.id]?.inService ?? 0,
            worldOrders: board[type.id]?.onOrder ?? 0,
            customers:   customersTitle(board[type.id]),
            launch:      !!launchInfo(type),
            owned:    alreadyOwned,
            onOrder,
            canAffordBuy: cash >= buyPrice && !eraLockReason(type),
            eraBlock: eraLockReason(type),
            leaseBlock: leaseLockReason(type),
            catColor: CAT_COLORS[type.category] || '#93a4ba',
          };
        });
        return <MarketTable rows={rows} sort={sort} setSort={setSort} onCheckout={setCheckout} calYearRef={calYear} />;
      })()}

      {/* Aircraft grid */}
      {layout === 'cards' && filtered.length > 0 && (
      <div className="aircraft-market-grid">
        {gridItems.slice(0, shownCards).map(item => (item.kind === 'card' ? renderCard(item.type) : renderFamily(item)))}
      </div>
      )}
      </>
      )}

      {/* Checkout modal */}
      {checkout && (
        <AircraftCheckout
          typeId={checkout.typeId}
          mode={checkout.mode}
          onClose={() => setCheckout(null)}
        />
      )}
    </div>
  );
}
