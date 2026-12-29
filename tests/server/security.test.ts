// The attacks an outsider or another user could try against accounts and data.
// They run against the real routes with an in-memory database.
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Op } from "@/lib/db/ops";

vi.mock("next/server", () => ({ connection: async () => {} }));

const { openDatabase, useDatabase: setDatabase, db } = await import("@/lib/server/db");
const { signIn, SESSION_COOKIE, setDisabled } = await import("@/lib/server/session");
const store = await import("@/lib/server/store");
const { POST: sync } = await import("@/app/api/sync/route");
const { GET: me } = await import("@/app/api/auth/me/route");
const { GET: catalog } = await import("@/app/api/catalog/route");
const { POST: logout } = await import("@/app/api/auth/logout/route");
const { POST: remove } = await import("@/app/api/account/delete/route");
const { GET: adminUsers } = await import("@/app/api/admin/users/route");
const { GET: adminOverview } = await import("@/app/api/admin/overview/route");
const { POST: block } = await import("@/app/api/admin/block/route");
const { POST: devLogin } = await import("@/app/api/auth/dev/route");
const { POST: callback } = await import("@/app/api/auth/google/callback/route");
const { verifyGoogleToken } = await import("@/lib/server/google");
const { checkAiQuota } = await import("@/lib/ai/rate-limit");

const HOST = "app.test";
let alice: { uid: string; cookie: string };
let bob: { uid: string; cookie: string };
let n = 0;

function account(name: string) {
  const s = signIn({ sub: `sub-${name}`, email: `${name}@example.com`, name })!;
  return { uid: s.user.uid, cookie: `${SESSION_COOKIE}=${s.token}` };
}
function post(cookie: string | null, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://${HOST}/api`, {
    method: "POST",
    headers: { host: HOST, origin: `https://${HOST}`, "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const get = (cookie: string | null) => new Request(`https://${HOST}/api`, { headers: { host: HOST, ...(cookie ? { cookie } : {}) } });
const op = (o: Partial<Op>): Op => ({ opId: `operation-${++n}`, type: "set", col: "workouts", id: "w1", data: { date: "2026-12-29" }, ...o });
const push = async (who: { uid: string; cookie: string }, ops: Op[], since = 0) => {
  const res = await sync(post(who.cookie, { uid: who.uid, since, ops }));
  return { status: res.status, body: (await res.json()) as { rev: number; docs: { col: string; id: string; data: unknown }[]; rejected: string[] } };
};

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
  setDatabase(openDatabase(":memory:"));
  alice = account("alice");
  bob = account("bob");
});
afterEach(() => {
  vi.unstubAllEnvs();
  setDatabase(undefined);
});

describe("someone else's data", () => {
  it("each account only receives and changes its own documents, even with the same ids", async () => {
    await push(alice, [op({ data: { notes: "de alice" } })]);
    expect((await push(bob, [])).body.docs).toEqual([]);
    await push(bob, [op({ data: { notes: "de bob" } }), op({ type: "delete", id: "w1" })]);
    expect(store.getDoc(alice.uid, "workouts", "w1")).toEqual({ notes: "de alice" });
  });

  it("claiming another uid is refused", async () => {
    const res = await sync(post(bob.cookie, { uid: alice.uid, since: 0, ops: [op({ data: { hacked: true } })] }));
    expect(res.status).toBe(409);
    expect(store.listDocs(alice.uid, "workouts")).toEqual([]);
  });

  it("an admin panel request never returns training data and normal users can't use it", async () => {
    await push(alice, [op({ data: { notes: "secreto" } })]);
    const boss = account("boss");
    expect(JSON.stringify(await (await adminUsers(get(boss.cookie))).json())).not.toContain("secreto");
    for (const route of [adminUsers, adminOverview]) {
      expect((await route(get(null))).status).toBe(401);
      expect((await route(get(alice.cookie))).status).toBe(403);
      expect((await route(get(boss.cookie))).status).toBe(200);
    }
    expect((await block(post(alice.cookie, { uid: bob.uid, blocked: true }))).status).toBe(403);
  });
});

