import "server-only";
import { CLIENT_COLLECTIONS, PROFILE_COL, PROFILE_ID, applyOp, randomId, type Data, type Op, type SyncDoc } from "@/lib/db/ops";
import { db, transaction } from "./db";

// Per-user documents. Every function takes the uid from the verified session,
// and every query filters by it: there is no way to address another user's data.

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
export const MAX_DOC_BYTES = 500_000;
export const MAX_PROFILE_BYTES = 20_000;
export const MAX_USER_BYTES = 50_000_000;
export const MAX_USER_DOCS = 50_000;

function nextRev(uid: string): number {
  const row = db().prepare("UPDATE users SET rev = rev + 1 WHERE uid = ? RETURNING rev").get(uid) as { rev: number } | undefined;
  if (!row) throw new Error("unknown user");
  return row.rev;
}

function write(uid: string, op: Pick<Op, "type" | "col" | "id" | "data">): void {
  const next = applyOp(getDoc(uid, op.col, op.id), op);
  const json = next === null ? null : JSON.stringify(next);
  db()
    .prepare("INSERT INTO docs (uid, col, id, data, rev) VALUES (?, ?, ?, ?, ?) ON CONFLICT (uid, col, id) DO UPDATE SET data = excluded.data, rev = excluded.rev")
    .run(uid, op.col, op.id, json, nextRev(uid));
  if (next === null && op.col === "memories") db().prepare("DELETE FROM memory_vectors WHERE uid = ? AND id = ?").run(uid, op.id);
}

export function getDoc(uid: string, col: string, id: string): Data | null {
  const row = db().prepare("SELECT data FROM docs WHERE uid = ? AND col = ? AND id = ?").get(uid, col, id) as { data: string | null } | undefined;
  return row?.data ? (JSON.parse(row.data) as Data) : null;
}

export function listDocs<T = Data>(uid: string, col: string, idField = "id"): T[] {
  const rows = db().prepare("SELECT id, data FROM docs WHERE uid = ? AND col = ? AND data IS NOT NULL").all(uid, col) as { id: string; data: string }[];
  return rows.map((r) => ({ ...JSON.parse(r.data), [idField]: r.id }) as T);
}

/** Creates or replaces a document; returns its id. */
export function putDoc(uid: string, col: string, data: Data, id: string = randomId(), merge = false): string {
  transaction(() => write(uid, { type: merge ? "merge" : "set", col, id, data }));
  return id;
}

const CLIENT_WRITABLE = new Set<string>(CLIENT_COLLECTIONS);

/** Why a browser write is refused, or null if it's allowed. */
function refusal(op: Op): string | null {
  const isProfile = op.col === PROFILE_COL;
  if (isProfile ? op.id !== PROFILE_ID || op.type === "delete" : !CLIENT_WRITABLE.has(op.col)) return "forbidden";
  if (!ID.test(op.id)) return "bad id";
  if (op.type !== "delete" && !op.data) return "no data";
  if (Buffer.byteLength(JSON.stringify(op.data ?? null)) > (isProfile ? MAX_PROFILE_BYTES : MAX_DOC_BYTES)) return "too large";
  return null;
}

/** Applies browser writes in order. Repeated opIds are ignored; refused ones are returned. */
export function applyClientOps(uid: string, ops: Op[]): string[] {
  if (ops.length === 0) return [];
  return transaction(() => {
    const d = db();
    const now = Date.now();
    const usage = d.prepare("SELECT count(*) AS n, coalesce(sum(length(CAST(data AS BLOB))), 0) AS bytes FROM docs WHERE uid = ?").get(uid) as { n: number; bytes: number };
    const rejected: string[] = [];
    for (const op of ops) {
      if (d.prepare("SELECT 1 FROM applied_ops WHERE uid = ? AND op_id = ?").get(uid, op.opId)) continue;
      const bytes = op.data ? Buffer.byteLength(JSON.stringify(op.data)) : 0;
      const full = op.type !== "delete" && (usage.n >= MAX_USER_DOCS || usage.bytes + bytes > MAX_USER_BYTES);
      if (full || refusal(op)) {
        rejected.push(op.opId);
        continue;
      }
      const before = getDoc(uid, op.col, op.id);
      // Merging small pieces must not grow a document past its limit.
      const after = applyOp(before, op);
      if (after && Buffer.byteLength(JSON.stringify(after)) > (op.col === PROFILE_COL ? MAX_PROFILE_BYTES : MAX_DOC_BYTES)) {
        rejected.push(op.opId);
        continue;
      }
      d.prepare("INSERT INTO applied_ops (uid, op_id, at) VALUES (?, ?, ?)").run(uid, op.opId, now);
      if (before === null && after === null) continue;
      write(uid, op);
      usage.n++;
      usage.bytes += bytes;
    }
    d.prepare("DELETE FROM applied_ops WHERE uid = ? AND at < ?").run(uid, now - 60 * 86_400_000);
    return rejected;
  });
}

/** Everything that changed after `since` (0 = full copy, without deleted documents). */
export function changesSince(uid: string, since: number): { rev: number; reset: boolean; docs: SyncDoc[] } {
  const { rev } = db().prepare("SELECT rev FROM users WHERE uid = ?").get(uid) as { rev: number };
  // A browser ahead of the server means the database was restored from a backup.
  const reset = since <= 0 || since > rev;
  const rows = (
    reset
      ? db().prepare("SELECT col, id, data FROM docs WHERE uid = ? AND data IS NOT NULL").all(uid)
      : db().prepare("SELECT col, id, data FROM docs WHERE uid = ? AND rev > ? ORDER BY rev").all(uid, since)
  ) as { col: string; id: string; data: string | null }[];
  return { rev, reset, docs: rows.map((r) => ({ col: r.col, id: r.id, data: r.data ? (JSON.parse(r.data) as Data) : null })) };
}

export function saveVector(uid: string, id: string, vector: number[]): void {
  db()
    .prepare("INSERT INTO memory_vectors (uid, id, vector) VALUES (?, ?, ?) ON CONFLICT (uid, id) DO UPDATE SET vector = excluded.vector")
    .run(uid, id, new Uint8Array(new Float32Array(vector).buffer));
}

export function vectors(uid: string): Map<string, Float32Array> {
  const rows = db().prepare("SELECT id, vector FROM memory_vectors WHERE uid = ?").all(uid) as { id: string; vector: Uint8Array }[];
  return new Map(rows.map((r) => [r.id, new Float32Array(r.vector.slice().buffer)]));
}
