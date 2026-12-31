"use client";

import { Dumbbell, Plus, Scale, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { AttendanceHeatmap } from "@/components/charts/AttendanceHeatmap";
import { LinesChart, TrendChart } from "@/components/charts/Charts";
import { VolumeBars } from "@/components/charts/VolumeBars";
import { HistoryView } from "@/components/progress/HistoryView";
import { useData } from "@/components/providers/DataProvider";
import { WeightSheet } from "@/components/today/QuickLog";
import { Button, Card, CardHeader, Disclosure, EmptyState, IconButton, LinkList, PageHeader, Segmented, Select, Stat } from "@/components/ui";
import { summarizeAttendance, weeklyAttendance } from "@/lib/analytics/attendance";
import { dailyMeans, measurementChange, movingAverage7d, weightTrend } from "@/lib/analytics/bodyweight";
import { addDays, daysBetween, lastWeekStarts, tsToISODate, weekStart } from "@/lib/analytics/dates";
import { nutritionSummary, proteinTarget } from "@/lib/analytics/nutrition";
import { spanText } from "@/lib/analytics/status";
import { exerciseHistory, exerciseTrend } from "@/lib/analytics/strength";
import { fromKg, round } from "@/lib/analytics/units";
import { setsByMuscle } from "@/lib/analytics/volume";
import { removeDoc } from "@/lib/db/write";
import { fmtNum, fmtShortDate } from "@/lib/format";
import { useToday } from "@/lib/hooks/useToday";

const TABS = [
  { value: "resumen", label: "Resumen" },
  { value: "fuerza", label: "Fuerza" },
  { value: "cuerpo", label: "Cuerpo" },
  { value: "historial", label: "Historial" },
] as const;
type Tab = (typeof TABS)[number]["value"];

const signed = (n: number, digits = 1) => `${n > 0 ? "+" : ""}${fmtNum(n, digits)}`;

export default function ProgressPage() {
  return (
    <Suspense>
      <Progress />
    </Suspense>
  );
}

function Progress() {
  // The tab lives in the address, so other screens can link to it and "back" works.
  const v = useSearchParams().get("v");
  const tab: Tab = TABS.find((t) => t.value === v)?.value ?? "resumen";
  return (
    <div className="animate-rise mx-auto max-w-3xl space-y-3">
      <PageHeader title="Progreso" />
      <Segmented label="Sección" value={tab} onChange={(t: Tab) => window.history.replaceState(null, "", t === "resumen" ? "/progreso" : `/progreso?v=${t}`)} options={[...TABS]} />
      {tab === "resumen" && <Summary />}
      {tab === "fuerza" && <Strength />}
      {tab === "cuerpo" && <Body />}
      {tab === "historial" && <HistoryView />}
    </div>
  );
}

/** "hace 2 meses" next to a value that is no longer recent. */
function age(date: string | undefined, today: string): string | null {
  const days = date ? daysBetween(date, today) : 0;
  return days > 10 ? `hace ${spanText(days)}` : null;
}

function Summary() {
  const data = useData();
  const { today } = useToday();
  const weeks = useMemo(
    () => weeklyAttendance({ plan: data.activePlan, workouts: data.workouts, weekStarts: lastWeekStarts(today, 8), today, startDate: data.profile?.startDate }),
    [data.activePlan, data.workouts, today, data.profile?.startDate],
  );
  const att = summarizeAttendance(weeks);
  const current = weeks.at(-1)!;
  const weights = useMemo(() => dailyMeans(data.bodyMetrics, "weightKg"), [data.bodyMetrics]);
  const trend = weightTrend(weights, 21, today);
  const waists = dailyMeans(data.bodyMetrics, "waistCm");
  const waist = measurementChange(waists.filter((w) => w.date >= addDays(today, -56)));
  const target = proteinTarget(data.profile?.proteinTargetG, trend.avg7d ?? data.profile?.startWeightKg);
  const nutrition = nutritionSummary(
    data.meals.filter((m) => m.date >= addDays(today, -6)),
    target,
  );

  return (
    <>
      <Card>
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          <Stat label="Sesiones esta semana" value={`${current.attended}/${current.planned}`} hint={`Racha: ${att.streakWeeks} sem`} />
          <Stat label="Peso" value={fmtNum(trend.avg7d, 1)} unit="kg" hint={age(weights.at(-1)?.date, today) ?? (trend.ratePerWeek == null ? "promedio 7 días" : `${signed(trend.ratePerWeek, 2)} kg/sem`)} />
          <Stat label="Cintura" value={fmtNum(waists.at(-1)?.value, 1)} unit="cm" hint={age(waists.at(-1)?.date, today) ?? (waist.change == null ? "mídela cada semana" : `${signed(waist.change)} cm en 8 sem`)} />
          <Stat label="Proteína (7 días)" value={fmtNum(nutrition.avgProteinG, 0)} unit="g/día" hint={target ? `meta ${target} g` : undefined} />
        </div>
      </Card>
      <Card>
        <CardHeader title="Asistencia" subtitle={att.compliancePct == null ? undefined : `${att.compliancePct} % de lo planeado en 8 semanas`} />
        <AttendanceHeatmap weeks={weeks} today={today} />
      </Card>
    </>
  );
}

function Strength() {
  const data = useData();
  const { today } = useToday();
  const done = useMemo(() => {
    const last = new Map<string, string>();
    for (const w of data.workouts) if (w.status === "completed") for (const e of w.entries) last.set(e.exerciseId, w.date);
    // Most recent first: the exercise someone looks for is usually the one just done.
    return [...last].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).flatMap(([id]) => data.exerciseMap.get(id) ?? []);
  }, [data.workouts, data.exerciseMap]);
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked ?? done[0]?.id ?? "";
  const ex = data.exerciseMap.get(id);
  const history = useMemo(() => (id ? exerciseHistory(data.workouts, id) : []), [data.workouts, id]);
  const t = exerciseTrend(history);
  const unit = ex?.displayUnit ?? "kg";
  const shown = (kg: number | null) => (kg ? round(fromKg(kg, unit), 1) : null);
  const loaded = history.some((h) => h.e1rmKg);
  const weekSets = (monday: string) =>
    setsByMuscle(
      data.workouts.filter((w) => w.date >= monday && w.date <= addDays(monday, 6)),
      data.exerciseMap,
    );

  return (
    <>
      <Card>
        {done.length === 0 ? (
          <EmptyState icon={<Dumbbell className="size-6" />} title="Registra tu primera sesión para ver tu fuerza" />
        ) : (
          <>
            <Select aria-label="Ejercicio" value={id} onChange={(e) => setPicked(e.target.value)}>
              {done.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
            <div className="my-4 grid grid-cols-3 gap-3">
              {loaded ? <Stat label="Máximo estimado" value={fmtNum(shown(t.bestE1rmKg))} unit={unit} /> : <Stat label="Reps última vez" value={t.lastTotalReps ?? "—"} />}
              <Stat label="Cambio" value={t.e1rmChangePct == null ? "—" : signed(t.e1rmChangePct)} unit="%" />
              <Stat label="Sesiones" value={t.sessions} />
            </div>
            <LinesChart
              unit={loaded ? unit : "reps"}
              data={history.map((h) => ({ date: h.date, e1rm: shown(h.e1rmKg), reps: h.totalReps }))}
              lines={[loaded ? { key: "e1rm", label: "Máximo estimado", color: "var(--primary)" } : { key: "reps", label: "Reps totales", color: "var(--primary)" }]}
            />
            <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
              {history.slice(-5).reverse().map((h) => (
                <li key={h.workoutId} className="flex items-start gap-3 py-2.5">
                  <span className="w-20 shrink-0 text-muted">{fmtShortDate(h.date)}</span>
                  <span className="num flex-1">{h.sets.map((s) => `${s.reps}${s.weightKg ? `×${fmtNum(shown(s.weightKg))}` : ""}`).join(" · ")}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">El máximo de 1 repetición es una estimación (fórmula de Epley).</p>
          </>
        )}
      </Card>
      <Disclosure title="Series por músculo" hint="Esta semana">
        <VolumeBars sets={weekSets(weekStart(today))} />
      </Disclosure>
      <Disclosure title="Series por músculo" hint="Semana pasada">
        <VolumeBars sets={weekSets(addDays(weekStart(today), -7))} />
      </Disclosure>
      <LinkList items={[{ href: "/marcas", label: "Mis marcas", hint: "Cargas iniciales y mejores registros" }]} />
    </>
  );
}

const MEASURES = [
  { key: "waistCm", label: "Cintura" },
  { key: "chestCm", label: "Pecho" },
  { key: "armCm", label: "Brazo" },
] as const;

function Body() {
  const data = useData();
  const { today } = useToday();
  const [adding, setAdding] = useState(false);
  const [range, setRange] = useState<"30" | "90" | "365">("90");
  const weights = useMemo(() => dailyMeans(data.bodyMetrics, "weightKg"), [data.bodyMetrics]);
  const trend = weightTrend(weights, 21, today);
  const chart = useMemo(() => {
    const avg = new Map(movingAverage7d(weights).map((d) => [d.date, d.value]));
    return weights.filter((d) => d.date >= addDays(today, -Number(range))).map((d) => ({ date: d.date, value: round(d.value, 1), avg: avg.get(d.date) ?? null }));
  }, [weights, range, today]);
  const recent = [...data.bodyMetrics].reverse().slice(0, 15);

  return (
    <>
      <Button className="w-full" onClick={() => setAdding(true)}>
        <Plus className="size-5" /> Nueva medida
      </Button>
      <Card>
        <div className="mb-4 grid grid-cols-2 gap-3">
          <Stat label="Peso (promedio 7 días)" value={fmtNum(trend.avg7d, 1)} unit="kg" hint={age(weights.at(-1)?.date, today)} />
          <Stat label="Ritmo" value={trend.ratePerWeek == null ? "—" : signed(trend.ratePerWeek, 2)} unit={trend.ratePerWeek == null ? undefined : "kg/sem"} hint={trend.ratePerWeek == null ? "Pésate varias veces en 1-2 semanas" : undefined} />
        </div>
        {chart.length ? (
          <TrendChart data={chart} unit="kg" dotsLabel="Peso" />
        ) : (
          <EmptyState icon={<Scale className="size-6" />} title="Sin pesajes en este periodo">
            Pésate por la mañana, antes de comer.
          </EmptyState>
        )}
        <Segmented
          label="Periodo"
          className="mt-3"
          value={range}
          onChange={setRange}
          options={[
            { value: "30", label: "30 días" },
            { value: "90", label: "3 meses" },
            { value: "365", label: "1 año" },
          ]}
        />
      </Card>
      {MEASURES.map(({ key, label }) => {
        const s = dailyMeans(data.bodyMetrics, key);
        if (!s.length) return null;
        const change = measurementChange(s).change;
        return (
          <Disclosure key={key} title={`${label}: ${fmtNum(s.at(-1)!.value, 1)} cm`} hint={change == null ? "Primera medida" : `${signed(change)} cm desde el ${fmtShortDate(s[0].date)}`}>
            <TrendChart data={s.map((d) => ({ date: d.date, value: d.value, avg: d.value }))} unit="cm" dotsLabel={label} lineLabel={label} dotColor="var(--primary)" />
          </Disclosure>
        );
      })}
      {recent.length > 0 && (
        <Disclosure title="Registros" hint="Los últimos 15">
          <ul className="divide-y divide-line text-sm">
            {recent.map((m) => (
              <li key={m.id} className="flex min-h-12 items-center gap-3">
                <span className="w-16 shrink-0 text-muted">{fmtShortDate(tsToISODate(m.ts))}</span>
                <span className="num flex-1">
                  {[m.weightKg != null && `${fmtNum(m.weightKg)} kg`, ...MEASURES.map(({ key, label }) => m[key] != null && `${label.toLowerCase()} ${fmtNum(m[key]!)}`)].filter(Boolean).join(" · ")}
                </span>
                <IconButton label="Borrar registro" className="size-11 text-muted" onClick={() => removeDoc(data.uid, "bodyMetrics", m.id)}>
                  <Trash2 className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      <LinkList items={[{ href: "/actividad", label: "Pasos y caminata", hint: "Últimos 14 días y meta" }]} />
      <WeightSheet full open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
