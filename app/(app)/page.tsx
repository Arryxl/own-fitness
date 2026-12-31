"use client";

import clsx from "clsx";
import { ArrowRight, Check, Play } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { useData } from "@/components/providers/DataProvider";
import { QuickLog } from "@/components/today/QuickLog";
import { Badge, Button, Card, LinkButton, PageHeader, ProgressBar } from "@/components/ui";
import { extrasForDate, sessionForDate } from "@/lib/analytics/attendance";
import { weekStart } from "@/lib/analytics/dates";
import { todayNote, trainingStatus } from "@/lib/analytics/status";
import { WEEKDAY_SHORT, fmtDate, fmtShortDate } from "@/lib/format";
import { useStartWorkout } from "@/lib/hooks/useStartWorkout";
import { useToday } from "@/lib/hooks/useToday";
import type { PlanSession, Workout } from "@/lib/types";
import { PLACE_LABEL, placeOf, weekActivity, type DayActivity } from "@/lib/week";
import { estimateMinutes, isStaleWorkout, workoutProgress } from "@/lib/workout";

export default function TodayPage() {
  const data = useData();
  const { today } = useToday();
  const start = useStartWorkout();
  const { activePlan: plan, workouts, profile, bodyMetrics } = data;

  const active = workouts.find((w) => w.status === "in_progress");
  const isDone = (s: PlanSession) => workouts.some((w) => w.status === "completed" && w.date === today && w.sessionKey === s.key);
  const status = useMemo(() => trainingStatus({ plan, workouts, bodyMetrics, today, startDate: profile?.startDate }), [plan, workouts, bodyMetrics, today, profile?.startDate]);
  const days = useMemo(() => weekActivity(plan, workouts, weekStart(today)), [plan, workouts, today]);

  return (
    <div className="animate-rise space-y-3">
      <PageHeader title={profile?.displayName ? `Hola, ${profile.displayName}` : "Hoy"} subtitle={fmtDate(today)} />

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
        <div className="space-y-3">
          <Card>{active ? <ActiveWorkout w={active} /> : <TodaySession doneToday={workouts.find((w) => w.status === "completed" && w.date === today && !w.extra)} />}</Card>
          {extrasForDate(plan, today).map((s) => (
            <Card key={s.key} className="flex items-center gap-3">
              <span className="flex-1">
                <span className="block font-semibold leading-tight">{s.name}</span>
                <span className="text-sm text-muted">
                  {PLACE_LABEL[placeOf(s)]} · ~{s.estimatedMinutes} min
                </span>
              </span>
              {isDone(s) ? (
                <Badge tone="primary">
                  <Check className="size-3.5" /> Hecho
                </Badge>
              ) : (
                <Button size="sm" variant="soft" onClick={() => start(s)} aria-label={`Iniciar ${s.name}`}>
                  Iniciar
                </Button>
              )}
            </Card>
          ))}
        </div>

        <div className="space-y-3">
          <Card>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-bold">Esta semana</h2>
              {status.weekPlanned > 0 && (
                <span className="num text-sm font-semibold text-muted">
                  {status.weekDone} de {status.weekPlanned} {status.weekPlanned === 1 ? "sesión" : "sesiones"}
                </span>
              )}
            </div>
            <WeekDots days={days} today={today} />
            <p className="mt-3 text-sm">{todayNote(status, today)}</p>
            <Link href="/coach" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">
              {data.proposals.length > 0 ? `Revisar ${data.proposals.length} propuesta${data.proposals.length === 1 ? "" : "s"} del coach` : "Preguntar al coach"} <ArrowRight className="size-4" />
            </Link>
          </Card>
          <QuickLog />
        </div>
      </div>
    </div>
  );
}

