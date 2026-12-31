"use client";

import clsx from "clsx";
import { AlertTriangle, CalendarDays, Check, ChevronDown, ExternalLink, Info, Microscope } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useData } from "@/components/providers/DataProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Badge, Button, Card, Disclosure, EmptyState, Field, Input, PageHeader, Sheet } from "@/components/ui";
import { addDays, isoWeekday, todayISO } from "@/lib/analytics/dates";
import { ageFromBirthDate } from "@/lib/analytics/energy";
import { asPlanLike, validateTemplate } from "@/lib/analytics/validate";
import { TRACKED_MUSCLES, planVolume } from "@/lib/analytics/volume";
import { newId, patchProfile, putDoc } from "@/lib/db/write";
import { CATEGORY_LABEL, EMPHASIS_LABEL, GOAL_LABEL, MUSCLE_LABEL, PLACE_LABEL, VERIFICATION_LABEL, WEEKDAY_LONG, fmtNum } from "@/lib/format";
import { VARIANT_LABEL, bestVariant, planFromTemplate, recommendTemplates, templateVariants, type TemplateAdvice } from "@/lib/plans";
import type { Emphasis, Goal, Place, ProgramTemplate } from "@/lib/types";

type GoalFilter = "all" | Goal;
type PlaceFilter = "all" | Place;
/** "mujeres" = the women's category; otherwise a body-area emphasis. */
type FocusFilter = "all" | "mujeres" | Exclude<Emphasis, "equilibrado">;
const FOCUS_OPTIONS: { value: FocusFilter; label: string }[] = [
  { value: "all", label: "Cualquier enfoque" },
  { value: "mujeres", label: "Para mujeres" },
  ...(["gluteo_pierna", "pierna", "torso"] as const).map((e) => ({ value: e, label: EMPHASIS_LABEL[e] })),
];

