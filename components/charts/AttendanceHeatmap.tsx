"use client";

import clsx from "clsx";
import { Fragment } from "react";
import type { WeekAttendance } from "@/lib/analytics/attendance";
import { addDays } from "@/lib/analytics/dates";
import { WEEKDAY_SHORT, fmtShortDate } from "@/lib/format";

/** Weeks as columns, weekdays as rows. The columns share the width, so it always fits. */
export function AttendanceHeatmap({ weeks, today }: { weeks: WeekAttendance[]; today: string }) {
  return (
    <div>
      <div className="grid max-w-md gap-1" style={{ gridTemplateColumns: `1.25rem repeat(${weeks.length}, minmax(0, 1fr))` }} role="img" aria-label={`Asistencia de las últimas ${weeks.length} semanas: ${weeks.map((w) => `${fmtShortDate(w.weekStart)}, ${w.attended} de ${w.planned}`).join("; ")}`}>
        {WEEKDAY_SHORT.map((label, i) => (
          <Fragment key={label}>
            <span className="flex h-6 items-center text-[0.7rem] font-semibold text-muted">{label}</span>
            {weeks.map((w) => {
              const date = addDays(w.weekStart, i);
              const attended = w.attendedDates.includes(date);
              const planned = w.plannedDates.includes(date);
              return (
                <span
                  key={date}
                  title={`${fmtShortDate(date)}: ${attended ? "fui" : !planned ? "descanso" : date < today ? "no fui" : "pendiente"}`}
                  className={clsx("block h-6 rounded-md", attended ? "bg-primary" : planned ? "border border-dashed border-muted/60" : "bg-sunken", date === today && "ring-2 ring-ink/40")}
                />
              );
            })}
          </Fragment>
        ))}
        <span />
        {weeks.map((w) => (
          <span key={w.weekStart} className="num text-center text-[0.65rem] text-muted">
            {Number(w.weekStart.slice(8))}/{Number(w.weekStart.slice(5, 7))}
          </span>
        ))}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded bg-primary" /> Fui
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded border border-dashed border-muted/60" /> Planeado
        </span>
      </p>
    </div>
  );
}
