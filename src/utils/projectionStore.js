// Next week's projection, without blocking the page (performance work, Dec 2026).
//
// The Dashboard, Routes, Finance, the map, the Market, the Fleet page's
// maintenance figures, the Advisor and the alerts column all show
// projectWeek(state): a full simulated week. It is cached per state, but every
// game action makes a new state, so each fare, frequency or gate change ran a
// whole week on the main thread before the page could redraw (~0.3 s on a
// phone-speed CPU at ~500 routes).
//
// projectionFor(state) answers at once:
//   * the projection already cached for this state, if there is one;
//   * otherwise, where the tick worker runs (utils/tickWorkerCore.js) and a
//     projection of the same game is on hand, that one — the week before the
//     edit — while the worker works the new one out; when it lands it is cached
//     under the state and every useProjection() caller redraws with it;
//   * otherwise (first projection of a game, no worker, the worker failed for
//     this state) it is worked out here, as it always was.
// The projection is a pure function of the state, so the worker's answer is the
// one this page would compute. Requests coalesce: one in flight, and only the
// newest state waiting behind it, so a dragged slider does not queue a week per
// pixel.
import { useSyncExternalStore } from 'react';
import { projectWeek, peekProjectWeek, seedProjectWeek } from './financeProjection.js';
import { getTickRunner } from './tickWorkerCore.js';

let runnerOf = getTickRunner;            // test seam
let lastGood = null, lastGoodGame = null, lastGoodState = null;
let latest = null;                       // the newest state asked about
let inFlight = null, waitingState = null;
let version = 0;
const listeners = new Set();
const failed = new WeakSet();            // states the worker could not project

/** Which game a state belongs to: a projection never stands in across games. */
const gameOf = (s) => `${s?.airlineName ?? ''}|${s?.hub ?? ''}|${s?.startYear ?? ''}|${s?.sandbox ? 1 : 0}|${s?.phase ?? ''}`;

function remember(state, proj) {
  // Never step back to an older state's projection once a newer one is on hand.
  if (lastGoodState && lastGoodState !== state && latest !== state && lastGood) return;
  lastGood = proj; lastGoodGame = gameOf(state); lastGoodState = state;
}
function notify() { version++; for (const fn of [...listeners]) { try { fn(); } catch { /* a listener never breaks the rest */ } } }

function start(state) {
  const runner = runnerOf();
  if (!runner || runner.broken) { failed.add(state); notify(); return; }
  inFlight = state;
  runner.project(state).then(
    (proj) => {
      if (proj && typeof proj === 'object') { seedProjectWeek(state, proj); remember(state, peekProjectWeek(state) ?? proj); }
      else failed.add(state);
    },
    () => { failed.add(state); },
  ).finally(() => {
    inFlight = null;
    const next = waitingState; waitingState = null;
    if (next && peekProjectWeek(next) === undefined && !failed.has(next)) start(next);
    notify();
  });
}
function request(state) {
  if (inFlight === state || waitingState === state) return;
  if (inFlight) { waitingState = state; return; }
  start(state);
}

/** The projection to show for `state` now (see the header). Never returns undefined. */
export function projectionFor(state) {
  if (!state || typeof state !== 'object') return projectWeek(state);
  const hit = peekProjectWeek(state);
  if (hit !== undefined) { remember(state, hit); return hit; }
  latest = state;
  const runner = runnerOf();
  if (runner && !runner.broken && lastGood && lastGoodGame === gameOf(state) && !failed.has(state)) {
    request(state);
    return lastGood;
  }
  const p = projectWeek(state);
  remember(state, p);
  return p;
}

/** True while the projection shown for `state` is the one before it (the new one is on its way). */
export function projectionIsStale(state) {
  return !!state && typeof state === 'object' && peekProjectWeek(state) === undefined && !failed.has(state);
}

function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const getVersion = () => version;

/**
 * projectionFor(state), redrawing the caller when a projection lands from the
 * worker. `enabled: false` returns null (the hook is still called, as hooks
 * must be). `safe: true` returns null instead of throwing, for side panels that
 * must never take the page down.
 */
export function useProjection(state, { enabled = true, safe = false } = {}) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  if (!enabled) return null;
  if (!safe) return projectionFor(state);
  try { return projectionFor(state); } catch { return null; }
}

/** Test seams. */
export function setProjectionRunnerForTests(get) { runnerOf = get ?? getTickRunner; }
export function resetProjectionStoreForTests() {
  lastGood = null; lastGoodGame = null; lastGoodState = null; latest = null;
  inFlight = null; waitingState = null; version = 0;
}
export function subscribeProjectionForTests(fn) { return subscribe(fn); }