function Chips<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx("min-h-10 rounded-full px-3.5 text-sm font-semibold transition", value === o.value ? "bg-primary text-on-primary" : "bg-sunken text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function RoutinesPage() {
  const data = useData();
  const p = data.profile;
  const [goal, setGoal] = useState<GoalFilter>("all");
  const [days, setDays] = useState<string>("all");
  const [place, setPlace] = useState<PlaceFilter>("all");
  const [focus, setFocus] = useState<FocusFilter>("all");
  const [shown, setShown] = useState(8);
  const [using, setUsing] = useState<ProgramTemplate | null>(null);

  const rec = useMemo(
    () =>
      recommendTemplates(data.templates, data.catalog.rules, {
        goal: p?.goal ?? null,
        level: p?.level ?? null,
        trainingDays: p?.trainingDays ?? [],
        place: p?.trainingPlace ?? "gym",
        ageYears: ageFromBirthDate(p?.birthDate ?? null, todayISO()),
        sex: p?.sex ?? null,
        emphasis: p?.emphasis ?? null,
      }),
    [data.templates, data.catalog.rules, p],
  );
  const list = data.templates.filter(
    (t) => (goal === "all" || t.goal === goal) && (days === "all" || t.daysPerWeek === Number(days) || (days === "6" && t.daysPerWeek >= 6)) && (place === "all" || t.place === place) &&
      (focus === "all" || (focus === "mujeres" ? t.category === "mujeres" : t.emphasis === focus)),
  );
  const recommended = rec.ids.map((id) => data.templates.find((t) => t.id === id)).filter((t): t is ProgramTemplate => !!t);

  if (!data.catalog.ready) return <PageHeader title="Rutinas" subtitle="Cargando biblioteca…" back={{ href: "/semana", label: "Plan" }} />;
  if (data.templates.length === 0)
    return (
      <Card>
        <EmptyState title="La biblioteca de rutinas no está cargada">El administrador debe ejecutar el seed del catálogo (npm run seed).</EmptyState>
      </Card>
    );

  return (
    <div className="animate-rise space-y-4">
      <PageHeader title="Rutinas" back={{ href: "/semana", label: "Plan" }} />

      {recommended.length > 0 && (
        <section>
          <h2 className="mb-2 px-1 font-bold">
            Recomendadas para ti
          </h2>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {recommended.map((t) => (
              <TemplateCard key={t.id} t={t} advice={rec.advice.get(t.id)!} onUse={() => setUsing(t)} activeTemplateId={data.activePlan?.sourceTemplateId ?? null} />
            ))}
          </div>
        </section>
      )}

      <div>
        <h2 className="mb-2 px-1 font-bold">Todas las rutinas</h2>
        <Disclosure title="Filtrar" hint={`${list.length} rutinas`}>
          <div className="space-y-3">
        <Chips label="Objetivo" value={goal} onChange={setGoal} options={[{ value: "all", label: "Todos" }, ...(Object.keys(GOAL_LABEL) as Goal[]).map((g) => ({ value: g, label: GOAL_LABEL[g] }))]} />
        <Chips label="Días por semana" value={days} onChange={setDays} options={[{ value: "all", label: "Cualquier día" }, ...["2", "3", "4", "5", "6"].map((d) => ({ value: d, label: d === "6" ? "6 o más días" : `${d} días` }))]} />
          <Chips label="Lugar" value={place} onChange={setPlace} options={[{ value: "all", label: "Cualquier lugar" }, ...(Object.keys(PLACE_LABEL) as Place[]).map((x) => ({ value: x, label: PLACE_LABEL[x].split(" (")[0] }))]} />
        <Chips label="Enfoque" value={focus} onChange={setFocus} options={FOCUS_OPTIONS} />
          </div>
        </Disclosure>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {list.slice(0, shown).map((t) => (
          <TemplateCard key={t.id} t={t} advice={rec.advice.get(t.id)!} onUse={() => setUsing(t)} activeTemplateId={data.activePlan?.sourceTemplateId ?? null} />
        ))}
        {list.length === 0 && (
          <Card className="lg:col-span-2">
            <EmptyState title="Ninguna rutina con esos filtros">Prueba con otro número de días o lugar.</EmptyState>
          </Card>
        )}
      </div>

      {list.length > shown && (
        <Button variant="outline" className="w-full" onClick={() => setShown(list.length)}>
          Ver las {list.length} rutinas
        </Button>
      )}

      {using && <UseTemplateSheet t={using} advice={rec.advice.get(using.id)!} onClose={() => setUsing(null)} />}
    </div>
  );
}

