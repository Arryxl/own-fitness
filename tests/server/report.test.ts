// The weekly report against the real route and database, with the fake AI.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addDays, todayISO, weekStart } from "@/lib/analytics/dates";
import type { AiReport } from "@/lib/types";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.stubEnv("AI_FAKE", "1");

const { openDatabase, useDatabase: setDatabase } = await import("@/lib/server/db");
const { signIn, SESSION_COOKIE } = await import("@/lib/server/session");
const store = await import("@/lib/server/store");
const { UserData } = await import("@/lib/server/userData");
const { POST } = await import("@/app/api/ai/report/route");

const today = todayISO();
const monday = addDays(weekStart(today), -7);
let uid: string;
let cookie: string;

const ask = async (body: object) => {
  const headers = { host: "app.test", origin: "https://app.test", "content-type": "application/json", cookie };
  const res = await POST(new Request("https://app.test/api/ai/report", { method: "POST", headers, body: JSON.stringify({ today, ...body }) }));
  expect(res.status).toBe(200);
  return (await res.json()) as { id: string; existing?: boolean };
};
const reports = () => store.listDocs<AiReport>(uid, "aiReports");
const train = (date: string) => store.putDoc(uid, "workouts", { date, status: "completed", entries: [], sessionKey: "a", startedAt: 0, updatedAt: 0 });

beforeEach(() => {
  setDatabase(openDatabase(":memory:"));
  const s = signIn({ sub: "s", email: "a@example.com", name: "a" })!;
  uid = s.user.uid;
  cookie = `${SESSION_COOKIE}=${s.token}`;
  store.putDoc(uid, "profile", { onboardingCompletedAt: 1, aiConsent: { accepted: true, at: 1 }, trainingDays: [1, 3, 5], startDate: "2026-01-01" }, "me");
});
afterEach(() => setDatabase(undefined));

it("a partial report doesn't block the final one, and there is only one per week", async () => {
  store.putDoc(uid, "aiReports", { type: "adhoc", periodStart: monday, createdAt: 1 }, "partial");
  expect(await ask({ auto: true })).toEqual({ id: "partial" });
  expect(reports()).toHaveLength(1);
  expect(reports()[0].type).toBe("weekly");
  expect(await ask({ auto: true })).toEqual({ id: "partial", existing: true });
});

it("a past week is judged with what was known when it ended", async () => {
  train(monday);
  train(today);
  const past = new UserData(uid, today).asOf(addDays(monday, 6));
  expect((await past.workouts()).map((w) => w.date)).toEqual([monday]);
});

it("old training doesn't count as enough recent data", async () => {
  for (const d of [-80, -78, -76, -74]) train(addDays(today, d));
  await ask({});
  expect(reports()[0].verdict).toBe("insufficient_data");
});
