// Keeps the queue on the phone, so closing the app or signing in never loses work.
const Store = (() => {
  let mem = null; // used if the browser blocks storage
  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open('sticker-scanner', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  });
  let db;
  async function tx(mode, fn) {
    if (mem) return fn(null);
    try { db = db || await open(); } catch { mem = new Map(); return fn(null); }
    return new Promise((ok, no) => {
      const t = db.transaction('queue', mode), r = fn(t.objectStore('queue'));
      t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error || new Error('This phone is out of storage space.'));
    });
  }
  return {
    all: async () => ((await tx('readonly', s => (s ? s.getAll() : { result: 0 }))) || [...(mem || new Map()).values()]).sort((a, b) => a.order - b.order),
    put: it => tx('readwrite', s => (s ? s.put(it) : void mem.set(it.id, it))),
    remove: id => tx('readwrite', s => (s ? s.delete(id) : void mem.delete(id))),
    get temporary() { return !!mem; },
  };
})();
