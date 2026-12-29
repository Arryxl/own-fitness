// Client write helpers. Writes go to the device first (screens update at once)
// and are sent to the server in the background, so callers fire-and-forget.
import { emitToast } from "@/components/providers/ToastProvider";
import { localDb, syncNow } from "./client";
import { PROFILE_COL, PROFILE_ID, randomId, type Data, type Op, type UserCollection } from "./ops";

export type { UserCollection } from "./ops";

function report(e: unknown) {
  console.error(e);
  emitToast("No se pudo guardar. Reintenta.", "error");
}

async function write(uid: string, ops: Omit<Op, "opId">[]): Promise<void> {
  await localDb(uid).write(ops.map((o) => ({ ...o, opId: randomId() })));
  void syncNow();
}

export function newId(): string {
  return randomId();
}

/** Strip the `id` field: it's the document key, not data. */
function body(data: object): Data {
  const { id: _id, ...rest } = data as { id?: string };
  void _id;
  return rest;
}

export function putDoc(uid: string, col: UserCollection, id: string, data: object, merge = false): void {
  write(uid, [{ type: merge ? "merge" : "set", col, id, data: body(data) }]).catch(report);
}

export function patchDoc(uid: string, col: UserCollection, id: string, data: Data): void {
  write(uid, [{ type: "patch", col, id, data }]).catch(report);
}

export function removeDoc(uid: string, col: UserCollection, id: string): void {
  write(uid, [{ type: "delete", col, id }]).catch(report);
}

export function patchProfile(uid: string, data: object): void {
  write(uid, [{ type: "merge", col: PROFILE_COL, id: PROFILE_ID, data: data as Data }]).catch(report);
}

/** Many writes at once (col null = the profile). Resolves when they are safe on this device. */
export function batchPut(uid: string, items: { col: UserCollection | null; id?: string; data: Data; merge?: boolean }[]): Promise<void> {
  return write(
    uid,
    items.map((it) => ({ type: it.merge ? ("merge" as const) : ("set" as const), col: it.col ?? PROFILE_COL, id: it.col ? it.id! : PROFILE_ID, data: it.data })),
  );
}

/** Saves a whole plan, stamping updatedAt. */
export function savePlan<T extends { id: string }>(uid: string, plan: T): void {
  putDoc(uid, "plans", plan.id, { ...plan, updatedAt: Date.now() });
}
