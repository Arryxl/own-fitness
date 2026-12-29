// The user's data on this device. Screens read and write here, with or without
// signal; sync() sends the pending writes and brings what changed elsewhere.
//
// What the screens see = last copy from the server + pending writes on top.
import { applyOp, type Data, type Op, type SyncDoc } from "./ops";
import { docKey, type LocalStorage, type SyncResult } from "./storage";
import type { CatalogPayload } from "./types";

const OPS_PER_SYNC = 200;
const BYTES_PER_SYNC = 3_000_000;

export interface SyncResponse {
  rev: number;
  reset: boolean;
  docs: SyncDoc[];
  rejected: string[];
  catalogVersion: string;
}

export interface Transport {
  sync(body: { uid: string; since: number; ops: Op[] }): Promise<SyncResponse>;
  catalog(): Promise<CatalogPayload>;
}

export interface Tabs {
  /** Runs fn while no other tab of this browser is syncing. */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  /** Tells the other tabs that the stored data changed. */
  announce(): void;
}

const oneTab: Tabs = { exclusive: (fn) => fn(), announce: () => {} };

export class LocalDb {
  private base = new Map<string, SyncDoc>();
  private outbox: Op[] = [];
  /** Writes shown on screen but not yet in the device's storage. */
  private saving = new Map<string, Op>();
  private views = new Map<string, unknown[]>();
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;

  /** Increases on every change; screens re-read when it moves. */
  version = 0;
  /** True once this device has had a full copy of the data. */
  synced = false;
  catalog: CatalogPayload | null = null;
  onRejected: (count: number) => void = () => {};

  constructor(
    readonly uid: string,
    private storage: LocalStorage,
    private transport: Transport,
    private tabs: Tabs = oneTab,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  private changed(cols?: Iterable<string>) {
    if (cols) for (const c of cols) this.views.delete(c);
    else this.views.clear();
    this.version++;
    for (const fn of this.listeners) fn();
  }

  /** Reads the device's storage (at start, and when another tab changed it). */
  async load(): Promise<void> {
    const s = await this.storage.load();
    this.base = new Map(s.docs.map((d) => [docKey(d.col, d.id), d]));
    const stored = new Set(s.outbox.map((o) => o.opId));
    this.outbox = [...s.outbox, ...[...this.saving.values()].filter((o) => !stored.has(o.opId))];
    this.synced = s.rev !== null;
    this.catalog = s.catalog ?? this.catalog;
    this.changed();
  }

  get pending(): number {
    return this.outbox.length;
  }

  /** Every document of a collection, including pending writes. Same array until something changes. */
  list(col: string): (Data & { id: string })[] {
    const hit = this.views.get(col);
    if (hit) return hit as (Data & { id: string })[];
    const docs = new Map<string, Data>();
    for (const d of this.base.values()) if (d.col === col && d.data) docs.set(d.id, d.data);
    for (const op of this.outbox) {
      if (op.col !== col) continue;
      const next = applyOp(docs.get(op.id) ?? null, op);
      if (next) docs.set(op.id, next);
      else docs.delete(op.id);
    }
    const out = [...docs].map(([id, data]) => ({ ...data, id }));
    this.views.set(col, out);
    return out;
  }

  /** Shows the writes immediately; resolves once they are safe on this device. */
  async write(ops: Op[]): Promise<void> {
    // A copy, so later changes to the caller's objects don't leak in (and undefined fields go).
    const copy = JSON.parse(JSON.stringify(ops)) as Op[];
    for (const op of copy) this.saving.set(op.opId, op);
    this.outbox.push(...copy);
    this.changed(new Set(copy.map((o) => o.col)));
    try {
      await this.storage.addOps(copy);
    } finally {
      for (const op of copy) this.saving.delete(op.opId);
    }
    this.tabs.announce();
  }

  /** Sends pending writes and fetches changes. Concurrent calls share the work. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.tabs.exclusive(() => this.syncOnce());
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async syncOnce(): Promise<void> {
    for (;;) {
      // Storage is the truth: other tabs add writes to the same outbox.
      const { outbox, rev } = await this.storage.load();
      const ops: Op[] = [];
      let bytes = 0;
      for (const op of outbox.slice(0, OPS_PER_SYNC)) {
        bytes += JSON.stringify(op).length;
        if (ops.length && bytes > BYTES_PER_SYNC) break;
        ops.push(op);
      }
      const res = await this.transport.sync({ uid: this.uid, since: rev ?? 0, ops });
      const result: SyncResult = { rev: res.rev, reset: res.reset, docs: res.docs, done: ops.map((o) => o.opId) };
      if (rev !== res.rev || ops.length || res.reset) {
        await this.storage.commit(result);
        this.apply(result);
        this.tabs.announce();
      }
      if (res.rejected.length) this.onRejected(res.rejected.length);
      if (this.catalog?.version !== res.catalogVersion) {
        this.catalog = await this.transport.catalog();
        await this.storage.setCatalog(this.catalog);
        this.changed([]);
      }
      if (outbox.length <= ops.length) return;
    }
  }

  private apply(r: SyncResult) {
    const cols = new Set<string>(r.docs.map((d) => d.col));
    if (r.reset) this.base.clear();
    for (const d of r.docs) {
      if (d.data) this.base.set(docKey(d.col, d.id), d);
      else this.base.delete(docKey(d.col, d.id));
    }
    const done = new Set(r.done);
    this.outbox = this.outbox.filter((o) => {
      if (done.has(o.opId)) cols.add(o.col);
      return !done.has(o.opId);
    });
    this.synced = true;
    this.changed(r.reset ? undefined : cols);
  }

  /** Forgets this account on this device. */
  destroy(): Promise<void> {
    return this.storage.destroy();
  }
}
