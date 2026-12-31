"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { AddMealSheet } from "@/components/nutrition/AddMealSheet";
import { useData } from "@/components/providers/DataProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Button, Card, Field, Input, Sheet, parseNum } from "@/components/ui";
import { dailyMeans, movingAverage7d } from "@/lib/analytics/bodyweight";
import { proteinByDay, proteinTarget } from "@/lib/analytics/nutrition";
import { newId, putDoc } from "@/lib/db/write";
import { fmtNum, fmtShortDate } from "@/lib/format";
import { useToday } from "@/lib/hooks/useToday";

type Log = "weight" | "meal" | "steps";

/** Weight, protein and steps: today's value and one tap to add it. */
export function QuickLog() {
  const data = useData();
  const { today } = useToday();
  const [open, setOpen] = useState<Log | null>(null);
  const weights = dailyMeans(data.bodyMetrics, "weightKg");
  const last = weights.at(-1);
  const target = proteinTarget(data.profile?.proteinTargetG, movingAverage7d(weights).at(-1)?.value ?? data.profile?.startWeightKg);
  const protein = proteinByDay(data.meals.filter((m) => m.date === today)).get(today) ?? 0;
  const steps = data.activity.find((a) => a.date === today)?.steps ?? 0;

  const rows: { id: Log; label: string; value: string; hint: string; add: string }[] = [
    { id: "weight", label: "Peso", value: last ? `${fmtNum(last.value, 1)} kg` : "—", hint: !last ? "Sin registros" : last.date === today ? "hoy" : fmtShortDate(last.date), add: "Registrar peso" },
    { id: "meal", label: "Proteína", value: `${fmtNum(protein, 0)} g`, hint: target ? `de ${target} g hoy` : "hoy", add: "Registrar comida" },
    { id: "steps", label: "Pasos", value: fmtNum(steps, 0), hint: `de ${fmtNum(data.profile?.stepsTarget ?? 8000, 0)} hoy`, add: "Registrar pasos" },
  ];

  return (
    <Card className="!p-0">
      <ul className="divide-y divide-line" aria-label="Registro rápido">
        {rows.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => setOpen(r.id)} aria-label={r.add} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-sunken sm:px-5">
              <span className="flex-1 font-semibold">{r.label}</span>
              <span className="text-right">
                <span className="num font-bold">{r.value}</span> <span className="text-sm text-muted">{r.hint}</span>
              </span>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
                <Plus className="size-4" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <WeightSheet open={open === "weight"} onClose={() => setOpen(null)} />
      <StepsSheet open={open === "steps"} onClose={() => setOpen(null)} />
      <AddMealSheet open={open === "meal"} onClose={() => setOpen(null)} />
    </Card>
  );
}

const FIELDS = [
  { key: "weightKg", label: "Peso (kg)", min: 30, max: 250 },
  { key: "waistCm", label: "Cintura (cm)", min: 40, max: 200 },
  { key: "chestCm", label: "Pecho (cm)", min: 40, max: 200 },
  { key: "armCm", label: "Brazo (cm)", min: 15, max: 80 },
] as const;
type FieldKey = (typeof FIELDS)[number]["key"];

/** Noon of a past day, or this very moment for today. */
function timestampFor(date: string, today: string): number {
  return date && date !== today ? new Date(`${date}T12:00:00`).getTime() : Date.now();
}

/** `full` also asks for the date and the other measurements. */
export function WeightSheet({ open, onClose, full = false }: { open: boolean; onClose: () => void; full?: boolean }) {
  const data = useData();
  const toast = useToast();
  const { today } = useToday();
  const [values, setValues] = useState<Partial<Record<FieldKey, string>>>({});
  // Empty = now. A date fixed when the screen opened would file later entries on an old day.
  const [date, setDate] = useState("");
  const fields = full ? FIELDS : FIELDS.slice(0, 2);
  const parsed = fields.map((f) => ({ ...f, n: parseNum(values[f.key] ?? ""), typed: !!values[f.key]?.trim() }));
  const bad = parsed.find((f) => f.typed && (f.n == null || f.n < f.min || f.n > f.max));

  function close() {
    setValues({});
    setDate("");
    onClose();
  }
  function save() {
    const v = Object.fromEntries(FIELDS.map((f) => [f.key, parsed.find((p) => p.key === f.key)?.n ?? null]));
    const ts = timestampFor(date, today);
    putDoc(data.uid, "bodyMetrics", newId(), { ts, ...v, notes: "" });
    toast("Medida guardada", "success");
    close();
  }
  return (
    <Sheet
      open={open}
      onClose={close}
      title={full ? "Nueva medida" : "Registrar peso"}
      footer={
        <Button className="w-full" onClick={save} disabled={!!bad || !parsed.some((f) => f.typed)}>
          Guardar
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        {fields.map((f) => (
          <Field key={f.key} label={f.label} hint={f.key === "waistCm" ? "Opcional, a la altura del ombligo" : undefined}>
            {(id) => <Input id={id} inputMode="decimal" value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="num text-lg font-bold" />}
          </Field>
        ))}
        {full && (
          <Field label="Día" className="col-span-2">
            {(id) => <Input id={id} type="date" max={today} value={date || today} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        )}
      </div>
      {bad && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {bad.label}: escribe un valor entre {bad.min} y {bad.max}.
        </p>
      )}
    </Sheet>
  );
}

function StepsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const { today } = useToday();
  const [steps, setSteps] = useState("");
  const n = parseNum(steps);
  const existing = data.activity.find((a) => a.date === today);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Pasos de hoy"
      footer={
        <Button
          className="w-full"
          disabled={n == null || n < 0 || n > 200_000}
          onClick={() => {
            // One document per day: saving again replaces the count.
            putDoc(data.uid, "activity", today, { date: today, steps: Math.round(n!), walkMinutes: existing?.walkMinutes ?? null, notes: existing?.notes ?? "" });
            toast("Pasos guardados", "success");
            setSteps("");
            onClose();
          }}
        >
          Guardar
        </Button>
      }
    >
      <Field label="Total de pasos del día" hint="Cópialo de tu celular o reloj. Si ya habías registrado hoy, se reemplaza.">
        {(id) => <Input id={id} inputMode="numeric" value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={existing?.steps ? String(existing.steps) : "8000"} className="num text-lg font-bold" />}
      </Field>
    </Sheet>
  );
}
