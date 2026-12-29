import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { randomId } from "@/lib/db/ops";
import { db, transaction } from "./db";

// Sign-in sessions. The browser holds a random token in an HttpOnly cookie;
// the database only stores its hash, so a leaked copy can't be used to sign in.
const PROD = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = PROD ? "__Host-ironlog" : "ironlog";
const DAYS = 90;

export interface UserRow {
  uid: string;
  google_sub: string;
  email: string;
  name: string | null;
  disabled: number;
  created_at: number;
  last_sign_in_at: number;
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}${PROD ? "; Secure" : ""}`;
}

export const clearedSessionCookie = () => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${PROD ? "; Secure" : ""}`;

/** Finds the account by its Google id (never by email, which can change hands) or creates it. */
export function signIn(google: { sub: string; email: string; name: string | null }): { user: UserRow; token: string } | null {
  const now = Date.now();
  const token = randomBytes(32).toString("base64url");
  const user = transaction(() => {
    const d = db();
    const row = d
      .prepare(
        `INSERT INTO users (uid, google_sub, email, name, created_at, last_sign_in_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, last_sign_in_at = excluded.last_sign_in_at
         RETURNING *`,
      )
      .get(randomId(28), google.sub, google.email.toLowerCase(), google.name, now, now) as unknown as UserRow;
    if (row.disabled) return null;
    d.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    d.prepare("INSERT INTO sessions (token_hash, uid, auth_time, expires_at) VALUES (?, ?, ?, ?)").run(hash(token), row.uid, Math.floor(now / 1000), now + DAYS * 86_400_000);
    return row;
  });
  return user && { user, token };
}

export function findSession(req: Request): { user: UserRow; authTime: number; token: string } | null {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const row = db()
    .prepare("SELECT u.*, s.auth_time FROM sessions s JOIN users u ON u.uid = s.uid WHERE s.token_hash = ? AND s.expires_at > ?")
    .get(hash(token), Date.now()) as unknown as (UserRow & { auth_time: number }) | undefined;
  return row ? { user: row, authTime: row.auth_time, token } : null;
}

/** Keeps people who use the app signed in. */
export function extendSession(token: string): void {
  db().prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(Date.now() + DAYS * 86_400_000, hash(token));
}

export function endSession(token: string): void {
  db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token));
}

export function setDisabled(uid: string, disabled: boolean): boolean {
  return transaction(() => {
    if (disabled) db().prepare("DELETE FROM sessions WHERE uid = ?").run(uid);
    return db().prepare("UPDATE users SET disabled = ? WHERE uid = ?").run(disabled ? 1 : 0, uid).changes > 0;
  });
}

/** Deletes the account and, by cascade, its sessions, documents and vectors. */
export function deleteUser(uid: string): void {
  transaction(() => {
    db().prepare("DELETE FROM users WHERE uid = ?").run(uid);
    db().prepare("DELETE FROM ai_usage WHERE uid = ?").run(uid);
  });
}
