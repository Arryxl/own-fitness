"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { addDays, parseISODate, todayISO } from "@/lib/analytics/dates";
import { isFreshSuggestion } from "@/lib/analytics/status";
import { mergeExercises, mergeFoods } from "@/lib/catalog";
import { openLocalDb } from "@/lib/db/client";
import type { LocalDb } from "@/lib/db/local";
import { PROFILE_COL, chatCollection } from "@/lib/db/ops";
import type { AddOn, ProgramTemplate, RecommendationRule } from "@/lib/seed/schema";
import type {
  Activity,
  AiReport,
  BodyMetric,
  CatalogExercise,
  ChatMessage,
  Exercise,
  ExerciseOverride,
  Food,
  Meal,
  Memory,
  PersonalRecord,
  Plan,
  PlanChangeProposal,
  Profile,
  Workout,
} from "@/lib/types";
import { useToday } from "@/lib/hooks/useToday";
import { useAuth } from "./AuthProvider";

export interface Catalog {
  exercises: CatalogExercise[];
  templates: ProgramTemplate[];
  addOns: AddOn[];
  rules: RecommendationRule[];
  foods: Food[];
  ready: boolean;
}

export interface AppData {
  uid: string;
  profile: Profile | null;
  /** "missing" only once the server confirms there is no profile (never from an empty device). */
  profileState: "loading" | "missing" | "ready";
  catalog: Catalog;
  exercises: Exercise[];
  exerciseMap: Map<string, Exercise>;
  overrides: Map<string, ExerciseOverride>;
  templates: ProgramTemplate[];
  addOns: AddOn[];
  plans: Plan[];
  activePlan: Plan | null;
  records: Map<string, PersonalRecord>;
  workouts: Workout[];
  bodyMetrics: BodyMetric[];
  activity: Activity[];
  meals: Meal[];
  foods: Food[];
  userFoods: Map<string, Food>;
  reports: AiReport[];
  proposals: PlanChangeProposal[];
  pendingMemories: Memory[];
  ready: boolean;
  hasPendingWrites: boolean;
}

const Ctx = createContext<AppData | null>(null);

const DbCtx = createContext<LocalDb | null>(null);
const NO_DOCS: never[] = [];
const noSubscription = () => () => {};

/** A collection of the user's data on this device; the array only changes when its content does. */
function useList<T>(db: LocalDb | null, col: string): T[] {
  return useSyncExternalStore(
    db?.subscribe ?? noSubscription,
    () => (db ? (db.list(col) as unknown as T[]) : NO_DOCS),
    () => NO_DOCS,
  );
}

/** Documents from `since` on, oldest first. */
function useRecent<T, K extends keyof T>(list: T[], key: K, since: T[K]): T[] {
  return useMemo(() => list.filter((d) => d[key] >= since).sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0)), [list, key, since]);
}

const newestFirst = (a: { createdAt: number }, b: { createdAt: number }) => b.createdAt - a.createdAt;

export function useUserList<T>(col: string): T[] {
  return useList<T>(useContext(DbCtx), col);
}

export function useChatMessages(chatId: string): ChatMessage[] {
  const all = useUserList<ChatMessage>(chatCollection(chatId));
  return useMemo(() => [...all].sort((a, b) => a.ts - b.ts).slice(-60), [all]);
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const uid = status === "signed_in" ? (user?.uid ?? null) : null;
  const [since] = useState(() => {
    const today = todayISO();
    return { workouts: addDays(today, -400), activity: addDays(today, -180), meals: addDays(today, -90), metricsTs: Date.now() - 730 * 86400000 };
  });

  const [opened, setOpened] = useState<LocalDb | null>(null);
  useEffect(() => {
    if (!uid) return;
    let live = true;
    void openLocalDb(uid).then((d) => live && setOpened(d));
    return () => {
      live = false;
    };
  }, [uid]);
  const db = opened?.uid === uid ? opened : null;
  // Re-render on any change (pending count, first sync, catalog).
  const version = useSyncExternalStore(db?.subscribe ?? noSubscription, () => db?.version ?? 0, () => 0);

  const profile = (useList<Profile>(db, PROFILE_COL)[0] as Profile | undefined) ?? null;
  const overrides = useList<ExerciseOverride>(db, "exerciseOverrides");
  const plans = useList<Plan>(db, "plans");
  const recordDocs = useList<Omit<PersonalRecord, "exerciseId"> & { id: string }>(db, "personalRecords");
  const workouts = useRecent(useList<Workout>(db, "workouts"), "date", since.workouts);
  const bodyMetrics = useRecent(useList<BodyMetric>(db, "bodyMetrics"), "ts", since.metricsTs);
  const activity = useRecent(useList<Activity>(db, "activity"), "date", since.activity);
  const meals = useRecent(useList<Meal>(db, "meals"), "date", since.meals);
  const userFoods = useList<Food>(db, "foods");
  const allReports = useList<AiReport>(db, "aiReports");
  const allProposals = useList<PlanChangeProposal>(db, "proposals");
  const allMemories = useList<Memory>(db, "memories");

  // Read during render; `version` makes the memo below notice when they move.
  const synced = db?.synced ?? false;
  const pending = db?.pending ?? 0;
  const cat = db?.catalog ?? null;

  const { today } = useToday();
  const value = useMemo<AppData | null>(() => {
    void version;
    const now = parseISODate(today).getTime();
    if (!uid) return null;
    const p = profile;
    const catalog: Catalog = {
      exercises: cat?.exercises ?? [],
      templates: cat?.templates ?? [],
      addOns: cat?.addOns ?? [],
      rules: cat?.rules ?? [],
      foods: cat?.foods[p?.country === "CO" ? "CO" : "DEFAULT"] ?? [],
      ready: !!cat,
    };
    const exercises = mergeExercises(catalog.exercises, overrides, { units: p?.units ?? "mixed", unavailableEquipment: p?.unavailableEquipment ?? [] });
    return {
      uid,
      profile: p,
      profileState: p ? "ready" : synced ? "missing" : "loading",
      catalog,
      exercises,
      exerciseMap: new Map(exercises.map((e) => [e.id, e])),
      overrides: new Map(overrides.map((o) => [o.id, o])),
      templates: catalog.templates,
      addOns: catalog.addOns,
      plans,
      activePlan: plans.find((x) => x.id === p?.activePlanId) ?? null,
      records: new Map(recordDocs.map(({ id, ...r }) => [id, { ...r, exerciseId: id } as PersonalRecord])),
      workouts,
      bodyMetrics,
      activity,
      meals,
      foods: mergeFoods(catalog.foods, userFoods),
      userFoods: new Map(userFoods.map((f) => [f.id, f])),
      reports: [...allReports].sort(newestFirst).slice(0, 12),
      proposals: allProposals.filter((x) => x.status === "pending" && isFreshSuggestion(x, now)),
      pendingMemories: allMemories.filter((x) => x.status === "pending" && isFreshSuggestion(x, now)),
      ready: synced && catalog.ready,
      hasPendingWrites: pending > 0,
    };
  }, [uid, today, version, profile, synced, pending, cat, overrides, plans, recordDocs, workouts, bodyMetrics, activity, meals, userFoods, allReports, allProposals, allMemories]);

  return (
    <DbCtx.Provider value={db}>
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </DbCtx.Provider>
  );
}

export function useData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useData requires a signed-in user inside DataProvider");
  return v;
}

export function useOptionalData(): AppData | null {
  return useContext(Ctx);
}
