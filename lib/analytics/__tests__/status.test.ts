import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/types";
import { endTime, isStaleWorkout } from "@/lib/workout";
import { suggestNext } from "../progression";
import { CHAT_GAP_MS, currentConversation, isCurrentReport, isFreshSuggestion, todayNote, trainingStatus } from "../status";
import { exerciseHistory } from "../strength";
import { entry, set, workout } from "./fixtures";

const plan = { id: "p", sessions: [1, 3, 5].map((weekday, i) => ({ key: `s${i}`, name: `S${i}`, kind: "lifting", weekday, items: [], estimatedMinutes: 60 })) } as unknown as Plan;
const at = (d: string) => new Date(`${d}T12:00:00`).getTime();
const status = (today: string, dates: string[], weighed: string[] = []) =>
  trainingStatus({ plan, workouts: dates.map((d) => workout(d, [])), bodyMetrics: weighed.map((d) => ({ ts: at(d), weightKg: 80 })), today });

describe("training status", () => {
  it("counts from the last workout and notices a comeback after a long break", () => {
    const s = status("2026-12-31", ["2026-10-19", "2026-12-29"]);
    expect(s).toMatchObject({ lastWorkout: "2026-12-29", daysSince: 2, returnedAfterDays: 71, sessionsLast28: 1 });
    expect(todayNote(s, "2026-12-31")).toMatch(/Volviste después de 2 meses/);
  });

  it("during a break it talks about the break, not about the old sessions", () => {
    const s = status("2026-12-28", ["2026-10-19"]);
    expect(s).toMatchObject({ daysSince: 70, returnedAfterDays: null, sessionsLast28: 0 });
    expect(todayNote(s, "2026-12-28")).toMatch(/Llevas 2 meses sin entrenar/);
  });

  it("changes with the data of the week", () => {
    const wed = "2026-12-30";
    expect(todayNote(status(wed, ["2026-12-28"], [wed]), wed)).toBe("Te faltan 2 sesiones para completar la semana.");
    expect(todayNote(status(wed, ["2026-12-28", wed], [wed]), wed)).toBe("Te falta 1 sesión para completar la semana.");
    expect(todayNote(status(wed, [], []), wed)).toMatch(/primera sesión/);
  });

  it("ignores extra blocks, unfinished sessions and future dates", () => {
    const ws = [workout("2026-12-28", [], { extra: true }), workout("2026-12-28", [], { status: "in_progress" }), workout("2027-01-08", [])];
    expect(trainingStatus({ plan, workouts: ws, bodyMetrics: [], today: "2026-12-30" }).lastWorkout).toBeNull();
  });
});

describe("what still counts as current", () => {
  it("only reports about this week or the last one", () => {
    expect(isCurrentReport({ periodStart: "2026-12-28" }, "2026-12-31")).toBe(true);
    expect(isCurrentReport({ periodStart: "2026-12-21" }, "2026-12-31")).toBe(true);
    expect(isCurrentReport({ periodStart: "2026-10-19" }, "2026-12-31")).toBe(false);
  });

  it("suggestions expire after two weeks", () => {
    expect(isFreshSuggestion({ createdAt: at("2026-12-20") }, at("2026-12-31"))).toBe(true);
    expect(isFreshSuggestion({ createdAt: at("2026-10-28") }, at("2026-12-31"))).toBe(false);
  });

  it("a long silence or 'Nueva conversación' starts a new chat", () => {
    const now = at("2026-12-31");
    const old = { ts: at("2026-10-19") };
    const [a, b] = [{ ts: now - 3 * 3_600_000 }, { ts: now - 60_000 }];
    expect(currentConversation([b, old, a], now)).toEqual([a, b]);
    expect(currentConversation([old, a, b], now, a.ts)).toEqual([b]);
    expect(currentConversation([old], now)).toEqual([]);
    expect(currentConversation([a, b], b.ts + CHAT_GAP_MS)).toEqual([]);
  });
});

describe("load after a break", () => {
  const item = { sets: 3, repMin: 8, repMax: 12, rirTarget: 2 };
  const machine = { equipment: ["machine" as const], displayUnit: "kg" as const, weightIsPerHand: false, metric: "reps" as const };
  const suggest = (today: string) => {
    const history = exerciseHistory([workout("2026-10-19", [entry("leg_press", [set(12, 100), set(12, 100), set(12, 100)])])], "leg_press");
    return suggestNext({ item, exercise: machine, last: history.at(-1), today } as unknown as Parameters<typeof suggestNext>[0]);
  };
  it("suggests less weight than before, and less the longer the break", () => {
    expect(suggest("2026-10-22").kind).not.toBe("resume");
    const month = suggest("2026-11-19");
    const long = suggest("2026-12-31");
    expect([month.kind, long.kind]).toEqual(["resume", "resume"]);
    expect(month.weightKg!).toBeLessThan(100);
    expect(long.weightKg!).toBeLessThan(month.weightKg!);
    expect(long.weightKg!).toBeGreaterThanOrEqual(75);
  });
});

describe("sessions left open or edited", () => {
  const h = 3_600_000;
  it("one left open is stale and ended at its last change", () => {
    const w = { startedAt: 0, endedAt: null, updatedAt: h };
    expect(isStaleWorkout(w, 13 * h)).toBe(true);
    expect(isStaleWorkout(w, 2 * h)).toBe(false);
    expect(endTime(w, 70 * 24 * h)).toBe(h);
    expect(endTime(w, 2 * h)).toBe(2 * h);
  });
  it("editing a saved session keeps its duration", () => {
    expect(endTime({ startedAt: 0, endedAt: h, updatedAt: h }, 99 * h)).toBe(h);
  });
});
