// Write operations shared by the browser (optimistic local view) and the
// server (source of truth), so both compute exactly the same result.
export type Data = Record<string, unknown>;

/** The user's profile is stored as one document of its own collection. */
export const PROFILE_COL = "profile";
export const PROFILE_ID = "me";

/** Collections the browser may write. Anything else is written by the server only. */
export const CLIENT_COLLECTIONS = [
  "exerciseOverrides",
  "personalRecords",
  "plans",
  "workouts",
  "bodyMetrics",
  "activity",
  "meals",
  "foods",
  "weeklyStats",
  "weekPlans",
  "aiReports",
  "aiMenus",
  "memories",
  "proposals",
] as const;
export type UserCollection = (typeof CLIENT_COLLECTIONS)[number];

/** Messages of a coach conversation (server-only writes). */
export const chatCollection = (chatId: string) => `chat:${chatId}`;

export interface Op {
  /** Unique per write: a retried request is applied once. */
  opId: string;
  /** set: replace · merge: deep merge (creates) · patch: replace top-level fields (only if it exists) · delete */
  type: "set" | "merge" | "patch" | "delete";
  col: string;
  id: string;
  data?: Data;
}

export interface SyncDoc {
  col: string;
  id: string;
  /** null = deleted */
  data: Data | null;
}

const isObject = (v: unknown): v is Data => !!v && typeof v === "object" && !Array.isArray(v);

function deepMerge(base: Data, patch: Data): Data {
  const out: Data = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "__proto__") continue;
    out[k] = isObject(v) && isObject(out[k]) ? deepMerge(out[k] as Data, v) : v;
  }
  return out;
}

/** Result of applying an operation to the current document (null = no document). */
export function applyOp(current: Data | null, op: Pick<Op, "type" | "data">): Data | null {
  const data = op.data ?? {};
  switch (op.type) {
    case "delete":
      return null;
    case "set":
      return data;
    case "merge":
      return deepMerge(current ?? {}, data);
    case "patch":
      return current ? { ...current, ...data } : null;
  }
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function randomId(length = 20): string {
  let out = "";
  while (out.length < length) {
    // 248 = 62 * 4: larger bytes are skipped so every character is equally likely.
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) if (b < 248 && out.length < length) out += ALPHABET[b % 62];
  }
  return out;
}
