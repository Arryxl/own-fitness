"use client";

import clsx from "clsx";
import { ChevronRight, Dumbbell, Footprints, House, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Proposals } from "@/components/coach/Proposals";
import { SessionEditor } from "@/components/plan/SessionEditor";
import { useData } from "@/components/providers/DataProvider";
import { Button, Card, EmptyState, LinkButton, LinkList, PageHeader, Sheet } from "@/components/ui";
import { weekStart } from "@/lib/analytics/dates";
import { newId, patchProfile, savePlan } from "@/lib/db/write";
import { WEEKDAY_LONG, fmtDate } from "@/lib/format";
import { useToday } from "@/lib/hooks/useToday";
import type { Plan, PlanSession } from "@/lib/types";
import { BLOCK_PRESETS, PLACE_LABEL, newBlock, placeOf, unscheduledSessions, weekSchedule } from "@/lib/week";

const LINKS = [
  { href: "/planes", label: "Detalle del plan", hint: "Todos los ejercicios, series y volumen" },
  { href: "/rutinas", label: "Cambiar de rutina", hint: "Biblioteca de programas" },
  { href: "/ejercicios", label: "Ejercicios", hint: "Cómo se hacen y qué equipo tienes" },
];

export default function WeekPage() {
  const data = useData();
  const { today } = useToday();
  const plan = data.activePlan;
  const [editing, setEditing] = useState<{ session: PlanSession; isNew: boolean } | null>(null);
  const [adding, setAdding] = useState<number | null>(null);

  const days = weekSchedule(plan, weekStart(today));
  const loose = unscheduledSessions(plan);

  function createBlankPlan() {
    const id = newId();
    const now = Date.now();
    const p = data.profile;
    const blank: Plan = {
      id,
      name: "Mi plan",
      sourceTemplateId: null,
      goal: p?.goal ?? "salud",
      daysPerWeek: 0,
      level: p?.level ?? "principiante",
      weekdayVariant: null,
      rotation: null,
      scheduleDays: [],
      startDate: today,
      sessions: [],
      enabledAddOns: [],
      recommendedAddOns: [],
      progressionRules: [],
      dailyStepsTarget: null,
      createdAt: now,
      updatedAt: now,
    };
    savePlan(data.uid, blank);
    patchProfile(data.uid, { activePlanId: id });
  }

  if (!plan)
    return (
      <div className="animate-rise">
        <PageHeader title="Tu plan" />
        <Card>
          <EmptyState
            title="Aún no tienes un plan"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <LinkButton href="/rutinas">Ver rutinas recomendadas</LinkButton>
                <Button variant="outline" onClick={createBlankPlan}>
                  Empezar desde cero
                </Button>
              </div>
            }
          >
            Elige una rutina y ajústala aquí día por día.
          </EmptyState>
        </Card>
      </div>
    );

  return (
    <div className="animate-rise mx-auto max-w-2xl space-y-3">
      <PageHeader title="Tu plan" subtitle={plan.name} />
      <Proposals id="propuestas-semana" />

      <ul className="glass divide-y divide-line overflow-hidden rounded-[var(--radius-card)]">
        {days.map((d) => {
          const name = WEEKDAY_LONG[d.weekday - 1];
          const all = [...d.sessions, ...d.extras];
          return (
            <li key={d.weekday} aria-label={name} className="flex items-start gap-1 py-1.5 pl-4 pr-1.5 sm:pl-5">
              <span className={clsx("w-13 shrink-0 whitespace-nowrap pt-3 text-sm font-semibold capitalize", d.date === today ? "text-primary" : "text-muted")}>
                {name.slice(0, 3)} <span className="num">{Number(d.date.slice(8))}</span>
                <span className="sr-only">{fmtDate(d.date)}</span>
              </span>
              <div className="flex-1">
                {all.length === 0 && <p className="flex min-h-11 items-center px-2 text-muted">Descanso</p>}
                {all.map((s) => (
                  <SessionRow key={s.key} s={s} onOpen={() => setEditing({ session: s, isNew: false })} />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setAdding(d.weekday)}
                aria-label={`Añadir bloque el ${name}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-sunken hover:text-ink"
              >
                <Plus className="size-5" />
              </button>
            </li>
          );
        })}
      </ul>

      {loose.length > 0 && (
        <Card>
          <h2 className="font-bold">Sin día fijo</h2>
          <div className="-mx-2 mt-1">
            {loose.map((s) => (
              <SessionRow key={s.key} s={s} onOpen={() => setEditing({ session: s, isNew: false })} />
            ))}
          </div>
        </Card>
      )}

      <LinkButton href="/coach" variant="soft" className="w-full">
        <Sparkles className="size-4" /> Pedirle un cambio al coach
      </LinkButton>
      <LinkList items={LINKS} />

      <AddBlockSheet
        weekday={adding}
        onClose={() => setAdding(null)}
        onPick={(draftBlock) => {
          setAdding(null);
          setEditing({ session: newBlock(plan, draftBlock), isNew: true });
        }}
      />
      {editing && <SessionEditor key={editing.session.key} plan={plan} session={editing.session} isNew={editing.isNew} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SessionRow({ s, onOpen }: { s: PlanSession; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition hover:bg-sunken">
      <span className="flex-1">
        <span className="block font-semibold leading-tight">{s.name}</span>
        <span className="block text-sm text-muted">
          {s.extra && `Extra · ${PLACE_LABEL[placeOf(s)]} · `}~{s.estimatedMinutes} min
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" />
    </button>
  );
}

function AddBlockSheet({ weekday, onClose, onPick }: { weekday: number | null; onClose: () => void; onPick: (d: Parameters<typeof newBlock>[1]) => void }) {
  return (
    <Sheet open={weekday !== null} onClose={onClose} title={weekday ? `Añadir al ${WEEKDAY_LONG[weekday - 1]}` : "Añadir"}>
      <p className="mb-3 text-sm text-muted">Elige una base y ajústala. Lo extra no cuenta para tu asistencia al gym.</p>
      <ul className="space-y-2">
        {BLOCK_PRESETS.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onPick({ ...p.draft, items: p.draft.items.map((i) => ({ ...i })), weekday })}
              className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-surface-strong px-4 py-3 text-left transition hover:bg-sunken"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-soft text-violet">
                {p.draft.kind === "cardio" ? (
                  <Footprints className="size-5" />
                ) : p.draft.place === "home" ? (
                  <House className="size-5" />
                ) : (
                  <Dumbbell className="size-5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.label}</span>
                <span className="block text-sm text-muted">{p.description}</span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <Link href={`/coach?dia=${weekday}`} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line px-4 py-3 font-semibold transition hover:bg-sunken">
            <Sparkles className="size-5 shrink-0 text-primary" /> Preguntarle al coach qué me conviene
          </Link>
        </li>
        <li>
          <button
            type="button"
            onClick={() => onPick({ name: "", place: "home", kind: "lifting", weekday, estimatedMinutes: 15, items: [] })}
            className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-dashed border-line px-4 py-3 text-left font-semibold transition hover:bg-sunken"
          >
            <Plus className="size-5 text-muted" /> En blanco (eliges tú los ejercicios)
          </button>
        </li>
      </ul>
    </Sheet>
  );
}
