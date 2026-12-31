import "server-only";
import { addDays, parseISODate, todayISO } from "@/lib/analytics/dates";
import { mergeExercises, mergeFoods } from "@/lib/catalog";
import { PROFILE_COL, PROFILE_ID } from "@/lib/db/ops";
import { seed } from "@/lib/seed";
import type { Activity, BodyMetric, Exercise, ExerciseOverride, Food, Meal, PersonalRecord, Plan, Profile, Workout } from "@/lib/types";
import { catalogExercises, catalogFoods } from "./catalog";
import { getDoc, listDocs } from "./store";

/**
 * Lazily loads ONE user's data from the database, caching each collection for
 * the lifetime of a single request. The uid always comes from the verified
 * session, never from the request body.
 */
export class UserData {
  /** The same user's data as it was at the end of `day` (reports about a past week). */
  asOf(day: string): UserData {
    return day < this.today ? new UserData(this.uid, day) : this;
  }

  private cache = new Map<string, Promise<unknown>>();
  constructor(
    public readonly uid: string,
    public readonly today: string = todayISO(),
  ) {}

  private memo<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (!this.cache.has(key)) this.cache.set(key, load());
    return this.cache.get(key) as Promise<T>;
  }

  private col<T>(name: string, idField = "id"): Promise<T[]> {
    return this.memo(name, async () => listDocs<T>(this.uid, name, idField));
  }

  /** Documents between `since` and `until`, oldest first. */
  private async recent<T, K extends keyof T>(name: string, key: K, since: T[K], until: T[K]): Promise<T[]> {
    return (await this.col<T>(name)).filter((d) => d[key] >= since && d[key] <= until).sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));
  }

  profile(): Promise<Profile | null> {
    return this.memo("profile", async () => getDoc(this.uid, PROFILE_COL, PROFILE_ID) as unknown as Profile | null);
  }

  async templates() {
    return seed().programTemplates;
  }
  async addOns() {
    return seed().addOns;
  }

  exercises(): Promise<Exercise[]> {
    return this.memo("exercises", async () => {
      const [overrides, p] = await Promise.all([this.col<ExerciseOverride>("exerciseOverrides"), this.profile()]);
      return mergeExercises(catalogExercises(), overrides, { units: p?.units ?? "mixed", unavailableEquipment: p?.unavailableEquipment ?? [] });
    });
  }
  async exerciseMap() {
    return new Map((await this.exercises()).map((e) => [e.id, e]));
  }
  plans() {
    return this.col<Plan>("plans");
  }
  async activePlan(): Promise<Plan | null> {
    const [p, plans] = await Promise.all([this.profile(), this.plans()]);
    return plans.find((x) => x.id === p?.activePlanId) ?? null;
  }
  records() {
    return this.col<PersonalRecord>("personalRecords", "exerciseId");
  }
  workouts() {
    const since = addDays(this.today, -200);
    return this.recent<Workout, "date">("workouts", "date", since, this.today);
  }
  bodyMetrics() {
    const since = Date.now() - 400 * 86400000;
    return this.recent<BodyMetric, "ts">("bodyMetrics", "ts", since, parseISODate(addDays(this.today, 1)).getTime() - 1);
  }
  meals() {
    const since = addDays(this.today, -60);
    return this.recent<Meal, "date">("meals", "date", since, this.today);
  }
  activity() {
    const since = addDays(this.today, -60);
    return this.recent<Activity, "date">("activity", "date", since, this.today);
  }
  foods(): Promise<Food[]> {
    return this.memo("foodsMerged", async () => {
      const [p, mine] = await Promise.all([this.profile(), this.col<Food>("foods")]);
      return mergeFoods(catalogFoods(p?.country), mine);
    });
  }
}
