"use client";

// Generates last week's AI report automatically when the app opens and a
// closed week with data has no report yet (no server cron needed).
import { useEffect, useRef } from "react";
import { authedFetch, useAuth } from "@/components/providers/AuthProvider";
import { useData } from "@/components/providers/DataProvider";
import { syncNow } from "@/lib/db/client";
import { addDays, weekStart } from "@/lib/analytics/dates";
import { useAiEnabled } from "@/lib/hooks/useAi";
import { useToday } from "@/lib/hooks/useToday";

const KEY = "ironlog:auto-report:";
/** After a failure (no signal, AI busy) it tries again, but not on every screen. */
const RETRY_MS = 6 * 3_600_000;

export function AutoWeeklyReport() {
  const { user } = useAuth();
  const data = useData();
  const { today } = useToday();
  const tried = useRef("");
  const ai = useAiEnabled();

  useEffect(() => {
    if (!ai.enabled || !user || !data.ready || !navigator.onLine) return;
    const lastMonday = addDays(weekStart(today), -7);
    if (tried.current === lastMonday) return;
    const lastSunday = addDays(lastMonday, 6);
    const hasData = data.workouts.some((w) => w.status === "completed" && w.date >= lastMonday && w.date <= lastSunday);
    const hasReport = data.reports.some((r) => r.type === "weekly" && r.periodStart === lastMonday);
    if (!hasData || hasReport) return;
    try {
      if (Date.now() - Number(localStorage.getItem(KEY + lastMonday)) < RETRY_MS) return;
      localStorage.setItem(KEY + lastMonday, String(Date.now()));
    } catch {
      /* storage unavailable */
    }
    tried.current = lastMonday;
    authedFetch("/api/ai/report", { method: "POST", body: JSON.stringify({ periodStart: lastMonday, auto: true }) }).then(() => syncNow()).catch(() => {});
  }, [user, data.ready, data.workouts, data.reports, ai.enabled, today]);

  return null;
}