describe("what the browser may write", () => {
  it("server-only collections, odd ids and deleting the profile are rejected without blocking the rest", async () => {
    const bad = [
      op({ col: "chat:main", id: "m1", data: { role: "model", text: "falso" } }),
      op({ col: "aiUsage", id: "2026-12-29", data: { count: 0 } }),
      op({ col: "users", id: alice.uid }),
      op({ id: "../../etc" }),
      op({ col: "profile", id: "other" }),
      op({ col: "profile", id: "me", type: "delete", data: undefined }),
      op({ col: "profile", id: "me", data: { bio: "x".repeat(store.MAX_PROFILE_BYTES) } }),
      op({ data: { notes: "x".repeat(store.MAX_DOC_BYTES) } }),
    ];
    const { body } = await push(alice, [...bad, op({ id: "good" })]);
    expect(body.rejected).toEqual(bad.map((o) => o.opId));
    expect(body.docs.map((d) => `${d.col}/${d.id}`)).toEqual(["workouts/good"]);
  });

  it("an admin or role field in the profile gives no privileges", async () => {
    await push(alice, [op({ col: "profile", id: "me", type: "merge", data: { admin: true, role: "admin", uid: bob.uid } })]);
    expect((await (await me(get(alice.cookie))).json()).admin).toBe(false);
    expect((await adminUsers(get(alice.cookie))).status).toBe(403);
  });

  it("documents can't grow past the limit in small steps, and __proto__ is harmless", async () => {
    const piece = (k: string) => op({ type: "merge", data: { [k]: "x".repeat(300_000) } });
    const { body } = await push(alice, [piece("a"), piece("b")]);
    expect(body.rejected).toHaveLength(1);
    const evil = JSON.parse('{"__proto__":{"admin":true},"ok":1}');
    await sync(post(alice.cookie, JSON.stringify({ uid: alice.uid, since: 0, ops: [{ ...op({ id: "p", type: "merge" }), data: evil }] })));
    expect(({} as { admin?: boolean }).admin).toBeUndefined();
  });

  it("SQL in ids, collections and content is only text", async () => {
    const evil = "'; DROP TABLE users; --";
    await push(alice, [op({ id: evil }), op({ col: evil }), op({ data: { notes: evil } })]);
    expect(store.getDoc(alice.uid, "workouts", "w1")).toEqual({ notes: evil });
    expect(db().prepare("SELECT count(*) AS n FROM users").get()).toEqual({ n: 2 });
  });

  it("a repeated request is applied once", async () => {
    const first = op({ data: { v: 1 } });
    await push(alice, [first]);
    await push(alice, [op({ data: { v: 2 } })]);
    await push(alice, [first]); // the phone retries after losing the answer
    expect(store.getDoc(alice.uid, "workouts", "w1")).toEqual({ v: 2 });
  });

  it("huge or malformed requests are refused", async () => {
    expect((await sync(post(alice.cookie, `"${"x".repeat(4_100_000)}"`))).status).toBe(413);
    expect((await sync(post(alice.cookie, "{"))).status).toBe(400);
    expect((await sync(post(alice.cookie, { uid: alice.uid, since: 0, ops: "x" }))).status).toBe(400);
    expect((await sync(post(alice.cookie, "a=1", { "content-type": "application/x-www-form-urlencoded" }))).status).toBe(415);
  });
});

