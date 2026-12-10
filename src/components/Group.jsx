// ─────────────────────────────────────────────────────────────────────────────
// GROUP — the airlines in the player's group (subsidiaries design §9–§11)
//
// Airline cards, the next slot and progress toward it, founding a new
// airline, last week's P&L per airline + Holding + Group, and moving idle
// aircraft between airlines. Engine: models/brands.js, models/brandFinance.js.
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState } from 'react';
import { useGame } from '../store/GameContext.jsx';
import { AIRPORTS, COUNTRY_NAMES } from '../data/airports.js';
import { getAircraftType } from '../data/aircraft.js';
import { outstandingBalance } from '../data/credit.js';
import {
  groupBrands, brandView, brandIdOf, kindLabel, unlockedSlots, nextSlot, groupNetCash,
  foundingCost, checkFounding, brandAdminWeekly, transferDenial, transferTerms,
  START_BRAND_ID, MAX_BRANDS, SLOT_THRESHOLDS, brandReputations,
  mergeDenial, mergeTerms, MERGE_FEE_PER_AIRCRAFT,
} from '../models/brands.js';
import { calcReputation } from '../models/reputation.js';
import { stateLoyaltyReputationBonus, fleetAvgUtilization } from '../utils/simulation.js';
import { scopedFinancialHistory } from '../models/brandFinance.js';

