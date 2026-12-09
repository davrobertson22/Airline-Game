// The weekly tick worker: runs ADVANCE_WEEK off the main thread. All logic is
// in utils/tickWorkerCore.js and the game's own reducer; this file wires them.
// The storage shim must stay the first import (see workerStorageShim.js).
import './workerStorageShim.js';
import { gameReducer, hydrateState } from '../store/GameContext.jsx';
import { projectWeek } from '../utils/financeProjection.js';
import { createTickWorkerCore } from '../utils/tickWorkerCore.js';

// The projection is of the state the screens read (hydrated: per-pair prices
// on each route), exactly as they call projectWeek(useGame().state).
const handle = createTickWorkerCore(gameReducer, (next) => projectWeek(hydrateState(next)), projectWeek);
self.onmessage = (e) => { self.postMessage(handle(e.data)); };