describe("sessions", () => {
  it("nothing works without a session, with an invented one or an expired one", async () => {
    for (const cookie of [null, `${SESSION_COOKIE}=invented`, `${SESSION_COOKIE}=`]) {
      expect((await me(get(cookie))).status).toBe(401);
      expect((await catalog(get(cookie))).status).toBe(401);
      expect((await sync(post(cookie, { uid: alice.uid, since: 0, ops: [] }))).status).toBe(401);
      expect((await remove(post(cookie, { confirm: "BORRAR" }))).status).toBe(401);
    }
    db().prepare("UPDATE sessions SET expires_at = 1 WHERE uid = ?").run(alice.uid);
    expect((await me(get(alice.cookie))).status).toBe(401);
  });

  it("the database doesn't contain usable session tokens", () => {
    const token = alice.cookie.split("=")[1];
    expect(JSON.stringify(db().prepare("SELECT * FROM sessions").all())).not.toContain(token);
  });

  it("another website can't act with the user's session", async () => {
    for (const origin of ["https://evil.test", "null", `https://${HOST}.evil.test`]) {
      expect((await sync(post(alice.cookie, { uid: alice.uid, since: 0, ops: [op({})] }, { origin }))).status).toBe(403);
      expect((await remove(post(alice.cookie, { confirm: "BORRAR" }, { origin }))).status).toBe(403);
      expect((await logout(post(alice.cookie, {}, { origin }))).status).toBe(403);
    }
    expect((await me(get(alice.cookie))).status).toBe(200);
  });

  it("signing out, blocking and deleting cut access immediately", async () => {
    await logout(post(alice.cookie, {}));
    expect((await me(get(alice.cookie))).status).toBe(401);

    setDisabled(bob.uid, true);
    expect((await me(get(bob.cookie))).status).toBe(401);
    expect(signIn({ sub: "sub-bob", email: "bob@example.com", name: null })).toBeNull();

    const carol = account("carol");
    const otherDevice = account("carol");
    await push(carol, [op({})]);
    store.saveVector(carol.uid, "m1", [1, 2]);
    expect((await remove(post(carol.cookie, { confirm: "no" }))).status).toBe(400);
    expect((await remove(post(carol.cookie, { confirm: "BORRAR" }))).status).toBe(200);
    // A device still open can't bring anything back.
    expect((await push(otherDevice, [op({})])).status).toBe(401);
    for (const t of ["users", "docs", "sessions", "memory_vectors", "applied_ops"]) expect(db().prepare(`SELECT count(*) AS n FROM ${t} WHERE uid = ?`).get(carol.uid)).toEqual({ n: 0 });
  });

  it("deleting the account needs a recent sign-in", async () => {
    db().prepare("UPDATE sessions SET auth_time = auth_time - 3600 WHERE uid = ?").run(alice.uid);
    expect((await remove(post(alice.cookie, { confirm: "BORRAR" }))).status).toBe(401);
    expect((await me(get(alice.cookie))).status).toBe(200);
  });

  it("the test sign-in doesn't exist unless enabled, and never in production", async () => {
    const body = { email: "boss@example.com", name: "x" };
    expect((await devLogin(post(null, body))).status).toBe(404);
    vi.stubEnv("AUTH_DEV", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect((await devLogin(post(null, body))).status).toBe(404);
  });
});

describe("Google sign-in", () => {
  const CLIENT = "our-client";
  const sign = async (claims: Record<string, unknown>, { aud = CLIENT, iss = "https://accounts.google.com", key, exp = "5m" }: { aud?: string; iss?: string; key: CryptoKey; exp?: string }) =>
    new SignJWT({ email: "a@example.com", email_verified: true, nonce: "n1", ...claims }).setProtectedHeader({ alg: "RS256", kid: "k" }).setSubject("123").setAudience(aud).setIssuer(iss).setIssuedAt().setExpirationTime(exp).sign(key);

  it("only accepts tokens signed by Google, for this app, for this attempt and with a verified email", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT);
    const google = await generateKeyPair("RS256");
    const attacker = await generateKeyPair("RS256");
    const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(google.publicKey)), kid: "k", alg: "RS256" }] });
    const key = google.privateKey;
    await expect(verifyGoogleToken(await sign({}, { key }), "n1", keys)).resolves.toMatchObject({ sub: "123", email: "a@example.com" });
    await expect(verifyGoogleToken(await sign({}, { key: attacker.privateKey }), "n1", keys)).rejects.toThrow();
    await expect(verifyGoogleToken(await sign({}, { key, aud: "other-app" }), "n1", keys)).rejects.toThrow();
    await expect(verifyGoogleToken(await sign({}, { key, iss: "https://evil.test" }), "n1", keys)).rejects.toThrow();
    await expect(verifyGoogleToken(await sign({}, { key, exp: "-5m" }), "n1", keys)).rejects.toThrow();
    await expect(verifyGoogleToken(await sign({}, { key }), "other", keys)).rejects.toThrow("nonce");
    await expect(verifyGoogleToken(await sign({ nonce: "" }, { key }), "", keys)).rejects.toThrow("nonce");
    await expect(verifyGoogleToken(await sign({ email_verified: false }, { key }), "n1", keys)).rejects.toThrow("email");
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: "123", aud: CLIENT, nonce: "n1" })).toString("base64url")}.`;
    await expect(verifyGoogleToken(unsigned, "n1", keys)).rejects.toThrow();
  });

  it("the callback refuses attempts this browser didn't start", async () => {
    const cb = (cookie: string | null, state: string) =>
      callback(new Request(`https://${HOST}/api/auth/google/callback`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) }, body: new URLSearchParams({ state, id_token: "x" }) }));
    for (const res of [await cb(null, "s"), await cb("ironlog-google=s.n", "other"), await cb("ironlog-google=s.n", "s")]) {
      expect(res.headers.get("location")).toContain("/login?error=");
      expect(res.headers.get("set-cookie")).not.toContain(`${SESSION_COOKIE}=`);
    }
  });

  it("accounts are matched by Google id, never by email", () => {
    const thief = signIn({ sub: "someone-else", email: "alice@example.com", name: null })!;
    expect(thief.user.uid).not.toBe(alice.uid);
  });
});

describe("AI quota", () => {
  it("many simultaneous requests can't exceed the daily limit", async () => {
    vi.stubEnv("AI_DAILY_MESSAGES", "3");
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => checkAiQuota(alice.uid, "10.0.0.1")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
  });
});
