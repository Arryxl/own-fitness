"use client";

import clsx from "clsx";
import { CheckCircle2, CircleAlert, CircleHelp, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useData } from "@/components/providers/DataProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Badge, Button, Card, Disclosure, EmptyState } from "@/components/ui";
import { addDays, weekStart } from "@/lib/analytics/dates";
import { isCurrentReport } from "@/lib/analytics/status";
import { VERDICT_LABEL, fmtShortDate } from "@/lib/format";
import { useAiPost } from "@/lib/hooks/useAi";
import { useToday } from "@/lib/hooks/useToday";
import type { AiReport } from "@/lib/types";

const SIGNAL_LABEL: Record<string, string> = {
  constancia: "Constancia",
  sobrecarga: "Sobrecarga progresiva",
  volumen: "Volumen",
  peso: "Peso",
  cintura: "Cintura",
  proteina: "Proteína",
};

const STATUS_ICON = {
  good: <CheckCircle2 className="size-4 text-primary" />,
  warn: <TriangleAlert className="size-4 text-amber" />,
  bad: <CircleAlert className="size-4 text-danger" />,
  unknown: <CircleHelp className="size-4 text-muted" />,
};

export function Reports() {
  const data = useData();
  const post = useAiPost();
  const toast = useToast();
  const { today } = useToday();
  const current = data.reports.filter((r) => isCurrentReport(r, today));
  const earlier = data.reports.filter((r) => !isCurrentReport(r, today));
  const [busy, setBusy] = useState<"last" | "current" | null>(null);

  async function generate(which: "last" | "current") {
    setBusy(which);
    try {
      const periodStart = which === "last" ? addDays(weekStart(today), -7) : weekStart(today);
      await post("/api/ai/report", { periodStart });
      toast("Informe listo", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <Card>
        <h2 className="font-bold">¿Cómo voy?</h2>
        <p className="mt-1 text-sm text-muted">Un resumen de tu semana y hasta 3 cosas por hacer.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={() => generate("last")} disabled={!!busy}>
            {busy === "last" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Semana pasada
          </Button>
          <Button variant="soft" onClick={() => generate("current")} disabled={!!busy}>
            {busy === "current" && <Loader2 className="size-4 animate-spin" />} Esta semana
          </Button>
        </div>
      </Card>
      {current.length === 0 ? (
        <Card>
          <EmptyState icon={<Sparkles className="size-6" />} title="Sin informe reciente">
            Pídelo arriba. También se crea solo cuando termina una semana en la que entrenaste.
          </EmptyState>
        </Card>
      ) : (
        current.map((r) => <ReportCard key={r.id} r={r} />)
      )}
      {earlier.length > 0 && (
        <Disclosure title="Informes anteriores" hint={`${earlier.length} guardado${earlier.length === 1 ? "" : "s"}`}>
          <div className="space-y-6">
            {earlier.map((r) => (
              <ReportCard key={r.id} r={r} plain />
            ))}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

function ReportCard({ r, plain = false }: { r: AiReport; plain?: boolean }) {
  const v = VERDICT_LABEL[r.verdict];
  return (
    <Card className={plain ? "!border-0 !p-0" : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={v.tone} className="text-sm">
          {v.text}
        </Badge>
        <span className="text-sm text-muted">
          {fmtShortDate(r.periodStart)} – {fmtShortDate(r.periodEnd)}
          {r.type === "adhoc" ? " · parcial" : ""}
        </span>
      </div>
      <p className="mt-3 leading-relaxed">{r.summary}</p>
      {r.signals.length > 0 && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {r.signals.map((s, i) => (
            <li key={i} className={clsx("flex items-start gap-2 rounded-2xl bg-sunken p-3 text-sm")}>
              <span className="mt-0.5 shrink-0">{STATUS_ICON[s.status]}</span>
              <span>
                <span className="block font-semibold">{SIGNAL_LABEL[s.key] ?? s.key}</span>
                <span className="text-muted">{s.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {r.actions.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-bold">Qué hacer</p>
          <ol className="mt-2 space-y-2">
            {r.actions.map((a, i) => (
              <li key={i} className="flex gap-3 text-sm">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-on-primary">{i + 1}</span>
                <span className="pt-0.5">{a}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="mt-3 text-[0.7rem] text-muted">Orientación general, no consejo médico.</p>
    </Card>
  );
}
