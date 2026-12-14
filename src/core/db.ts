// Minimal IndexedDB key-value store
const DB_NAME = 'mujoco-studio';
const VERSION = 1;
const STORES = ['kv', 'library'];

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const r = fn(t.objectStore(store));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      }),
  );
}

export const idb = {
  get: <T = any>(store: string, key: string) => tx<T>(store, 'readonly', (s) => s.get(key)),
  put: (store: string, key: string, val: any) => tx(store, 'readwrite', (s) => s.put(val, key)),
  del: (store: string, key: string) => tx(store, 'readwrite', (s) => s.delete(key)),
  keys: (store: string) => tx<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys()),
  all: <T = any>(store: string) => tx<T[]>(store, 'readonly', (s) => s.getAll()),
};
