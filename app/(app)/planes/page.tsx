"use client";

import { Check, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { VolumeBars } from "@/components/charts/VolumeBars";
import { SessionEditor } from "@/components/plan/SessionEditor";
import { useData } from "@/components/providers/DataProvider";
import { Badge, Button, Card, Disclosure, EmptyState, IconButton, LinkButton, PageHeader, Select, Sheet, Toggle } from "@/components/ui";
import { planVolume } from "@/lib/analytics/volume";
import { patchProfile, removeDoc, savePlan } from "@/lib/db/write";
import { WEEKDAY_LONG } from "@/lib/format";
import { VARIANT_LABEL, applyVariant, templateVariants } from "@/lib/plans";
import type { Plan, PlanSession } from "@/lib/types";
import { PLACE_LABEL, placeOf } from "@/lib/week";

export default function PlansPage() {
  const data = useData();
  const [planId, setPlanId] = useState(data.activePlan?.id ?? data.plans[0]?.id ?? "");
  const plan = data.plans.find((p) => p.id === planId) ?? data.plans[0] ?? null;
  const [editing, setEditing] = useState<PlanSession | null>(null);
  const [deleting, setDeleting] = useState(false);
  const template = data.templates.find((t) => t.id === plan?.sourceTemplateId) ?? null;

  const volume = useMemo(() => (plan ? planVolume(plan, data.exerciseMap) : {}), [plan, data.exerciseMap]);

  if (!plan)
    return (
      <div className="animate-rise">
        <PageHeader title="Detalle del plan" back={{ href: "/semana", label: "Plan" }} />
        <Card>
          <EmptyState title="Aún no tienes planes" action={<LinkButton href="/rutinas">Elegir una rutina</LinkButton>}>
            Copia una de las plantillas de la biblioteca y edítala a tu gusto.
          </EmptyState>
        </Card>
      </div>
    );
  const isActive = data.activePlan?.id === plan.id;
  const save = (next: Plan) => savePlan(data.uid, next);

  return (
    <div className="animate-rise mx-auto max-w-3xl space-y-3">
      <PageHeader
        title="Detalle del plan" back={{ href: "/semana", label: "Plan" }}
      />
      {data.plans.length > 1 && (
        <Select aria-label="Plan" value={plan.id} onChange={(e) => setPlanId(e.target.value)}>
          {data.plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.id === data.activePlan?.id ? " (activo)" : ""}
            </option>
          ))}
        </Select>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{plan.name}</h2>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {isActive ? <Badge tone="primary">En uso</Badge> : <Badge>Guardado</Badge>}
              {plan.rotation === "alternate" && <Badge tone="violet">Alterna A y B</Badge>}
            </div>
          </div>
          <div className="flex gap-2">
            {!isActive && (
              <Button onClick={() => patchProfile(data.uid, { activePlanId: plan.id })}>
                <Check className="size-4" /> Usar este plan
              </Button>
            )}
            <IconButton label="Borrar plan" className="text-danger" onClick={() => setDeleting(true)}>
              <Trash2 className="size-5" />
            </IconButton>
          </div>
        </div>
        {template && templateVariants(template).length > 1 && (
          <div className="mt-4">
            <label className="text-sm font-semibold" htmlFor="variant">
              Calendario
            </label>
            <Select id="variant" className="mt-1" value={plan.weekdayVariant ?? ""} onChange={(e) => save(applyVariant(plan, template, e.target.value))}>
              {templateVariants(template).map((v) => (
                <option key={v} value={v}>
                  {VARIANT_LABEL[v] ?? v}
                </option>
              ))}
            </Select>
          </div>
        )}
      </Card>

        {data.addOns.length > 0 && (
          <Disclosure title="Refuerzos opcionales" hint={plan.enabledAddOns.length ? `${plan.enabledAddOns.length} activo${plan.enabledAddOns.length === 1 ? "" : "s"}` : "Ejercicios extra al final de la sesión"}>
            {data.addOns.map((a) => (
              <Toggle
                key={a.id}
                label={`${a.name}${plan.recommendedAddOns.includes(a.id) ? " · recomendado" : ""}`}
                description={a.appliesTo}
                checked={plan.enabledAddOns.includes(a.id)}
                onChange={(on) => save({ ...plan, enabledAddOns: on ? [...plan.enabledAddOns, a.id] : plan.enabledAddOns.filter((x) => x !== a.id) })}
              />
            ))}
          </Disclosure>
        )}
        {plan.progressionRules.length > 0 && (
          <Disclosure title="Cómo subir de peso">
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
              {plan.progressionRules.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Disclosure>
        )}

                {plan.sessions.map((s) => (
            <Disclosure
              key={s.key}
              title={s.name}
              hint={
                  <>
                    {s.weekday
                      ? WEEKDAY_LONG[s.weekday - 1]
                      : plan.rotation === "alternate" && !s.extra
                        ? "Alterna con la otra sesión"
                        : s.optional || s.floating
                          ? "Opcional / sin día fijo"
                          : "Sin día asignado"}
                    {` · ${s.items.length} ejercicios · ~${s.estimatedMinutes} min`}
                    {s.extra && ` · Extra en ${PLACE_LABEL[placeOf(s)].toLowerCase()}`}
                  </>
                }
              >
              <ol className="space-y-1 text-sm">
                {s.items.map((it, i) => {
                  const ex = data.exerciseMap.get(it.exerciseId);
                  return (
                    <li key={i} className="flex gap-2">
                      <span className="w-5 text-muted">{i + 1}.</span>
                      <span className="min-w-0 flex-1">
                        {ex?.name ?? it.exerciseId}
                        {ex && !ex.available && <span className="text-xs text-amber"> · no disponible (se usará su alternativa)</span>}
                      </span>
                      <span className="num shrink-0 text-muted">
                        {it.sets}×{it.repMin === it.repMax ? it.repMin : `${it.repMin}-${it.repMax}`}
                        {it.repUnit === "seconds" ? "s" : it.repUnit === "minutes" ? " min" : ""}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <Button size="sm" variant="soft" className="mt-3 w-full" onClick={() => setEditing(s)}>
                <Pencil className="size-4" /> Editar sesión
              </Button>
            </Disclosure>
          ))}
        <Disclosure title="Series por músculo" hint="Lo que suma el plan en una semana">
          <VolumeBars sets={volume} />
        </Disclosure>

      {editing && <SessionEditor key={editing.key} plan={plan} session={editing} onClose={() => setEditing(null)} />}
      <Sheet
        open={deleting}
        onClose={() => setDeleting(false)}
        title="¿Borrar este plan?"
        footer={
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setDeleting(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={() => {
                removeDoc(data.uid, "plans", plan.id);
                if (isActive) patchProfile(data.uid, { activePlanId: null });
                setDeleting(false);
                setPlanId("");
              }}
            >
              Borrar
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted">Tus entrenamientos registrados no se borran. Siempre puedes volver a copiar la plantilla.</p>
      </Sheet>
    </div>
  );
}

