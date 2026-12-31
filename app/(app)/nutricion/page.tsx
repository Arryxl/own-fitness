"use client";

import { Loader2, Plus, ShoppingCart, Sparkles, Trash2, Utensils } from "lucide-react";
import { useMemo, useState } from "react";
import { AddMealSheet } from "@/components/nutrition/AddMealSheet";
import { useData, useUserList } from "@/components/providers/DataProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Badge, Button, Card, CardHeader, Disclosure, EmptyState, Field, IconButton, Input, PageHeader, ProgressBar, Segmented, Sheet, parseNum } from "@/components/ui";
import { addDays } from "@/lib/analytics/dates";
import { dailyMeans, movingAverage7d } from "@/lib/analytics/bodyweight";
import { copPer25gProtein, nutritionSummary, proteinByDay, proteinRange, proteinTarget, sortByProteinCost } from "@/lib/analytics/nutrition";
import { ageFromBirthDate, energyTargets } from "@/lib/analytics/energy";
import { excludedFoodTags } from "@/lib/profile";
import type { MenuOut } from "@/lib/ai/schemas";
import { newId, patchProfile, putDoc, removeDoc } from "@/lib/db/write";

import { fmtCop, fmtNum } from "@/lib/format";
import { useAiEnabled, useAiPost } from "@/lib/hooks/useAi";
import { useToday } from "@/lib/hooks/useToday";
import type { Food } from "@/lib/types";

