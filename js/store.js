// Keeps the queue, and a copy of the collection's record, on the phone, so closing the app or signing in never loses work.
const Store = (() => {
  const NAMES = ['queue', 'saved']; let mem = null; // mem is used if the browser blocks storage
  const open = () => new Promise((ok, no) => {
    const r = indexedDB.open('sticker-scanner', 2);
    r.onupgradeneeded = () => { for (const n of NAMES) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); }; r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  });
  let db;
  async function tx(name, mode, fn) {
    if (mem) return fn(null, mem[name]);
    try { db = db || await open(); } catch { mem = Object.fromEntries(NAMES.map(n => [n, new Map()])); return fn(null, mem[name]); }
    return new Promise((ok, no) => {
      const t = db.transaction(name, mode), r = fn(t.objectStore(name));
      t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error || new Error('This phone is out of storage space.'));
    });
  }
  return {
    all: async (name = 'queue') => (await tx(name, 'readonly', (s, m) => (s ? s.getAll() : [...m.values()]))).sort((a, b) => a.order - b.order || 0),
    put: (it, name = 'queue') => tx(name, 'readwrite', (s, m) => (s ? s.put(it) : void m.set(it.id, it))),
    remove: (id, name = 'queue') => tx(name, 'readwrite', (s, m) => (s ? s.delete(id) : void m.delete(id))),
    get temporary() { return !!mem; },
  };
})();
