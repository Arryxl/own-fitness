// Where the browser keeps its copy of the user's data and the writes waiting
// to be sent: IndexedDB, or memory if the browser doesn't allow it.
import type { Op, SyncDoc } from "./ops";
import type { CatalogPayload } from "./types";

export interface Loaded {
  docs: SyncDoc[];
  outbox: Op[];
  /** Last server revision seen; null = never synced on this device. */
  rev: number | null;
  catalog: CatalogPayload | null;
}

export interface SyncResult {
  rev: number;
  reset: boolean;
  docs: SyncDoc[];
  /** Outbox entries the server has processed. */
  done: string[];
}

export interface LocalStorage {
  load(): Promise<Loaded>;
  addOps(ops: Op[]): Promise<void>;
  commit(r: SyncResult): Promise<void>;
  setCatalog(c: CatalogPayload): Promise<void>;
  destroy(): Promise<void>;
}

export const docKey = (col: string, id: string) => `${col}/${id}`;

export function memoryStorage(): LocalStorage {
  let docs = new Map<string, SyncDoc>();
  let outbox: Op[] = [];
  let rev: number | null = null;
  let catalog: CatalogPayload | null = null;
  return {
    load: async () => ({ docs: [...docs.values()], outbox: [...outbox], rev, catalog }),
    addOps: async (ops) => void outbox.push(...ops),
    commit: async (r) => {
      if (r.reset) docs = new Map();
      for (const d of r.docs) {
        if (d.data) docs.set(docKey(d.col, d.id), d);
        else docs.delete(docKey(d.col, d.id));
      }
      const done = new Set(r.done);
      outbox = outbox.filter((o) => !done.has(o.opId));
      rev = r.rev;
    },
    setCatalog: async (c) => void (catalog = c),
    destroy: async () => {
      docs = new Map();
      outbox = [];
      rev = null;
    },
  };
}

const request = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export async function indexedDbStorage(uid: string): Promise<LocalStorage> {
  const name = `ironlog-${uid}`;
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore("docs");
    // Auto-increment keys keep the order in which the user made the changes.
    open.result.createObjectStore("outbox", { autoIncrement: true }).createIndex("opId", "opId", { unique: true });
    open.result.createObjectStore("meta");
  };
  const db = await request(open);
  // Lets another tab delete the database when signing out.
  db.onversionchange = () => db.close();
  return {
    async load() {
      const tx = db.transaction(["docs", "outbox", "meta"], "readonly");
      const [docs, outbox, rev, catalog] = await Promise.all([
        request(tx.objectStore("docs").getAll() as IDBRequest<SyncDoc[]>),
        request(tx.objectStore("outbox").getAll() as IDBRequest<Op[]>),
        request(tx.objectStore("meta").get("rev") as IDBRequest<number | undefined>),
        request(tx.objectStore("meta").get("catalog") as IDBRequest<CatalogPayload | undefined>),
      ]);
      return { docs, outbox, rev: rev ?? null, catalog: catalog ?? null };
    },
    async addOps(ops) {
      const tx = db.transaction("outbox", "readwrite");
      const end = finished(tx);
      for (const op of ops) tx.objectStore("outbox").add(op);
      await end;
    },
    async commit(r) {
      const tx = db.transaction(["docs", "outbox", "meta"], "readwrite");
      const end = finished(tx);
      const docs = tx.objectStore("docs");
      if (r.reset) docs.clear();
      for (const d of r.docs) {
        if (d.data) docs.put(d, docKey(d.col, d.id));
        else docs.delete(docKey(d.col, d.id));
      }
      const outbox = tx.objectStore("outbox");
      for (const opId of r.done) {
        const key = outbox.index("opId").getKey(opId);
        key.onsuccess = () => {
          if (key.result !== undefined) outbox.delete(key.result);
        };
      }
      tx.objectStore("meta").put(r.rev, "rev");
      await end;
    },
    async setCatalog(c) {
      const tx = db.transaction("meta", "readwrite");
      const end = finished(tx);
      tx.objectStore("meta").put(c, "catalog");
      await end;
    },
    async destroy() {
      db.close();
      await request(indexedDB.deleteDatabase(name));
    },
  };
}
