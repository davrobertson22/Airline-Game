# Seasonal fares — design

Status: **built in Tailwinds 2026-12-08** (packages 1–2; Headwinds port not done). Code: models/seasonalFares.js, utils/simulation.js (seasonalFareMultiplier, seasonalClassPrices, seasonalRoute), models/pairShare.js, models/demand.js (rivalSeasonalFareMultiple), components/SeasonalFares.jsx, tools/seasonal-fares-test.mjs.

**Change from the proposal:** smart rivals raise fares in peak months only. A blanket off-peak cut (×0.88) lost the AI airlines money in quiet months and they shed aircraft (rival-brain-test caught it); their existing yield management already lowers a soft route's fare when the cut pays.
Origin: player request on Discord (master536, 4 Dec 2026), with a reply suggesting a slider or a percentage.

Players charge more in peak months and less off-peak. They set two percentages, airline-wide with a
per-route override. The game decides which months are peak for each pair.

## Decisions (Dave, 2026-12-08)

- **Control:** peak / off-peak percentages. A fare for every month is not built.
- **Scope:** airline-wide default, overridable per route (the pattern turn times use).
- **Rivals:** smart rivals (smart-rival worlds) price seasonally too, inside their fare bands.
- **Rollout:** all Tailwinds saves (the default is 0%, so nothing changes until set); Headwinds port after.

## Today

- Fares are per O&D pair: `state.routePricing[pairKey] = { economy, premiumEconomy, businessClass, firstClass }`,
  the same in every month, clamped per class by `clampClassPrice` (PRICE_CAP_MULTIPLE × that class's reference fare).
- Demand is scaled by month by the pair's seasonal profile (`getSeasonalProfile`, normalised to mean 1),
  plus `directionalSeasonalSkew` for lopsided pairs. This is a large effect. In a sample of 1,071 pairs between
  major airports, monthly values run p5 0.59 → p95 1.42, and the median pair swings 0.63 from its
  quietest to its busiest month.
- Smart rivals already yield-manage (`rivalBrain.fareBand`, ±3% steps on load streaks). That follows the
  seasons only with a lag.

## Month bands

For a pair, month m is:

| Band | Profile value | Typical pair |
|---|---|---|
| Peak | ≥ 1.10 | ~4 months |
| Shoulder | between | ~4 months |
| Off-peak | ≤ 0.90 | ~4 months |

The profile is the pair's own (both endpoints and the demand model), the same curve demand uses. A flat pair
(most domestic pairs in some models) may have no peak or off-peak months at all. Seasonal fares then do
nothing there, and the route says so.

## The setting

- `state.seasonalFares = { peakPct, offPeakPct }`: the airline-wide default. peakPct runs 0…+40 and
  offPeakPct runs −40…0, both in 5-point steps. The value is absent until set.
- Per route (per O&D pair, because fares belong to the pair):
  `state.routePricing[pairKey].season = { peakPct, offPeakPct }` overrides the default. Absent means the
  airline-wide default.
- The fare charged in month m is the class fare × (1 + pct/100) for that month's band, rounded, then
  clamped by the same `clampClassPrice` for that class, so the price cap still holds.
  Shoulder months charge the base fare.
- A month is one fare for both directions. The directional skew stays a demand effect.

## Engine

- One resolver, `seasonalFareMultiplier(state, origin, destination, month)`, and one
  `faresForMonth(prices, mult, refP)` used by **every** fare read in the tick: passenger revenue, the
  elasticity inputs, the fare-cliff checks and segment prices on tag routes.
- Previews must agree with the tick (the rule both repos keep):
  - Route detail and the fare editor show the current month's fare, labelled with its band.
  - The planner's 12-month profit strip (`seasonalProfitByType`) prices each month at that month's fare.
  - Pair share and projections (`pairShare.js`) take the month's fare.
- Smart rivals: a peak month multiplies the carrier's `priceMultiplier` by 1.10 and an off-peak month by
  0.88, then the result is clamped to `fareBand(...)`. A rival's base multiplier and yield-management state
  are untouched; the seasonal factor is applied when its fare is read for a month.

## UI

- **Pricing defaults (Routes ▸ Pricing):** "Seasonal fares", two steppers (Peak +x%, Off-peak −y%) and a one-line
  explanation.
- **Fare editor (route):** a 12-month strip coloured peak / shoulder / off-peak for the pair, "This month: Peak ·
  +15%", and an override toggle with the same two steppers.
- **Bulk pricing:** "Set seasonal fares" applies to the selected routes.
- Fares shown in route lists are this month's (with a small band marker) so what you see is what's charged.

## Tests

- Default (no setting) is byte-identical on a fixture save.
- Bands: a pair with a known profile labels the right months, and a flat pair has none.
- Fares charged = base × (1 + pct) within the cap; shoulder months charge the base; the cap clamps.
- A per-route override beats the airline default; clearing it falls back.
- Tick and previews agree month by month (route detail, the planner strip, pairShare).
- Peak +x% on a pair that sells out raises revenue; off-peak −y% on a soft month raises load.
- Smart rivals' seasonal fares stay inside their bands; non-smart worlds are unchanged.

## Packages

1. Engine: resolver, every fare read, smart rivals, tests.
2. UI: defaults, fare editor strip and override, bulk action, list markers, devlog.
3. Headwinds port: human-vs-human fares (shared demand), server guard on the new actions.
