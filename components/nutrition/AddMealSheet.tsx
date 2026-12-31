"use client";

import { Check, Loader2, Sparkles } from "lucide-react";
import { useState } from "react";
import { useData } from "@/components/providers/DataProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Badge, Button, Field, Input, Segmented, Select, Sheet, TextArea, parseNum } from "@/components/ui";
import { round } from "@/lib/analytics/units";
import { newId, putDoc } from "@/lib/db/write";
import { fmtNum } from "@/lib/format";
import { useAiEnabled, useAiPost } from "@/lib/hooks/useAi";
import { useToday } from "@/lib/hooks/useToday";
import type { MealItem } from "@/lib/types";

type MealEstimate = { items: MealItem[]; proteinG: number; kcal: number | null; confidence: "low" | "medium" | "high"; notes: string };

export function AddMealSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const data = useData();
  const post = useAiPost();
  const aiOn = useAiEnabled();
  const toast = useToast();
  const { today } = useToday();
  const [mode, setMode] = useState<"ai" | "catalog" | "manual">(aiOn.enabled ? "ai" : "catalog");
  const [text, setText] = useState("");
  const [protein, setProtein] = useState("");
  const [estimate, setEstimate] = useState<MealEstimate | null>(null);
  const [loading, setLoading] = useState(false);
  const [foodId, setFoodId] = useState("");
  const [portions, setPortions] = useState("1");
  const withProtein = data.foods.filter((f) => f.proteinG != null);

  function reset() {
    setText("");
    setProtein("");
    setEstimate(null);
    setPortions("1");
  }

  function save(meal: { text: string; items: MealItem[]; proteinG: number; kcal?: number | null; source: "manual" | "ai" }) {
    const id = newId();
    putDoc(data.uid, "meals", id, { ...meal, ts: Date.now(), date: today, estCost: null });
    toast("Comida guardada", "success");
    reset();
    onClose();
  }

  async function estimateAi() {
    setLoading(true);
    try {
      setEstimate(await post<MealEstimate>("/api/ai/meal-estimate", { text }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }

  const food = data.foods.find((f) => f.id === foodId);
  const portionsN = parseNum(portions) ?? 0;

  return (
    <Sheet open={open} onClose={onClose} title="Registrar comida">
      <Segmented
        label="Modo"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setEstimate(null);
        }}
        options={[
          { value: "ai", label: "Con IA" },
          { value: "catalog", label: "Catálogo" },
          { value: "manual", label: "Manual" },
        ]}
      />
      <div className="mt-4 space-y-3">
        {mode === "ai" && !estimate && (
          <>
            <TextArea aria-label="¿Qué comiste?" placeholder="Ej.: 2 huevos pericos, arepa y café con leche" value={text} onChange={(e) => setText(e.target.value)} maxLength={600} />
            <Button className="w-full" disabled={text.trim().length < 2 || loading} onClick={estimateAi}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Estimar proteína
            </Button>
            <p className="text-xs text-muted">Verás la estimación para revisarla antes de guardar.</p>
          </>
        )}
        {mode === "ai" && estimate && (
          <EstimateReview estimate={estimate} onChange={setEstimate} onSave={() => save({ text, items: estimate.items, proteinG: round(estimate.proteinG, 1), kcal: estimate.kcal, source: "ai" })} onBack={() => setEstimate(null)} />
        )}
        {mode === "catalog" && (
          <>
            <Select aria-label="Alimento" value={foodId} onChange={(e) => setFoodId(e.target.value)}>
              <option value="">Elige un alimento…</option>
              {withProtein.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.portionLabel}: {f.proteinG} g)
                </option>
              ))}
            </Select>
            <Field label="Porciones">{(id) => <Input id={id} inputMode="decimal" value={portions} onChange={(e) => setPortions(e.target.value)} className="num" />}</Field>
            {food && <p className="text-sm">≈ <b className="num">{fmtNum((food.proteinG ?? 0) * portionsN)} g</b> de proteína</p>}
            <Button
              className="w-full"
              disabled={!food || portionsN <= 0}
              onClick={() =>
                food &&
                save({
                  text: `${fmtNum(portionsN)} × ${food.name} (${food.portionLabel})`,
                  items: [{ name: food.name, grams: food.portionGrams ? food.portionGrams * portionsN : null, proteinG: round((food.proteinG ?? 0) * portionsN, 1) }],
                  proteinG: round((food.proteinG ?? 0) * portionsN, 1),
                  source: "manual",
                })
              }
            >
              Guardar
            </Button>
          </>
        )}
        {mode === "manual" && (
          <>
            <Input aria-label="Descripción" placeholder="Almuerzo: arroz, fríjoles y pollo" value={text} onChange={(e) => setText(e.target.value)} />
            <Field label="Proteína (g)">{(id) => <Input id={id} inputMode="decimal" value={protein} onChange={(e) => setProtein(e.target.value)} className="num text-lg font-bold" />}</Field>
            <Button
              className="w-full"
              disabled={!text.trim() || parseNum(protein) == null}
              onClick={() => save({ text: text.trim(), items: [], proteinG: parseNum(protein) ?? 0, source: "manual" })}
            >
              Guardar
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}

function EstimateReview({ estimate, onChange, onSave, onBack }: { estimate: MealEstimate; onChange: (e: MealEstimate) => void; onSave: () => void; onBack: () => void }) {
  const setItem = (i: number, proteinG: number) => {
    const items = estimate.items.map((it, j) => (j === i ? { ...it, proteinG } : it));
    onChange({ ...estimate, items, proteinG: items.reduce((t, x) => t + (x.proteinG || 0), 0) });
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Badge tone={estimate.confidence === "high" ? "primary" : estimate.confidence === "medium" ? "amber" : "danger"}>
          Confianza {estimate.confidence === "high" ? "alta" : estimate.confidence === "medium" ? "media" : "baja"}
        </Badge>
        <span className="text-sm text-muted">Estimación: revisa y ajusta</span>
      </div>
      <ul className="space-y-2">
        {estimate.items.map((it, i) => (
          <li key={i} className="flex items-center gap-2 rounded-2xl bg-sunken p-2 pl-3 text-sm">
            <span className="min-w-0 flex-1">
              {it.name}
              {it.grams ? <span className="text-muted"> · {fmtNum(it.grams, 0)} g</span> : null}
            </span>
            <input
              aria-label={`Proteína de ${it.name}`}
              inputMode="decimal"
              defaultValue={fmtNum(it.proteinG, 1)}
              onChange={(e) => setItem(i, parseNum(e.target.value) ?? 0)}
              className="num h-10 w-16 rounded-xl border border-line bg-surface-strong text-center font-bold"
            />
            <span className="text-muted">g</span>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        Total: <b className="num">{fmtNum(estimate.proteinG, 0)} g</b> proteína{estimate.kcal ? ` · ~${fmtNum(estimate.kcal, 0)} kcal` : ""}
      </p>
      {estimate.notes && <p className="text-xs text-muted">{estimate.notes}</p>}
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={onBack}>
          Volver
        </Button>
        <Button className="flex-1" onClick={onSave}>
          <Check className="size-4" /> Confirmar y guardar
        </Button>
      </div>
    </div>
  );
}
