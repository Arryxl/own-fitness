import { expect, type Page } from "@playwright/test";
import seedJson from "../data/seed/rutinas_seed.json";
import { addDays, todayISO, weekStart } from "../lib/analytics/dates";
import { bestVariant, planFromTemplate } from "../lib/plans";
import type { ProgramTemplate } from "../lib/seed/schema";

/** Signs in a brand-new test account (the server only allows this with AUTH_DEV=1). Returns its uid. */
export async function signInAs(page: Page, name: string): Promise<string> {
  await page.goto("/login");
  const uid = await page.evaluate(
    async ([email, name]) => {
      const res = await fetch("/api/auth/dev", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, name }) });
      return ((await res.json()) as { uid: string }).uid;
    },
    [`${name.toLowerCase()}-${Date.now()}@example.com`, name],
  );
  expect(uid).toBeTruthy();
  await page.goto("/");
  await expect(page.getByText(/Paso 1 de 6/)).toBeVisible();
  return uid;
}

/** What the server still stores about an account. */
export async function remains(page: Page, uid: string): Promise<{ users: number; docs: number; sessions: number }> {
  return (await (await page.request.get(`/api/auth/dev?uid=${uid}`)).json()) as { users: number; docs: number; sessions: number };
}

const today = todayISO();
const ts = (date: string) => new Date(`${date}T12:00:00`).getTime();

/** Some training 73 days ago (with its report and note), a long break and one recent session. */
function account() {
  const t = (seedJson as unknown as { programTemplates: ProgramTemplate[] }).programTemplates.find((x) => x.id === "H1")!;
  const old = addDays(today, -73);
  const plan = planFromTemplate(t, { id: "plan1", variant: bestVariant(t, [1, 3, 5]), startDate: old, now: ts(old) });
  const workout = (id: string, date: string, k: number, kg: number) => {
    const s = plan.sessions[k % plan.sessions.length];
    return {
      col: "workouts",
      id,
      data: {
        date, planId: plan.id, sessionKey: s.key, sessionName: s.name, sessionKind: s.kind, extra: false, status: "completed",
        startedAt: ts(date), endedAt: ts(date) + 3_600_000, effort: 7, notes: "", updatedAt: ts(date),
        entries: s.items.map((i) => ({
          exerciseId: i.exerciseId, plannedExerciseId: i.exerciseId, substitutionReason: null, nameSnapshot: i.exerciseId, repUnit: i.repUnit, notes: "",
          sets: Array.from({ length: i.sets }, (_, n) => ({ idx: n, reps: i.repMin + 1, weightKg: kg, enteredValue: kg, enteredUnit: "kg", rir: 2, isWarmup: false, done: true })),
        })),
      },
    };
  };
  const report = (id: string, start: string) => ({
    col: "aiReports",
    id,
    data: {
      type: "weekly", periodStart: start, periodEnd: addDays(start, 6), model: "prueba", createdAt: ts(addDays(start, 8)), verdict: "insufficient_data",
      summary: "INFORME VIEJO: solo hay una sesión registrada, así que todavía no se puede saber si vas bien. Registra tus entrenamientos y tu peso.",
      signals: [{ key: "constancia", status: "warn", detail: "1 de 3 sesiones" }, { key: "peso", status: "unknown", detail: "Sin pesajes" }],
      actions: ["Completa las 3 sesiones de la semana", "Pésate 3 veces"], dataUsed: {},
    },
  });
  return [
    {
      col: "profile", id: "me",
      data: {
        schemaVersion: 2, displayName: "Maximiliano", birthDate: "1996-04-12", sex: "male", heightCm: 175, startWeightKg: 88, goal: "definicion", trainingDays: [1, 3, 5], level: "principiante",
        unavailableEquipment: [], trainingPlace: "gym", emphasis: "equilibrado", injuries: "", country: "CO", currency: "COP", weeklyBudget: 150000, dietaryRestrictions: [], dietNotes: "", units: "mixed",
        healthAcceptedAt: 1, privacyAcceptedAt: 1, aiConsent: { accepted: true, at: 1 }, onboardingStep: 6, onboardingCompletedAt: 1, activePlanId: "plan1", proteinTargetG: null, stepsTarget: 8000,
        stepsBaseline: null, startDate: old, restTimerDefaultSec: 90, timezone: "America/Bogota", createdAt: ts(old),
      },
    },
    { col: "plans", id: "plan1", data: plan },
    workout("w1", old, 0, 40),
    workout("w2", addDays(old, 2), 1, 42.5),
    workout("w3", addDays(today, -2), 0, 40),
    report("r1", weekStart(old)),
    { col: "memories", id: "m1", data: { text: "NOTA VIEJA: le cuesta mantener la constancia", kind: "insight", sourceRef: "aiReports/r1", createdAt: ts(addDays(old, 9)), status: "pending" } },
    ...[-70, -6, -4, -2, 0].map((d, i) => ({ col: "bodyMetrics", id: `b${i}`, data: { ts: ts(addDays(today, d)), weightKg: 88 - i * 0.4, waistCm: 96 - i * 0.5, chestCm: 104, armCm: 35, notes: "" } })),
    ...[-3, -2, -1, 0].map((d) => ({ col: "activity", id: addDays(today, d), data: { date: addDays(today, d), steps: 6200 - d * 1500, walkMinutes: 30, notes: "" } })),
    ...[-1, 0].map((d, i) => ({ col: "meals", id: `c${i}`, data: { ts: ts(addDays(today, d)), date: addDays(today, d), text: "Almuerzo: arroz, fríjoles, pechuga de pollo a la plancha y ensalada", items: [], proteinG: 48, kcal: 720, estCost: null, source: "ai" } })),
  ];
}

export async function seedAccount(page: Page) {
  const uid = await signInAs(page, "Max");
  const ops = account().map((o, i) => ({ opId: `seed-op-${i}-${Date.now()}`, type: "set", ...o }));
  const rejected = await page.evaluate(async (body) => {
    const res = await fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return res.ok ? ((await res.json()) as { rejected: string[] }).rejected : [`HTTP ${res.status}`];
  }, { uid, since: 0, ops });
  expect(rejected).toEqual([]);
  // Bring the seeded data to this browser before opening the app with it.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("link", { name: "Cancelar" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator("main h1")).toBeVisible();
}
