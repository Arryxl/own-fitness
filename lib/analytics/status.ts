// Where the user is TODAY, computed from their data on every render. The home
// screen shows it and the coach receives it with every message, so neither
// depends on the last report or chat being recent.
import type { BodyMetric, Plan, Workout } from "@/lib/types";
import { weeklyAttendance } from "./attendance";
import { addDays, daysBetween, tsToISODate, weekStart } from "./dates";

/** Without training for this long, old loads and old advice no longer describe the user. */
export const BREAK_DAYS = 21;
/** Coach suggestions nobody answered in this time are about another moment: they stop showing. */
export const SUGGESTION_DAYS = 14;

export interface TrainingStatus {
  lastWorkout: string | null;
  /** Days since the last finished workout (0 = today). */
  daysSince: number | null;
  /** Length of the break before the current streak of training, if the user came back recently. */
  returnedAfterDays: number | null;
  sessionsLast28: number;
  weekDone: number;
  weekPlanned: number;
  /** Planned sessions left this week, today included. */
  weekLeft: number;
  lastWeighIn: string | null;
}

export function trainingStatus(args: {
  plan: Plan | null;
  workouts: Workout[];
  bodyMetrics: Pick<BodyMetric, "ts" | "weightKg">[];
  today: string;
  startDate?: string | null;
}): TrainingStatus {
  const { plan, workouts, bodyMetrics, today, startDate } = args;
  const dates = [...new Set(workouts.filter((w) => w.status === "completed" && !w.extra && w.date <= today).map((w) => w.date))].sort();
  const last = dates.at(-1) ?? null;
  let returnedAfterDays: number | null = null;
  // Only a comeback of the last two weeks matters; after that it's normal training again.
  for (let i = dates.length - 1; i > 0 && daysBetween(dates[i], today) <= 14; i--) {
    const gap = daysBetween(dates[i - 1], dates[i]);
    if (gap >= BREAK_DAYS) {
      returnedAfterDays = gap;
      break;
    }
  }
  const [week] = weeklyAttendance({ plan, workouts, weekStarts: [weekStart(today)], today, startDate });
  const weighed = bodyMetrics.filter((m) => m.weightKg != null).map((m) => tsToISODate(m.ts));
  return {
    lastWorkout: last,
    daysSince: last ? daysBetween(last, today) : null,
    returnedAfterDays,
    sessionsLast28: dates.filter((d) => d > addDays(today, -28)).length,
    weekDone: week.attended,
    weekPlanned: week.planned,
    weekLeft: week.plannedDates.filter((d) => d >= today && !week.attendedDates.includes(d)).length,
    lastWeighIn: weighed.sort().at(-1) ?? null,
  };
}

/** "5 días", "3 semanas", "2 meses". */
export function spanText(days: number): string {
  if (days < 14) return `${days} día${days === 1 ? "" : "s"}`;
  if (days < 60) return `${Math.round(days / 7)} semanas`;
  return `${Math.round(days / 30)} meses`;
}

/** One or two plain sentences about today. Rules, not AI: always current and works offline. */
export function todayNote(s: TrainingStatus, today: string): string {
  if (s.daysSince == null) return "Registra tu primera sesión y aquí verás cómo vas.";
  if (s.daysSince >= BREAK_DAYS) return `Llevas ${spanText(s.daysSince)} sin entrenar. Vuelve con menos peso: la app ya te lo sugiere más bajo.`;
  if (s.returnedAfterDays) return `Volviste después de ${spanText(s.returnedAfterDays)}. Esta semana deja 3 repeticiones en reserva y no busques récords.`;
  if (s.daysSince >= 7) return `Llevas ${spanText(s.daysSince)} sin entrenar. Retoma con la próxima sesión del plan.`;
  const parts: string[] = [];
  if (s.weekPlanned > 0) {
    const left = s.weekPlanned - s.weekDone;
    if (left <= 0) parts.push("Semana completa. Buen trabajo.");
    else if (s.weekLeft >= left) parts.push(`Te ${left === 1 ? "falta 1 sesión" : `faltan ${left} sesiones`} para completar la semana.`);
    else parts.push(`Vas ${s.weekDone} de ${s.weekPlanned} esta semana. Puedes recuperar una sesión en un día libre.`);
  }
  const weighDays = s.lastWeighIn ? daysBetween(s.lastWeighIn, today) : null;
  if (weighDays == null) parts.push("Aún no registras tu peso.");
  else if (weighDays > 10) parts.push(`Hace ${spanText(weighDays)} que no te pesas.`);
  return parts.join(" ") || "Vas al día.";
}

/** A report only describes "now" if it covers this week or the one that just ended. */
export function isCurrentReport(r: { periodStart: string }, today: string): boolean {
  return r.periodStart >= addDays(weekStart(today), -7);
}

export function isFreshSuggestion(s: { createdAt: number }, now: number): boolean {
  return now - s.createdAt < SUGGESTION_DAYS * 86_400_000;
}

/** After this silence, a new message starts a new conversation. */
export const CHAT_GAP_MS = 8 * 3_600_000;

/**
 * Messages of the ongoing conversation (oldest first): the ones after the last
 * long silence and after `since` (the user pressed "Nueva conversación").
 */
export function currentConversation<T extends { ts: number }>(messages: T[], now: number, since = 0): T[] {
  const sorted = [...messages].sort((a, b) => a.ts - b.ts);
  let next = now;
  let i = sorted.length;
  while (i > 0 && sorted[i - 1].ts > since && next - sorted[i - 1].ts < CHAT_GAP_MS) next = sorted[--i].ts;
  return sorted.slice(i);
}
