"use client";

// The signed-in user's LocalDb, connected to the network and to other tabs.
import { emitToast } from "@/components/providers/ToastProvider";
import { LocalDb, type SyncResponse, type Tabs, type Transport } from "./local";
import { indexedDbStorage, memoryStorage } from "./storage";
import type { CatalogPayload } from "./types";

const POLL_MS = 30_000;

let current: { uid: string; db: Promise<LocalDb>; ready: LocalDb | null; stop: () => void } | null = null;
let onSignedOut: () => void = () => {};

/** Called when the server says the session is over (expired, blocked or deleted). */
export function setSignedOutHandler(fn: () => void): void {
  onSignedOut = fn;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (res.status === 401 || res.status === 403) onSignedOut();
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return (await res.json()) as T;
}

const transport: Transport = {
  sync: (body) => call<SyncResponse>("/api/sync", { method: "POST", body: JSON.stringify(body) }),
  catalog: () => call<CatalogPayload>("/api/catalog"),
};

async function start(uid: string, stops: (() => void)[]): Promise<LocalDb> {
  const storage = await indexedDbStorage(uid).catch((e) => {
    console.error("local storage unavailable", e);
    return memoryStorage();
  });
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(`ironlog-${uid}`);
  const tabs: Tabs = {
    exclusive: (fn) => (navigator.locks ? (navigator.locks.request(`ironlog-sync-${uid}`, fn) as ReturnType<typeof fn>) : fn()),
    announce: () => channel?.postMessage("changed"),
  };
  const db = new LocalDb(uid, storage, transport, tabs);
  db.onRejected = (n) => emitToast(n === 1 ? "Un cambio no se pudo guardar en el servidor." : `${n} cambios no se pudieron guardar en el servidor.`, "error");
  await db.load();
  if (channel) channel.onmessage = () => void db.load().catch(() => {});

  const sync = () => void syncQuietly(db);
  const visible = () => {
    if (document.visibilityState === "visible") sync();
  };
  const timer = setInterval(visible, POLL_MS);
  window.addEventListener("online", sync);
  document.addEventListener("visibilitychange", visible);
  stops.push(() => {
    clearInterval(timer);
    window.removeEventListener("online", sync);
    document.removeEventListener("visibilitychange", visible);
    channel?.close();
  });
  sync();
  return db;
}

/** Without signal this just fails: the next attempt comes with the "online" event or the timer. */
async function syncQuietly(db: LocalDb): Promise<void> {
  try {
    await db.sync();
  } catch (e) {
    if (navigator.onLine) console.warn("sync:", (e as Error).message);
  }
}

export function openLocalDb(uid: string): Promise<LocalDb> {
  if (current?.uid === uid) return current.db;
  current?.stop();
  const stops: (() => void)[] = [];
  const mine = { uid, ready: null as LocalDb | null, stop: () => stops.forEach((f) => f()), db: start(uid, stops) };
  current = mine;
  void mine.db.then((db) => {
    mine.ready = db;
    if (current !== mine) mine.stop();
  });
  return mine.db;
}

export function localDb(uid: string): LocalDb {
  if (current?.uid !== uid || !current.ready) throw new Error("local data not open");
  return current.ready;
}

/** Brings changes the server just made (coach messages, proposals, reports). */
export async function syncNow(): Promise<void> {
  const db = await current?.db;
  if (db) await syncQuietly(db);
}

/**
 * Closes the account's data on this device. Its local copy is deleted unless
 * there are changes the server doesn't have yet: those wait for the next sign-in.
 */
export async function closeLocalDb({ deleteAll = false } = {}): Promise<void> {
  const c = current;
  if (!c) return;
  const db = await c.db;
  if (!deleteAll && db.pending) await syncQuietly(db);
  current = null;
  c.stop();
  if (deleteAll || !db.pending) await db.destroy().catch(() => {});
}