function TemplateCard({ t, advice, onUse, activeTemplateId }: { t: ProgramTemplate; advice: TemplateAdvice; onUse: () => void; activeTemplateId: string | null }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const active = activeTemplateId === t.id;
  const verification = VERIFICATION_LABEL[t.source?.verification ?? "adaptacion"];
  // Weekly fractional sets computed by the app (same counting the validator uses).
  const volume = useMemo(() => (open ? planVolume(asPlanLike(t), data.exerciseMap) : {}), [open, t, data.exerciseMap]);
  const review = useMemo(() => (open ? validateTemplate(t, data.exerciseMap, MUSCLE_LABEL) : []), [open, t, data.exerciseMap]);
  const warnings = advice ? [...(advice.avoidReason ? [advice.avoidReason] : []), ...advice.warnings] : [];
  const facts = [
    `${t.daysPerWeek} días`,
    `${t.sessionMinutesRange[0]}-${t.sessionMinutesRange[1]} min`,
    t.level,
    GOAL_LABEL[t.goal].toLowerCase(),
    ...(t.place !== "gym" ? [PLACE_LABEL[t.place].split(" (")[0].toLowerCase()] : []),
    ...(t.requiresWeekend ? ["incluye sábado"] : []),
  ];

  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-extrabold leading-tight">{t.name}</h3>
        {active && <Badge tone="primary">Tu plan</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted first-letter:uppercase">{facts.join(" · ")}</p>
      <p className="mt-2 text-sm">{t.bestFor}</p>
      {advice?.note && <p className="mt-2 text-sm text-primary">{advice.note}</p>}
      {warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {(open ? warnings : warnings.slice(0, 1)).map((w) => (
            <li key={w} className="flex items-start gap-1.5 text-sm text-amber">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {w}
            </li>
          ))}
        </ul>
      )}

      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-2 flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-primary">
        {open ? "Ocultar detalle" : "Ver detalle"} <ChevronDown className={clsx("size-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-2 space-y-3 text-sm">
          {t.source && (
            <p className="text-xs text-muted">
              {t.id} · {t.knownAs}. {t.category && `${CATEGORY_LABEL[t.category]}. `}
              {t.cardioMinutesPerWeek ? `${t.cardioMinutesPerWeek} min de cardio por semana. ` : ""}
              {t.durationWeeks ? `Dura ${t.durationWeeks} semanas. ` : ""}
              {verification && `${verification.text}. `}Fuente: {t.source.name}
              {t.source.url && (
                <a href={t.source.url} target="_blank" rel="noreferrer noopener" className="ml-1 inline-flex items-center gap-0.5 font-semibold text-primary">
                  ver <ExternalLink className="size-3" />
                </a>
              )}
            </p>
          )}
          {Object.keys(volume).length > 0 && (
            <div>
              <p className="text-xs font-semibold text-muted">Series por semana (calculadas; secundarios cuentan ½)</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {TRACKED_MUSCLES.filter((m) => (volume[m] ?? 0) > 0).map((m) => (
                  <span key={m} className="rounded-full bg-sunken px-2.5 py-1 text-xs">
                    {MUSCLE_LABEL[m]} <b className="num">{fmtNum(volume[m], 1)}</b>
                  </span>
                ))}
              </div>
            </div>
          )}
          {review.length > 0 && (
            <div className="rounded-2xl bg-sunken p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold">
                <Microscope className="size-4 text-primary" /> Revisión según la evidencia
              </p>
              <ul className="mt-1.5 space-y-1">
                {review.map((n) => (
                  <li key={n.code} className={clsx("flex items-start gap-1.5 text-xs", n.level === "warn" ? "text-amber" : "text-muted")}>
                    {n.level === "warn" ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />} {n.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p>
            <b>Por qué:</b> {t.rationale}
          </p>
          <p className="text-muted">
            <b className="text-ink">Comunidad:</b> {t.communityNote}
          </p>
          <p className="text-muted">
            <b className="text-ink">Ojo:</b> {t.caveats}
          </p>
          {t.progressionRules && (
            <div>
              <p className="font-semibold">Progresión</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
                {t.progressionRules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          {t.deloadRules && (
            <div>
              <p className="font-semibold">Descarga</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
                {t.deloadRules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          {t.sessions.map((s) => (
            <div key={s.key} className="rounded-2xl bg-sunken p-3">
              <p className="font-semibold">
                {s.name}
                {s.optional && <span className="text-muted"> (opcional)</span>} <span className="text-xs text-muted">~{s.estimatedMinutes} min</span>
              </p>
              <ol className="mt-1 space-y-0.5 text-xs text-muted">
                {s.items.map((i, k) => (
                  <li key={k}>
                    {data.exerciseMap.get(i.exerciseId)?.name ?? i.exerciseId} · {i.sets}×{i.repMin === i.repMax ? i.repMin : `${i.repMin}-${i.repMax}`}
                    {i.repUnit === "seconds" ? " s" : i.repUnit === "minutes" ? " min" : ""}
                    {i.amrap ? " (AMRAP)" : ""}
                    {i.supersetGroup ? ` · superserie ${i.supersetGroup}` : ""}
                    {i.intensity ? <span className="block pl-3 text-[0.7rem]">{i.intensity}</span> : null}
                    {i.notes ? <span className="block pl-3 text-[0.7rem]">{i.notes}</span> : null}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
      <Button className="mt-auto w-full" variant={active ? "outline" : "soft"} onClick={onUse}>
        <Check className="size-4" /> {active ? "Volver a copiar esta rutina" : "Usar esta rutina"}
      </Button>
    </Card>
  );
}

function nextMonday(today: string): string {
  const wd = isoWeekday(today);
  return wd === 1 ? today : addDays(today, 8 - wd);
}

function UseTemplateSheet({ t, advice, onClose }: { t: ProgramTemplate; advice: TemplateAdvice; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const router = useRouter();
  const variants = templateVariants(t);
  const [variant, setVariant] = useState<string | null>(() => bestVariant(t, data.profile?.trainingDays ?? []));
  const [startDate, setStartDate] = useState(() => (t.rotation ? nextMonday(todayISO()) : todayISO()));
  const [weekendOk, setWeekendOk] = useState(!t.requiresWeekend);
  const warnings = advice ? [...(advice.avoidReason ? [advice.avoidReason] : []), ...advice.warnings] : [];

  function use() {
    const id = newId();
    const plan = planFromTemplate(t, { id, variant, startDate, now: Date.now() });
    putDoc(data.uid, "plans", id, plan);
    patchProfile(data.uid, { activePlanId: id });
    toast(`Plan «${t.name}» activado. Ajústalo día por día en Plan.`, "success");
    router.push("/");
  }

  const map = variant ? t.weekdayMap[variant] : null;
  return (
    <Sheet
      open
      onClose={onClose}
      title={t.name}
      footer={
        <Button className="w-full" size="lg" onClick={use} disabled={!weekendOk}>
          Crear mi plan
        </Button>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-muted">Se crea una copia editable en tus planes: puedes cambiar ejercicios, series, orden y alternativas sin afectar la plantilla.</p>
        {data.activePlan && <p className="rounded-2xl bg-sunken px-3 py-2">Tu plan actual («{data.activePlan.name}») queda guardado.</p>}
        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-2xl bg-amber-soft p-3 text-amber">
            {warnings.map((w) => (
              <li key={w} className="flex gap-1.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {w}
              </li>
            ))}
          </ul>
        )}
        {t.requiresWeekend && (
          <label className="flex min-h-12 items-start gap-3">
            <input type="checkbox" className="mt-1 size-5 accent-[var(--primary)]" checked={weekendOk} onChange={(e) => setWeekendOk(e.target.checked)} />
            <span>Entiendo que esta rutina incluye entrenar el sábado.</span>
          </label>
        )}
        {variants.length > 1 && (
          <fieldset>
            <legend className="font-semibold">Calendario</legend>
            <div className="mt-2 space-y-2">
              {variants.map((v) => (
                <label key={v} className={clsx("flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border p-3", variant === v ? "border-primary bg-primary-soft/50" : "border-line")}>
                  <input type="radio" name="variant" className="size-5 accent-[var(--primary)]" checked={variant === v} onChange={() => setVariant(v)} />
                  <span>{VARIANT_LABEL[v] ?? Object.entries(t.weekdayMap[v]).map(([, d]) => WEEKDAY_LONG[d - 1].slice(0, 3)).join(" · ")}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {map && (
          <ul className="space-y-1">
            {t.sessions.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <CalendarDays className="size-4 text-primary" />
                <span className="w-24 capitalize text-muted">{map[s.key] ? WEEKDAY_LONG[map[s.key] - 1] : s.floating || s.optional ? "opcional" : "—"}</span>
                <span>{s.name}</span>
              </li>
            ))}
          </ul>
        )}
        {t.rotation && (
          <>
            <p>
              Sesiones en rotación los días {t.schedule?.days.map((d) => WEEKDAY_LONG[d - 1]).join(", ")} ({t.schedule?.pattern}).
            </p>
            <Field label="Empieza el">{(id) => <Input id={id} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />}</Field>
          </>
        )}
      </div>
    </Sheet>
  );
}
