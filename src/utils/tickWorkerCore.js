// The weekly tick, run off the main thread (performance work, 30 Nov 2026).
//
// On a big airline ADVANCE_WEEK is the one long blocking step left: ~35 ms on a
// laptop, 0.6–0.8 s on a phone at ~500 routes, with the page frozen throughout.
// The worker runs the SAME reducer on a structured-clone copy of the state and
// posts the result back; the main thread swaps it in (GameContext TICK_RESULT).
// Nothing here decides anything: the answer is gameReducer(state, ADVANCE_WEEK).
//
// Pure wiring, kept out of the worker file so Node can test it.

/**
 * A message handler for the tick worker, around the game's root reducer.
 * `project(next)` (optional) is the page's next-week projection of the new
 * state — projectWeek(hydrateState(next)), a pure function of the state. The
 * Dashboard, Routes, Finance and the map all show it straight after a week, and
 * working it out is a second full simulated week; done here, the page finds it
 * already cached. A projection that fails is simply left for the page.
 */
export function createTickWorkerCore(gameReducer, project = null, projectAsIs = null) {
  return function handle(msg) {
    const { id, state, kind } = msg ?? {};
    // { kind: 'project' }: the forecast alone, of a state the page already
    // holds (utils/projectionStore.js). `projectAsIs` is projectWeek itself: the
    // page sends the state its screens read, already hydrated.
    if (kind === 'project') {
      if (!projectAsIs) return { id, ok: false, error: 'no projection here' };
      try { return { id, ok: true, proj: projectAsIs(state) ?? null }; }
      catch (err) { return { id, ok: false, error: String(err?.stack ?? err) }; }
    }
    let next;
    try {
      next = gameReducer(state, { type: 'ADVANCE_WEEK' });
    } catch (err) {
      return { id, ok: false, error: String(err?.stack ?? err) };
    }
    let proj = null;
    if (project) { try { proj = project(next) ?? null; } catch { proj = null; } }
    return { id, ok: true, state: next, proj };
  };
}

/**
 * The page side: one worker for the session, one tick at a time. Resolves with
 * the next state; rejects (and the caller ticks on the main thread) when there
 * are no workers, the worker broke, or it took longer than `timeoutMs`.
 * `spawn` makes the Worker (injected so tests can pass a fake).
 */
export function createTickRunner({ spawn, timeoutMs = 120_000 } = {}) {
  let worker = null, broken = false, seq = 0;
  const waiting = new Map();   // id → { resolve, reject, timer }
  const failAll = (why) => {
    for (const [id, w] of waiting) { clearTimeout(w.timer); w.reject(new Error(why)); waiting.delete(id); }
  };
  const ensure = () => {
    if (worker || broken) return worker;
    try {
      worker = spawn();
      worker.onmessage = (e) => {
        const { id, ok, state, error } = e.data ?? {};
        const w = waiting.get(id);
        if (!w) return;
        waiting.delete(id); clearTimeout(w.timer);
        if (ok) w.resolve(w.kind === 'project' ? (e.data.proj ?? null) : { state, proj: e.data.proj ?? null });
        else w.reject(new Error(error || 'tick failed in the worker'));
      };
      worker.onerror = (e) => { broken = true; failAll(`tick worker error: ${e?.message ?? e}`); try { worker.terminate(); } catch { /* gone */ } worker = null; };
    } catch (err) {
      broken = true; worker = null;
    }
    return worker;
  };
  return {
    get broken() { return broken; },
    run(state) { return send(state, 'tick'); },
    /** Next week's projection of `state` (already hydrated), worked out in the worker. */
    project(state) { return send(state, 'project'); },
    /** Start the worker ahead of the first week (it loads the whole engine). */
    warm() { ensure(); },
    terminate() { failAll('terminated'); try { worker?.terminate(); } catch { /* gone */ } worker = null; },
  };
  function send(state, kind) {
    const w = ensure();
    if (!w) return Promise.reject(new Error('no tick worker'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        // A worker this slow is wedged: retire it; the next tick starts a fresh one.
        try { worker?.terminate(); } catch { /* gone */ }
        worker = null;
        failAll('tick worker timed out');
        reject(new Error('tick worker timed out'));
      }, timeoutMs);
      waiting.set(id, { resolve, reject, timer, kind });
      try { w.postMessage(kind === 'project' ? { id, kind, state } : { id, state }); }
      catch (err) { waiting.delete(id); clearTimeout(timer); reject(err); }
    });
  }
}

/**
 * The page's one runner (null where there are no module workers: Node, tests,
 * server render, an old browser). Shared by the weekly tick (GameContext) and
 * the forecast (projectionStore), so the engine is loaded into one worker.
 */
let sharedRunner;   // undefined: not tried yet
export function getTickRunner() {
  if (sharedRunner === undefined) {
    sharedRunner = null;
    try {
      if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
        sharedRunner = createTickRunner({
          spawn: () => new Worker(new URL('../workers/tickWorker.js', import.meta.url), { type: 'module' }),
        });
      }
    } catch { sharedRunner = null; }
  }
  return sharedRunner;
}
/** Test seam: install a runner (or null for none); undefined resets to auto-detect. */
export function setTickRunnerForTests(runner) { sharedRunner = runner; }
