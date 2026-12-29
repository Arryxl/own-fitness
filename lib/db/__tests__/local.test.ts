// Offline logging: nothing the user writes may be lost or duplicated.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyClientOps, changesSince, putDoc } from "@/lib/server/store";
import { openDatabase, useDatabase as setDatabase } from "@/lib/server/db";
import { signIn } from "@/lib/server/session";
import { LocalDb, type Transport } from "../local";
import { applyOp, randomId, type Op } from "../ops";
import { memoryStorage, type LocalStorage } from "../storage";
import type { CatalogPayload } from "../types";

let uid = "";
const op = (type: Op["type"], id: string, data?: Op["data"]): Op => ({ opId: randomId(), type, col: "workouts", id, data });

/** The real server code, with a switchable network. */
function network() {
  const net = { online: true, loseAnswer: false, requests: 0 };
  const transport: Transport = {
    async sync({ since, ops }) {
      if (!net.online) throw new Error("offline");
      net.requests++;
      const rejected = applyClientOps(uid, structuredClone(ops));
      const res = { ...changesSince(uid, since), rejected, catalogVersion: "1" };
      if (net.loseAnswer) throw new Error("connection lost after the server saved");
      return structuredClone(res);
    },
    catalog: async () => ({ version: "1" }) as CatalogPayload,
  };
  return { net, transport };
}
async function device(storage: LocalStorage = memoryStorage()) {
  const { net, transport } = network();
  const db = new LocalDb(uid, storage, transport);
  await db.load();
  return { db, net, storage, transport };
}

beforeEach(() => {
  setDatabase(openDatabase(":memory:"));
  uid = signIn({ sub: "s", email: "a@example.com", name: null })!.user.uid;
});
afterEach(() => setDatabase(undefined));

describe("local data", () => {
  it("shows writes at once without signal and sends them later, in order", async () => {
    const { db, net } = await device();
    await db.sync();
    net.online = false;
    await db.write([op("set", "w1", { sets: 1, notes: "a" })]);
    await db.write([op("merge", "w1", { sets: 2 }), op("set", "w2", { x: 1 }), op("delete", "w2")]);
    expect(db.list("workouts")).toEqual([{ id: "w1", sets: 2, notes: "a" }]);
    await expect(db.sync()).rejects.toThrow("offline");
    expect(db.pending).toBe(4);
    net.online = true;
    await db.sync();
    expect(db.pending).toBe(0);
    expect(db.list("workouts")).toEqual([{ id: "w1", sets: 2, notes: "a" }]);
    expect(changesSince(uid, 0).docs).toEqual([{ col: "workouts", id: "w1", data: { sets: 2, notes: "a" } }]);
  });

  it("pending writes survive closing the app", async () => {
    const first = await device();
    first.net.online = false;
    await first.db.write([op("set", "w1", { a: 1 })]);
    const reopened = await device(first.storage);
    expect(reopened.db.list("workouts")).toEqual([{ id: "w1", a: 1 }]);
    await reopened.db.sync();
    expect(changesSince(uid, 0).docs).toHaveLength(1);
  });

  it("an answer lost on the way doesn't undo what another device did since", async () => {
    const phone = await device();
    const laptop = await device();
    phone.net.loseAnswer = true;
    await phone.db.write([op("set", "w1", { v: "phone" })]);
    await expect(phone.db.sync()).rejects.toThrow();
    await laptop.db.sync();
    await laptop.db.write([op("set", "w1", { v: "laptop" })]);
    await laptop.db.sync();
    phone.net.loseAnswer = false;
    await phone.db.sync();
    expect(phone.db.list("workouts")).toEqual([{ id: "w1", v: "laptop" }]);
  });

  it("brings changes and deletions made elsewhere", async () => {
    const a = await device();
    const b = await device();
    await a.db.write([op("set", "w1", { v: 1 }), op("set", "w2", { v: 2 })]);
    await a.db.sync();
    await b.db.sync();
    await b.db.write([op("delete", "w1")]);
    await b.db.sync();
    putDoc(uid, "chat:main", { role: "model", text: "hola" }, "m1");
    await a.db.sync();
    expect(a.db.list("workouts")).toEqual([{ id: "w2", v: 2 }]);
    expect(a.db.list("chat:main")).toEqual([{ id: "m1", role: "model", text: "hola" }]);
  });

  it("writes made while syncing are kept and sent", async () => {
    const { db, transport } = await device();
    const send = transport.sync;
    let once = true;
    transport.sync = async (body) => {
      const res = await send(body);
      if (once) {
        once = false;
        await db.write([op("set", "late", { v: 1 })]);
      }
      return res;
    };
    await db.write([op("set", "early", { v: 1 })]);
    await db.sync();
    expect(db.list("workouts").map((w) => w.id).sort()).toEqual(["early", "late"]);
    await db.sync();
    expect(changesSince(uid, 0).docs).toHaveLength(2);
    expect(db.pending).toBe(0);
  });

  it("sends a big import in several requests", async () => {
    const { db, net } = await device();
    await db.write(Array.from({ length: 450 }, (_, i) => op("set", `w${i}`, { i })));
    await db.sync();
    expect(net.requests).toBe(3);
    expect(changesSince(uid, 0).docs).toHaveLength(450);
  });

  it("a refused write disappears from the screen and is reported", async () => {
    const { db } = await device();
    let refused = 0;
    db.onRejected = (n) => (refused += n);
    await db.write([{ ...op("set", "x", { v: 1 }), col: "chat:main" }]);
    await db.sync();
    expect(refused).toBe(1);
    expect(db.list("chat:main")).toEqual([]);
    expect(db.pending).toBe(0);
  });

  it("knows the difference between an empty account and one not downloaded yet", async () => {
    const { db, net } = await device();
    net.online = false;
    await db.sync().catch(() => {});
    expect(db.synced).toBe(false);
    net.online = true;
    await db.sync();
    expect(db.synced).toBe(true);
  });

  it("starts over if the server was restored from an older backup", async () => {
    const { db, transport } = await device();
    await db.write([op("set", "w1", { v: 1 }), op("set", "w2", { v: 1 })]);
    await db.sync();
    const send = transport.sync;
    transport.sync = async (b) => ({ ...(await send(b)), rev: 1, reset: true, docs: [{ col: "workouts", id: "w1", data: { v: 1 } }] });
    await db.sync();
    expect(db.list("workouts")).toEqual([{ id: "w1", v: 1 }]);
  });
});

describe("applyOp", () => {
  it("merges nested objects, replaces lists and never creates with patch", () => {
    expect(applyOp({ a: { x: 1, y: 2 }, l: [1, 2] }, { type: "merge", data: { a: { y: 3 }, l: [9] } })).toEqual({ a: { x: 1, y: 3 }, l: [9] });
    expect(applyOp({ a: { x: 1 } }, { type: "patch", data: { a: { y: 1 } } })).toEqual({ a: { y: 1 } });
    expect(applyOp(null, { type: "patch", data: { a: 1 } })).toBeNull();
  });
});
