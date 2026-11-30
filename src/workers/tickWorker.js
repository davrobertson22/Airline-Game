// The weekly tick worker: runs ADVANCE_WEEK off the main thread. All logic is
// in utils/tickWorkerCore.js and the game's own reducer; this file wires them.
// The storage shim must stay the first import (see workerStorageShim.js).
import './workerStorageShim.js';
import { gameReducer } from '../store/GameContext.jsx';
import { createTickWorkerCore } from '../utils/tickWorkerCore.js';

const handle = createTickWorkerCore(gameReducer);
self.onmessage = (e) => { self.postMessage(handle(e.data)); };