const money = (v) => {
  const n = Number(v) || 0, a = Math.abs(n), sign = n < 0 ? '−' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}k`;
  return `${sign}$${Math.round(a)}`;
};
const countryName = (c) => COUNTRY_NAMES?.[c] ?? c ?? '—';
const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 16 };
const muted = { color: 'var(--text-muted)', fontSize: 12 };

export default function Group() {
  const { state, dispatch } = useGame();
  const brands = groupBrands(state);
  const views = brands.map(b => brandView(state, b.id));
  const netCash = groupNetCash(state, outstandingBalance);
  const slots = unlockedSlots(state);
  const next = nextSlot(state);
  const canFound = brands.length < slots && brands.length < MAX_BRANDS;

  const countsByBrand = useMemo(() => {
    const out = Object.fromEntries(brands.map(b => [b.id, { fleet: 0, routes: 0 }]));
    for (const a of state.fleet ?? []) { const id = brandIdOf(a); if (out[id]) out[id].fleet++; }
    const owner = new Map((state.fleet ?? []).map(a => [a.id, brandIdOf(a)]));
    for (const r of [...(state.routes ?? []), ...(state.cargoRoutes ?? [])]) {
      const id = r.brandId ?? owner.get(r.aircraftId) ?? START_BRAND_ID;
      if (out[id]) out[id].routes++;
    }
    return out;
  }, [state.fleet, state.routes, state.cargoRoutes, brands]);

  // Each airline's own reputation (models/brands.js): its cabins, fleet age
  // and network; morale, profit and the loyalty programme are the group's.
  const repByBrand = useMemo(() => {
    try {
      return brandReputations(state, calcReputation, stateLoyaltyReputationBonus(state),
        fleetAvgUtilization(state.fleet ?? [], [...(state.routes ?? []), ...(state.cargoRoutes ?? [])]));
    } catch { return null; }
  }, [state]);

  return (
    <div className="page" style={{ padding: 16, display: 'grid', gap: 16 }}>
      <div>
        <h1 style={{ margin: 0 }}>Group</h1>
        <div style={muted}>
          Your holding company's airlines. Net cash {money(netCash)} · {brands.length} of {slots} airline{slots === 1 ? '' : 's'} open
        </div>
      </div>

      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
        {views.map(v => {
          const last = scopedFinancialHistory(state, v.id).at(-1);
          const c = countsByBrand[v.id] ?? { fleet: 0, routes: 0 };
          const admin = brandAdminWeekly(state, v);
          return (
            <div key={v.id} style={card} data-group-airline={v.id}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{v.name}{v.code ? ` (${v.code})` : ''}</div>
              <div style={muted}>
                {v.id === START_BRAND_ID ? 'Starting airline · ' : ''}
                {v.kind === 'mixed' ? 'passenger and cargo' : kindLabel(v.kind)} · {countryName(v.homeCountry)}
                {v.positioning && v.kind === 'pax' && v.positioning !== 'full-service' ? ` · ${v.positioning}` : ''}
              </div>
              <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 13 }}>
                <span>{c.fleet} aircraft</span><span>{c.routes} routes</span>
                <span>Last week: <strong style={{ color: (last?.profit ?? 0) < 0 ? 'var(--danger)' : 'var(--success)' }}>{last ? money(last.profit) : '—'}</strong></span>
                <span>{admin > 0 ? `Admin ${money(admin)}/wk` : 'No admin cost'}</span>
                {v.kind !== 'cargo' && <span title="How well travellers know this airline. A new airline climbs a point a week toward the group's.">Awareness {Math.round(v.awareness ?? 0)}</span>}
                {v.kind !== 'cargo' && repByBrand?.get(v.id) && <span title="What travellers think of this airline: its own cabins, fleet age and network, plus your group's staff morale and loyalty programme. It moves this airline's demand by up to 7.5% either way.">Reputation {repByBrand.get(v.id).overall}</span>}
              </div>
            </div>
          );
        })}
        {next && !canFound && (
          <div style={{ ...card, borderStyle: 'dashed' }} data-group-locked>
            <div style={{ fontWeight: 700 }}>Airline {next.slot}: locked</div>
            <div style={muted}>Unlocks at {money(next.threshold)} net cash. Once reached, it stays unlocked.</div>
            <div style={{ marginTop: 10, height: 8, background: 'var(--surface2)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ width: `${Math.max(0, Math.min(100, (netCash / next.threshold) * 100))}%`, height: '100%', background: 'var(--accent)' }} />
            </div>
            <div style={{ ...muted, marginTop: 4 }}>{money(Math.max(0, netCash))} of {money(next.threshold)}</div>
          </div>
        )}
      </div>

      {canFound && <FoundAirline state={state} dispatch={dispatch} />}
      {brands.length > 1 && <GroupPnl state={state} views={views} />}
      {brands.length > 1 && <MoveAircraft state={state} dispatch={dispatch} views={views} />}
      {brands.length > 1 && <MergeAirlines state={state} dispatch={dispatch} views={views} />}
      {brands.length === 1 && !canFound && (
        <div style={{ ...card, ...muted }}>
          Reach {money(SLOT_THRESHOLDS[2])} net cash (cash less what you owe on loans) to open a second airline:
          passenger or cargo, in any country. Airlines in a group share hubs and maintenance bases but keep their own
          brand, reputation and finances. Each one costs a weekly admin overhead.
        </div>
      )}
    </div>
  );
}

function FoundAirline({ state, dispatch }) {
  const countries = useMemo(() => {
    const set = new Set(AIRPORTS.map(a => a.country).filter(Boolean));
    return [...set].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  }, []);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [kind, setKind] = useState('cargo');
  const [country, setCountry] = useState(state.homeCountry || countries[0]);
  const [positioning, setPositioning] = useState('full-service');
  const slot = groupBrands(state).length + 1;
  const cost = foundingCost(slot, country, AIRPORTS);
  const req = { name, code, kind, homeCountry: country, positioning };
  const check = checkFounding(state, req, { airports: AIRPORTS });
  const field = { display: 'grid', gap: 4, fontSize: 13 };
  const input = { padding: '6px 8px', background: 'var(--surface2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 6 };
  return (
    <div style={card} data-group-found>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Found airline {slot}</div>
      <div style={{ ...muted, marginBottom: 12 }}>
        Founding costs {money(cost)}{country ? ` in ${countryName(country)}` : ''}; it then pays {money(brandAdminWeekly(state, { id: 'new', homeCountry: country }))} a week in admin.
        It starts unknown to travellers and builds its brand like a new airline.
      </div>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
        <label style={field}>Name<input style={input} value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="e.g. Pacific Cargo" /></label>
        <label style={field}>Code (2 letters)<input style={input} value={code} maxLength={2} onChange={e => setCode(e.target.value.toUpperCase())} /></label>
        <label style={field}>Home country
          <select style={input} value={country} onChange={e => setCountry(e.target.value)} data-found-country>
            {countries.map(c => <option key={c} value={c}>{countryName(c)}</option>)}
          </select>
        </label>
        <div style={field}>Type
          <div style={{ display: 'flex', gap: 6 }}>
            {['pax', 'cargo'].map(k => (
              <button key={k} type="button" onClick={() => setKind(k)} data-found-kind={k}
                style={{ ...input, cursor: 'pointer', flex: 1, borderColor: kind === k ? 'var(--accent)' : 'var(--border)' }}>
                {k === 'pax' ? 'Passenger' : 'Cargo'}
              </button>
            ))}
          </div>
        </div>
        {kind === 'pax' && (
          <label style={field}>Positioning
            <select style={input} value={positioning} onChange={e => setPositioning(e.target.value)}>
              <option value="full-service">Full-service</option>
              <option value="low-cost">Low-cost</option>
              <option value="regional">Regional</option>
            </select>
          </label>
        )}
      </div>
      <div style={{ marginTop: 12, display: 'flex', gap: 12, alignItems: 'center' }}>
        <button className="btn btn-primary" disabled={!check.ok} onClick={() => dispatch({ type: 'FOUND_SUBSIDIARY', ...req })}>
          Found for {money(cost)}
        </button>
        {!check.ok && <span style={muted}>{check.reason}</span>}
      </div>
    </div>
  );
}

const PNL_ROWS = [
  ['revenue', 'Revenue'], ['totalCost', 'Total cost'], ['subsidiaryAdmin', 'of which subsidiary admin'],
  ['groupCoordination', 'of which group coordination'], ['corporateTax', 'of which tax'], ['profit', 'Profit'],
];

function GroupPnl({ state, views }) {
  const cols = [
    ...views.map(v => ({ id: v.id, label: v.name, e: scopedFinancialHistory(state, v.id).at(-1) })),
    { id: 'holding', label: 'Holding', e: scopedFinancialHistory(state, 'holding').at(-1) },
    { id: 'group', label: 'Group', e: (state.financialHistory ?? []).at(-1) },
  ];
  const th = { textAlign: 'right', padding: '4px 8px', fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap' };
  return (
    <div style={card} data-group-pnl>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>Last week by airline</div>
      {cols.every(c => !c.e) ? <div style={muted}>Play a week to see each airline's figures.</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
            <thead><tr><th style={{ ...th, textAlign: 'left' }} />{cols.map(c => <th key={c.id} style={th}>{c.label}</th>)}</tr></thead>
            <tbody>
              {PNL_ROWS.map(([k, label]) => (
                <tr key={k} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '4px 8px', color: k.startsWith('profit') || k === 'revenue' || k === 'totalCost' ? 'var(--text)' : 'var(--text-muted)' }}>{label}</td>
                  {cols.map(c => <td key={c.id} style={{ ...th, fontWeight: k === 'profit' || c.id === 'group' ? 600 : 400 }}>{c.e ? money(c.e[k] ?? 0) : '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ ...muted, marginTop: 6 }}>
        Each airline gets the money from its own routes and aircraft; shared costs are split by share of departures; tax and
        group coordination sit with Holding. The columns always add up to the group.
      </div>
    </div>
  );
}

function MoveAircraft({ state, dispatch, views }) {
  const idle = (state.fleet ?? []).filter(a => a.status === 'idle');
  const transferring = (state.fleet ?? []).filter(a => a.status === 'transferring');
  const [target, setTarget] = useState({});
  const nameOf = (id) => views.find(v => v.id === id)?.name ?? '—';
  return (
    <div style={card} data-group-move>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Move aircraft between airlines</div>
      <div style={{ ...muted, marginBottom: 8 }}>Idle aircraft only. A repaint and re-registration: a fee and 1 week out of service, 3 across a border.</div>
      {transferring.length > 0 && (
        <div style={{ ...muted, marginBottom: 8 }}>
          Moving now: {transferring.map(a => `${a.name} → ${nameOf(brandIdOf(a))} (${a.transferWeeksLeft} wk)`).join(' · ')}
        </div>
      )}
      {idle.length === 0 ? <div style={muted}>No idle aircraft.</div> : (
        <div style={{ display: 'grid', gap: 6, maxHeight: 320, overflowY: 'auto' }}>
          {idle.map(a => {
            const type = getAircraftType(a.typeId);
            const options = views.filter(v => v.id !== brandIdOf(a) && !transferDenial(state, a, v.id, type));
            if (options.length === 0) return null;
            const to = target[a.id] ?? options[0].id;
            const terms = transferTerms(state, a, to, 0);
            return (
              <div key={a.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, flexWrap: 'wrap' }}>
                <span style={{ minWidth: 180 }}>{a.name} <span style={muted}>({nameOf(brandIdOf(a))})</span></span>
                <select value={to} onChange={e => setTarget(t => ({ ...t, [a.id]: e.target.value }))}
                  style={{ padding: '4px 6px', background: 'var(--surface2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 6 }}>
                  {options.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
                <button className="btn btn-sm" onClick={() => dispatch({ type: 'TRANSFER_AIRCRAFT', aircraftId: a.id, toBrandId: to })}>
                  Move ({terms.downtimeWeeks} wk)
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Fold a subsidiary into another airline of the group (models/brands.js).
function MergeAirlines({ state, dispatch, views }) {
  const subs = views.filter(v => v.id !== START_BRAND_ID);
  const [from, setFrom] = useState(subs[0]?.id ?? '');
  const fromId = subs.some(v => v.id === from) ? from : subs[0]?.id;
  const targets = views.filter(v => v.id !== fromId);
  const [into, setInto] = useState(START_BRAND_ID);
  const intoId = targets.some(v => v.id === into) ? into : targets[0]?.id;
  const [confirming, setConfirming] = useState(false);
  if (!fromId || !intoId) return null;
  const typeOf = (a) => getAircraftType(a.typeId);
  const why = mergeDenial(state, fromId, intoId, typeOf);
  const terms = mergeTerms(state, fromId);
  const nameOf = (id) => views.find(v => v.id === id)?.name ?? '—';
  const select = { padding: '4px 6px', background: 'var(--surface2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 6 };
  const short = !why && (state.cash ?? 0) < terms.fee;
  return (
    <div style={card} data-group-merge>
      <div style={{ fontWeight: 700, fontSize: 16 }}>Merge airlines</div>
      <div style={{ ...muted, marginBottom: 8 }}>
        Fold one airline into another. Its aircraft are repainted ({money(MERGE_FEE_PER_AIRCRAFT)} each), its hubs move across, and its
        own fares carry over on routes the other airline doesn't already fly. Its brand is retired and its airline slot is
        free again. Your starting airline can absorb others, but not be absorbed.
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
        <span>Merge</span>
        <select value={fromId} onChange={e => { setFrom(e.target.value); setConfirming(false); }} style={select}>
          {subs.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <span>into</span>
        <select value={intoId} onChange={e => { setInto(e.target.value); setConfirming(false); }} style={select}>
          {targets.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {!confirming ? (
          <button className="btn btn-sm" disabled={!!why || short} onClick={() => setConfirming(true)}>
            Merge ({money(terms.fee)})
          </button>
        ) : (
          <>
            <button className="btn btn-sm" onClick={() => { dispatch({ type: 'MERGE_AIRLINE', fromBrandId: fromId, intoBrandId: intoId }); setConfirming(false); }}>
              Confirm: retire {nameOf(fromId)}
            </button>
            <button className="btn btn-sm" onClick={() => setConfirming(false)}>Cancel</button>
          </>
        )}
      </div>
      {(why || short) && <div style={{ ...muted, marginTop: 6 }}>{why ?? `Repainting ${terms.tails} aircraft costs ${money(terms.fee)}.`}</div>}
    </div>
  );
}