function TodaySession({ doneToday }: { doneToday?: Workout }) {
  const data = useData();
  const { today } = useToday();
  const start = useStartWorkout();
  const session = sessionForDate(data.activePlan, today);

  if (doneToday)
    return (
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
          <Check className="size-6" />
        </span>
        <span className="flex-1">
          <span className="block text-sm text-muted">Sesión de hoy completada</span>
          <span className="block font-bold leading-tight">{doneToday.sessionName}</span>
        </span>
        <LinkButton href="/progreso?v=historial" variant="soft" size="sm">
          Ver
        </LinkButton>
      </div>
    );
  if (!data.activePlan)
    return (
      <>
        <h2 className="text-xl font-extrabold">Elige tu rutina</h2>
        <p className="mt-1 text-sm text-muted">Te recomendamos las que van con tu objetivo, tu nivel y tus días.</p>
        <LinkButton href="/rutinas" size="lg" className="mt-4 w-full">
          Ver rutinas recomendadas
        </LinkButton>
        <Button variant="ghost" className="mt-1 w-full" onClick={() => start(null)}>
          Entrenar sin rutina
        </Button>
      </>
    );
  if (!session)
    return (
      <>
        <p className="text-sm font-semibold text-muted">Hoy</p>
        <h2 className="text-xl font-extrabold">Descanso</h2>
        <LinkButton href="/entrenar" variant="soft" className="mt-4 w-full">
          Entrenar de todos modos
        </LinkButton>
      </>
    );
  return (
    <>
      <p className="text-sm font-semibold text-primary">Hoy toca</p>
      <h2 className="text-xl font-extrabold leading-tight">{session.name}</h2>
      <p className="mt-1 text-sm text-muted">
        {session.items.length} ejercicio{session.items.length === 1 ? "" : "s"} · ~{estimateMinutes(session)} min
      </p>
      <Button size="lg" className="mt-4 w-full" onClick={() => start(session)}>
        <Play className="size-5" /> Empezar
      </Button>
      <Link href="/entrenar" className="mt-1 flex min-h-11 items-center justify-center text-sm font-semibold text-muted hover:text-ink">
        Hacer otra sesión
      </Link>
    </>
  );
}

function ActiveWorkout({ w }: { w: Workout }) {
  const { done, total } = workoutProgress(w);
  const stale = isStaleWorkout(w);
  return (
    <>
      <p className={clsx("text-sm font-semibold", stale ? "text-amber" : "text-primary")}>{stale ? `Quedó abierta el ${fmtShortDate(w.date)}` : "En curso"}</p>
      <h2 className="text-xl font-extrabold leading-tight">{w.sessionName}</h2>
      <div className="mt-3 flex items-center gap-3">
        <ProgressBar value={total ? done / total : 0} label="Series completadas" />
        <span className="num shrink-0 text-sm font-semibold">
          {done}/{total}
        </span>
      </div>
      {stale && <p className="mt-3 text-sm text-muted">Guárdala o descártala para poder empezar otra.</p>}
      <LinkButton href="/entrenar" size="lg" className="mt-4 w-full">
        {stale ? "Cerrar esa sesión" : "Continuar"} <ArrowRight className="size-5" />
      </LinkButton>
    </>
  );
}

/** One circle per day: done, still to do, missed or rest. */
function WeekDots({ days, today }: { days: DayActivity[]; today: string }) {
  return (
    <ul className="mt-3 grid grid-cols-7 gap-1" aria-label="Días de esta semana">
      {days.map((d, i) => {
        const done = d.sets > 0 || d.extrasDone > 0;
        const planned = d.planned || d.extrasPlanned > 0;
        const state = done ? "hecho" : !planned ? "descanso" : d.date < today ? "no hecho" : "pendiente";
        return (
          <li key={d.date} className="flex flex-col items-center gap-1.5" aria-label={`${fmtDate(d.date, { weekday: "long" })}: ${state}`}>
            <span aria-hidden className={clsx("text-xs font-semibold", d.date === today ? "text-primary" : "text-muted")}>
              {WEEKDAY_SHORT[i]}
            </span>
            <span
              aria-hidden
              className={clsx(
                "flex size-8 items-center justify-center rounded-full",
                state === "hecho" && "bg-primary text-on-primary",
                state === "pendiente" && "border-2 border-primary",
                state === "no hecho" && "border-2 border-dashed border-muted/50",
                state === "descanso" && "bg-sunken",
              )}
            >
              {done && <Check className="size-4" strokeWidth={3} />}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
