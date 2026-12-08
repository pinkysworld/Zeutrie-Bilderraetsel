/* Speicherung der Bilder im Browser (IndexedDB). Kein Server nötig. */
const DB = (() => {
  const NAME = 'zeutrie-bilderraetsel';
  const VERSION = 1;
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(NAME, VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('images')) {
            db.createObjectStore('images', { keyPath: 'id', autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }

  async function run(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      let result;
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      // tx.error ist beim ersten Fehler oft noch leer, der eigentliche Fehler steckt im Request
      tx.onerror = e => reject((e.target && e.target.error) || tx.error);
      tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen'));
    });
  }

  return {
    async allImages() {
      const list = (await run('images', 'readonly', s => s.getAll())) || [];
      return list.sort((a, b) => a.order - b.order || a.id - b.id);
    },
    addImage: rec => run('images', 'readwrite', s => s.add(rec)),
    putImages: recs => run('images', 'readwrite', s => { recs.forEach(r => s.put(r)); }),
    deleteImage: id => run('images', 'readwrite', s => s.delete(id)),
    clearImages: () => run('images', 'readwrite', s => s.clear()),
    getAsset: key => run('assets', 'readonly', s => s.get(key)),
    setAsset: (key, val) => run('assets', 'readwrite', s => s.put(val, key)),
    deleteAsset: key => run('assets', 'readwrite', s => s.delete(key)),
  };
})();
