"use client";

import { Play } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { Card, PageHeader } from "@/components/ui";
import { WorkoutLogger } from "@/components/workout/WorkoutLogger";
import { extrasForDate, sessionForDate } from "@/lib/analytics/attendance";
import { WEEKDAY_LONG } from "@/lib/format";
import { useStartWorkout } from "@/lib/hooks/useStartWorkout";
import { useToday } from "@/lib/hooks/useToday";
import type { PlanSession } from "@/lib/types";
import { estimateMinutes } from "@/lib/workout";

export default function TrainPage() {
  const data = useData();
  const { today } = useToday();
  const start = useStartWorkout();
  const active = data.workouts.find((w) => w.status === "in_progress");
  if (active) return <WorkoutLogger key={active.id} initial={active} />;

  const plan = data.activePlan;
  const todayKeys = [sessionForDate(plan, today)?.key, ...extrasForDate(plan, today).map((s) => s.key)];
  const sessions = [...(plan?.sessions ?? [])].sort((a, b) => Number(todayKeys.includes(b.key)) - Number(todayKeys.includes(a.key)));
  const when = (s: PlanSession) => (todayKeys.includes(s.key) ? "Hoy" : s.weekday ? WEEKDAY_LONG[s.weekday - 1] : "Sin día fijo");

  return (
    <div className="animate-rise mx-auto max-w-2xl">
      <PageHeader title="Entrenar" subtitle="¿Qué vas a hacer?" back={{ href: "/", label: "Hoy" }} />
      <Card className="!p-0">
        <ul className="divide-y divide-line">
          {sessions.map((s) => (
            <Row key={s.key} label={`Iniciar ${s.name}`} title={s.name} hint={`${when(s)} · ~${estimateMinutes(s)} min`} onClick={() => start(s)} />
          ))}
          <Row label="Iniciar entrenamiento libre" title="Entrenamiento libre" hint="Empieza vacío y añade ejercicios" onClick={() => start(null)} />
        </ul>
      </Card>
    </div>
  );
}

function Row({ label, title, hint, onClick }: { label: string; title: string; hint: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" aria-label={label} onClick={onClick} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-sunken sm:px-5">
        <span className="flex-1">
          <span className="block font-semibold leading-tight">{title}</span>
          <span className="mt-0.5 block text-sm text-muted first-letter:uppercase">{hint}</span>
        </span>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
          <Play className="size-4" />
        </span>
      </button>
    </li>
  );
}
