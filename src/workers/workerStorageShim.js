// An in-memory localStorage for a worker. Imported FIRST by tickWorker.js, so
// it is in place before the engine's modules evaluate (ES modules run their
// imports in order). The engine was written for the page and for Node tests,
// both of which have one; nothing the tick reads depends on what is in it.
if (typeof globalThis.localStorage === 'undefined') {
  const m = new Map();
  globalThis.localStorage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
  };
}