export default function NutritionPage() {
  const data = useData();
  const { today } = useToday();
  const [tab, setTab] = useState<"today" | "menu" | "prices">("today");
  const [adding, setAdding] = useState(false);
  const [editingFood, setEditingFood] = useState<Food | null>(null);

  const weight = useMemo(() => movingAverage7d(dailyMeans(data.bodyMetrics, "weightKg")).at(-1)?.value ?? data.profile?.startWeightKg ?? null, [data.bodyMetrics, data.profile]);
  const range = proteinRange(weight);
  const target = proteinTarget(data.profile?.proteinTargetG, weight);
  const todays = data.meals.filter((m) => m.date === today).sort((a, b) => a.ts - b.ts);
  const proteinToday = proteinByDay(todays).get(today) ?? 0;
  const week = nutritionSummary(
    data.meals.filter((m) => m.date >= addDays(today, -6)),
    target,
  );
  const foods = useMemo(() => sortByProteinCost(data.foods), [data.foods]);
  const currency = data.profile?.currency ?? "COP";
  const excluded = excludedFoodTags(data.profile?.dietaryRestrictions ?? []);
  const energy = energyTargets({
    sex: data.profile?.sex ?? null,
    ageYears: ageFromBirthDate(data.profile?.birthDate ?? null, today),
    heightCm: data.profile?.heightCm ?? null,
    weightKg: weight,
    trainingDaysPerWeek: data.profile?.trainingDays.length ?? 3,
    goal: data.profile?.goal ?? null,
  });

  return (
    <div className="animate-rise mx-auto max-w-2xl space-y-3">
      <PageHeader title="Comida" />
      <Segmented
        label="Sección"
        value={tab}
        onChange={setTab}
        options={[
          { value: "today", label: "Hoy" },
          { value: "menu", label: "Menú" },
          { value: "prices", label: "Precios" },
        ]}
      />

      {tab === "today" && (
        <>
          <Card>
            <div className="flex items-end justify-between gap-3">
              <p>
                <span className="block text-sm text-muted">Proteína de hoy</span>
                <span className="num text-3xl font-extrabold">{fmtNum(proteinToday, 0)}</span>
                <span className="font-semibold text-muted"> de {target ?? "—"} g</span>
              </p>
              <TargetEditor current={data.profile?.proteinTargetG ?? null} suggested={range?.min ?? null} />
            </div>
            <div className="mt-3">
              <ProgressBar value={target ? proteinToday / target : 0} label="Proteína de hoy" />
            </div>
            <Button className="mt-4 w-full" onClick={() => setAdding(true)}>
              <Plus className="size-5" /> Registrar comida
            </Button>
          </Card>
          <Card>
            <h2 className="mb-1 font-bold">Comidas de hoy</h2>
          {todays.length === 0 ? (
            <EmptyState icon={<Utensils className="size-6" />} title="Nada registrado hoy">
              Escribe lo que comiste y la IA estima la proteína.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {todays.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-semibold leading-tight">{m.text}</span>
                    <span className="text-xs text-muted">
                      {new Date(m.ts).toTimeString().slice(0, 5)} · {m.source === "ai" ? "estimado por IA" : "manual"}
                      {m.kcal ? ` · ${fmtNum(m.kcal, 0)} kcal` : ""}
                    </span>
                  </span>
                  <span className="num font-bold">{fmtNum(m.proteinG, 0)} g</span>
                  <IconButton label="Borrar comida" className="size-11 text-muted" onClick={() => removeDoc(data.uid, "meals", m.id)}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          </Card>
          <Disclosure title="Tus metas" hint={energy ? `${fmtNum(energy.calories.min, 0)}-${fmtNum(energy.calories.max, 0)} kcal al día (estimado)` : "Calorías y proteína"}>
            <div className="space-y-2 text-sm">
              <p>
                Últimos 7 días: <b className="num">{fmtNum(week.avgProteinG, 0)} g</b> de proteína al día; llegaste a la meta {week.daysHitTarget} de {week.daysLogged} días registrados.
              </p>
              <p>
                Proteína recomendada: <b className="num">{range ? `${range.min}-${range.max} g` : "registra tu peso"}</b> (1,6-2,2 g por kg de peso).
              </p>
              {energy ? (
                <>
                  <p>
                    Para mantener tu peso: {fmtNum(energy.maintenance.min, 0)}-{fmtNum(energy.maintenance.max, 0)} kcal. Grasas {energy.fatG.min}-{energy.fatG.max} g, carbohidratos {energy.carbsG.min}-{energy.carbsG.max} g.
                  </p>
                  {energy.warnings.map((w) => (
                    <p key={w} className="rounded-xl bg-amber-soft px-3 py-2">
                      {w}
                    </p>
                  ))}
                  <p className="text-muted">Son rangos calculados con tu edad, estatura, peso y objetivo (Mifflin-St Jeor), no cifras exactas.</p>
                </>
              ) : (
                <p className="text-muted">Completa edad, estatura y peso en tu perfil para estimar tus calorías.</p>
              )}
            </div>
          </Disclosure>
        </>
      )}
      {tab === "menu" && <MenuCard />}
      {tab === "prices" && (
        <Card>
          <CardHeader
            title="Proteína barata"
            subtitle="Toca un alimento y escribe lo que pagas: la lista se ordena por costo"
            action={
              <Button
                size="sm"
                variant="soft"
                onClick={() => setEditingFood({ id: newId(), name: "", portionLabel: "1 porción", proteinG: null, priceCop: null, priceQty: 1 })}
              >
                <Plus className="size-4" /> Alimento
              </Button>
            }
          />
          <ul className="divide-y divide-line">
            {foods.map((f) => {
              const cost = copPer25gProtein(f);
              return (
                <li key={f.id}>
                  <button type="button" onClick={() => setEditingFood(f)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
                            <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {f.name}
                        {(f.tags ?? []).some((t) => excluded.has(t)) && <span className="ml-2 text-xs font-medium text-amber">no compatible con tus restricciones</span>}
                      </span>
                      <span className="block text-xs text-muted">
                        {f.portionLabel} · {f.proteinG != null ? `${fmtNum(f.proteinG)} g proteína` : "proteína por completar"}
                        {f.priceCop ? ` · ${fmtCop(f.priceCop, currency)} / ${f.priceQty ?? 1} porc.` : ""}
                      </span>
                    </span>
                    {cost != null ? (
                      <span className="text-right">
                        <span className="num block font-bold">{fmtCop(cost, currency)}</span>
                        <span className="block text-[0.7rem] text-muted">por 25 g</span>
                      </span>
                    ) : (
                      <Badge>Sin precio</Badge>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <AddMealSheet open={adding} onClose={() => setAdding(false)} />
      {editingFood && <FoodEditor key={editingFood.id} food={editingFood} onClose={() => setEditingFood(null)} />}
    </div>
  );
}

function TargetEditor({ current, suggested }: { current: number | null; suggested: number | null }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(String(current ?? suggested ?? ""));
  if (!open)
    return (
      <button type="button" className="min-h-11 shrink-0 text-sm font-semibold text-primary" onClick={() => setOpen(true)}>
        Cambiar meta
      </button>
    );
  return (
    <div className="flex gap-2">
      <Input aria-label="Meta de proteína (g)" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} className="num w-24" />
      <Button
        size="sm"
        onClick={() => {
          const n = parseNum(v);
          patchProfile(data.uid, { proteinTargetG: n && n > 0 ? Math.round(n) : null });
          setOpen(false);
        }}
      >
        OK
      </Button>
    </div>
  );
}

function FoodEditor({ food, onClose }: { food: Food; onClose: () => void }) {
  const data = useData();
  const [d, setD] = useState({
    name: food.name,
    portionLabel: food.portionLabel,
    proteinG: food.proteinG != null ? String(food.proteinG) : "",
    priceCop: food.priceCop != null ? String(food.priceCop) : "",
    priceQty: food.priceQty != null ? String(food.priceQty) : "1",
    priceNote: food.priceNote ?? "",
  });
  const isNew = !data.foods.some((f) => f.id === food.id);
  const preview = copPer25gProtein({ priceCop: parseNum(d.priceCop), priceQty: parseNum(d.priceQty), proteinG: parseNum(d.proteinG) });
  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? "Nuevo alimento" : food.name}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button
              variant="danger"
              onClick={() => {
                // Catalog foods are hidden for this user; custom foods are deleted.
                if (data.catalog.foods.some((c) => c.id === food.id)) putDoc(data.uid, "foods", food.id, { ...food, hidden: true });
                else removeDoc(data.uid, "foods", food.id);
                onClose();
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
          <Button
            className="flex-1"
            disabled={!d.name.trim()}
            onClick={() => {
              putDoc(data.uid, "foods", food.id, {
                ...food,
                name: d.name.trim(),
                portionLabel: d.portionLabel.trim() || "1 porción",
                proteinG: parseNum(d.proteinG),
                priceCop: parseNum(d.priceCop),
                priceQty: parseNum(d.priceQty) ?? 1,
                priceNote: d.priceNote,
              });
              onClose();
            }}
          >
            Guardar
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label="Nombre">{(id) => <Input id={id} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Porción">{(id) => <Input id={id} value={d.portionLabel} onChange={(e) => setD({ ...d, portionLabel: e.target.value })} />}</Field>
          <Field label="Proteína por porción (g)">{(id) => <Input id={id} inputMode="decimal" value={d.proteinG} onChange={(e) => setD({ ...d, proteinG: e.target.value })} />}</Field>
          <Field label={`Precio pagado (${data.profile?.currency ?? "COP"})`}>{(id) => <Input id={id} inputMode="numeric" placeholder="Ej.: 18000" value={d.priceCop} onChange={(e) => setD({ ...d, priceCop: e.target.value })} />}</Field>
          <Field label="¿Cuántas porciones trae?">{(id) => <Input id={id} inputMode="decimal" placeholder="Ej.: 30 huevos" value={d.priceQty} onChange={(e) => setD({ ...d, priceQty: e.target.value })} />}</Field>
        </div>
        <Field label="Nota (dónde lo compraste, presentación)">{(id) => <Input id={id} value={d.priceNote} onChange={(e) => setD({ ...d, priceNote: e.target.value })} />}</Field>
        <p className="rounded-2xl bg-sunken px-3 py-2 text-sm">
          Costo por 25 g de proteína: <b className="num">{preview != null ? fmtCop(preview, data.profile?.currency) : "—"}</b>
        </p>
      </div>
    </Sheet>
  );
}

type SavedMenu = MenuOut & { createdAt: number; periodDays: number };

function useLatestMenu(): SavedMenu | null {
  const all = useUserList<SavedMenu>("aiMenus");
  return useMemo(() => all.reduce<SavedMenu | null>((a, b) => (a && a.createdAt >= b.createdAt ? a : b), null), [all]);
}

function MenuCard() {
  const data = useData();
  const post = useAiPost();
  const aiOn = useAiEnabled();
  const toast = useToast();
  const saved = useLatestMenu();
  const [budget, setBudget] = useState(data.profile?.weeklyBudget ? String(data.profile.weeklyBudget) : "");
  const [loading, setLoading] = useState<1 | 7 | null>(null);
  const [showList, setShowList] = useState(false);
  const [draft, setDraft] = useState<(MenuOut & { periodDays: number }) | null>(null);
  const currency = data.profile?.currency ?? "COP";
  const shown = draft ?? saved;

  async function generate(days: 1 | 7) {
    const b = parseNum(budget);
    if (b && b !== data.profile?.weeklyBudget) patchProfile(data.uid, { weeklyBudget: Math.round(b) });
    setLoading(days);
    try {
      setDraft(await post<MenuOut & { periodDays: number }>("/api/ai/menu", { days, budgetCop: b ? Math.round(b) : undefined }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setLoading(null);
    }
  }

  return (
    <Card>
      <CardHeader title="Menú con IA" subtitle="Con tus precios y tu presupuesto semanal" />
      <div>
        <Input aria-label="Presupuesto semanal" inputMode="numeric" placeholder={`Presupuesto semanal (${currency})`} value={budget} onChange={(e) => setBudget(e.target.value)} className="num" />
      </div>
      <div className="mt-2 flex gap-2">
        <Button variant="soft" className="flex-1" disabled={!!loading} onClick={() => generate(1)}>
          {loading === 1 && <Loader2 className="size-4 animate-spin" />} Menú de hoy
        </Button>
        <Button className="flex-1" disabled={!!loading} onClick={() => generate(7)}>
          {loading === 7 ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Semana
        </Button>
      </div>
      {draft && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-violet-soft p-3 text-sm">
          <span className="flex-1 font-semibold text-violet">Propuesta de la IA: revísala antes de guardarla.</span>
          <Button
            size="sm"
            onClick={() => {
              putDoc(data.uid, "aiMenus", newId(), { ...draft, createdAt: Date.now() });
              setDraft(null);
              toast("Menú guardado", "success");
            }}
          >
            Guardar menú
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
            Descartar
          </Button>
        </div>
      )}
      {shown ? (
        <div className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            {shown.withinBudget != null && <Badge tone={shown.withinBudget ? "primary" : "danger"}>{shown.withinBudget ? "Dentro del presupuesto" : "Se pasa del presupuesto"}</Badge>}
            {shown.totalCostCop != null && <span className="num font-semibold">Total {fmtCop(shown.totalCostCop, currency)}</span>}
          </div>
          {shown.shortfall && <p className="rounded-2xl bg-amber-soft px-3 py-2 text-amber">{shown.shortfall}</p>}
          <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
            {shown.days.map((d) => (
              <div key={d.day} className="rounded-2xl bg-sunken p-3">
                <p className="flex justify-between font-semibold">
                  {d.day} <span className="num text-muted">{fmtNum(d.proteinG, 0)} g</span>
                </p>
                <ul className="mt-1 space-y-0.5 text-muted">
                  {d.meals.map((m, i) => (
                    <li key={i}>
                      <span className="text-ink">{m.name}:</span> {m.items.map((x) => `${x.qty} ${x.food}`).join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={() => setShowList(true)}>
            <ShoppingCart className="size-4" /> Lista de compras
          </Button>
          {shown.tips.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
              {shown.tips.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          )}
          <Sheet open={showList} onClose={() => setShowList(false)} title="Lista de compras">
            <ul className="divide-y divide-line text-sm">
              {shown.shoppingList.map((s, i) => (
                <li key={i} className="flex min-h-12 items-center gap-2">
                  <span className="min-w-0 flex-1">{s.food}</span>
                  <span className="text-muted">{s.qty}</span>
                  <span className="num w-24 text-right font-semibold">{s.costCop != null ? fmtCop(s.costCop, currency) : "—"}</span>
                </li>
              ))}
            </ul>
          </Sheet>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">{!aiOn.enabled ? (aiOn.reason ?? "") : "Escribe lo que pagas en «Precios» para que el costo sea real."}</p>
      )}
    </Card>
  );
}
