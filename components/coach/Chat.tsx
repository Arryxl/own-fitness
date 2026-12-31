"use client";

import clsx from "clsx";
import { ArrowUp, Loader2, Plus, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useOnline } from "@/components/AppShell";
import { authedFetch, useAuth } from "@/components/providers/AuthProvider";
import { useChatMessages, useData } from "@/components/providers/DataProvider";
import { Button } from "@/components/ui";
import { todayISO, tsToISODate } from "@/lib/analytics/dates";
import { BREAK_DAYS, currentConversation, trainingStatus } from "@/lib/analytics/status";
import { syncNow } from "@/lib/db/client";
import { WEEKDAY_LONG, fmtDate } from "@/lib/format";
import { useAiEnabled } from "@/lib/hooks/useAi";
import { useNow } from "@/lib/hooks/useNow";
import { useToday } from "@/lib/hooks/useToday";
import { RichText } from "./RichText";

const SINCE_KEY = "ironlog:chat-since";

function readSince(): number {
  try {
    return Number(localStorage.getItem(SINCE_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Questions that fit today's situation, not a fixed list. */
function useSuggestions(focusDay: number | null): string[] {
  const { activePlan: plan, workouts, bodyMetrics, profile } = useData();
  const { today } = useToday();
  if (focusDay) return ["¿Qué me conviene hacer ese día?", "Añade core en casa", "Añade cardio suave"];
  const s = trainingStatus({ plan, workouts, bodyMetrics, today, startDate: profile?.startDate });
  if (s.returnedAfterDays || (s.daysSince ?? 0) >= BREAK_DAYS) return ["¿Cómo retomo después de la pausa?", "Ajusta mi plan para volver", "¿Con cuánto peso empiezo?"];
  return ["¿Voy bien esta semana?", "¿Qué ajusto en mi plan?", "Ideas baratas con mucha proteína"];
}

export function Chat({ focusDay, onClearDay }: { focusDay: number | null; onClearDay: () => void }) {
  const { user } = useAuth();
  const online = useOnline();
  const now = useNow();
  const all = useChatMessages("main");
  // Chats that "Mi semana" had before there was a single one: only shown as history.
  const older = useChatMessages("semana");
  const [since, setSince] = useState(readSince);
  const [showOlder, setShowOlder] = useState(false);
  const messages = useMemo(() => currentConversation(all, now, since), [all, now, since]);
  const previous = useMemo(() => [...older, ...all.slice(0, all.length - messages.length)].sort((a, b) => a.ts - b.ts), [older, all, messages.length]);
  const suggestions = useSuggestions(focusDay);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<{ question: string; text: string; tools: string[]; error?: string; done?: boolean; lastId: string | null } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length || pending) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, pending]);

  function newConversation() {
    const t = Date.now();
    try {
      localStorage.setItem(SINCE_KEY, String(t));
    } catch {
      /* storage unavailable: it still applies until the app closes */
    }
    setSince(t);
    setPending(null);
    setShowOlder(false);
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || !user || (pending && !pending.done && !pending.error)) return;
    setInput("");
    setPending({ question: q, text: "", tools: [], lastId: all.at(-1)?.id ?? null });
    try {
      const res = await authedFetch("/api/ai/chat", { method: "POST", body: JSON.stringify({ message: q, today: todayISO(), since, ...(focusDay && { screen: "semana", focusDay }) }) });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? "No se pudo contactar al coach.");
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as { type: string; text?: string; label?: string; message?: string };
          if (ev.type === "text") setPending((p) => p && { ...p, text: p.text + (ev.text ?? "") });
          else if (ev.type === "tool") setPending((p) => p && { ...p, tools: [...p.tools, ev.label ?? ""] });
          else if (ev.type === "proposal") {
            void syncNow();
          }
          else if (ev.type === "error") setPending((p) => p && { ...p, error: ev.message });
        }
      }
      // The server saved both messages: bring them, then replace the bubble.
      await syncNow();
      setPending((p) => p && { ...p, done: true });
    } catch (e) {
      setPending((p) => p && { ...p, error: (e as Error).message });
    }
  }

  // Hide the streaming bubble once the saved messages arrive.
  const visiblePending = pending && !(!pending.error && all.at(-1)?.role === "model" && all.at(-1)?.id !== pending.lastId) ? pending : null;
  const ai = useAiEnabled();
  const disabled = !ai.enabled || !online;

  const busy = !!pending && !pending.done && !pending.error;

  return (
    <div className="flex min-h-[55dvh] flex-col">
      <div className="mb-3 flex flex-wrap gap-2 empty:hidden">
        {messages.length > 0 && !busy && (
          <Button size="sm" variant="outline" onClick={newConversation}>
            <Plus className="size-4" /> Nueva conversación
          </Button>
        )}
        {previous.length > 0 && (
          <Button size="sm" variant="ghost" aria-expanded={showOlder} onClick={() => setShowOlder(!showOlder)}>
            {showOlder ? "Ocultar anteriores" : "Ver anteriores"}
          </Button>
        )}
      </div>
      <div className="flex-1 space-y-3" aria-live="polite">
        {showOlder &&
          previous.map((m, i) => {
            const date = tsToISODate(m.ts);
            return (
              <Fragment key={m.id}>
                {(i === 0 || tsToISODate(previous[i - 1].ts) !== date) && <p className="pt-2 text-center text-xs font-semibold text-muted">{fmtDate(date)}</p>}
                <Bubble role={m.role} text={m.text} />
              </Fragment>
            );
          })}
        {showOlder && <p className="border-t border-line pt-3 text-center text-xs font-semibold text-muted">Ahora</p>}
        {messages.length === 0 && !visiblePending && (
          <div className="px-2 py-8 text-center">
            <p className="text-lg font-bold">{focusDay ? `¿Qué quieres para el ${WEEKDAY_LONG[focusDay - 1]}?` : "¿En qué te ayudo?"}</p>
            <p className="mt-1 text-sm text-muted">Reviso tus datos de hoy antes de responder. Ningún cambio se aplica sin que lo apruebes.</p>
            <div className="mt-5 flex flex-col items-center gap-2">
              {suggestions.map((q) => (
                <button key={q} type="button" disabled={disabled} onClick={() => send(q)} className="glass min-h-11 rounded-full px-4 py-2 text-sm font-semibold transition hover:bg-sunken disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} role={m.role} text={m.text} />
        ))}
        {visiblePending && (
          <>
            <Bubble role="user" text={visiblePending.question} />
            <div className="glass max-w-[92%] rounded-2xl p-4 text-sm">
              {visiblePending.text ? (
                <RichText text={visiblePending.text} />
              ) : (
                !visiblePending.error && (
                  <span className="inline-flex items-center gap-2 text-muted">
                    <Loader2 className="size-4 shrink-0 animate-spin" /> {visiblePending.tools.at(-1) ?? "Pensando"}…
                  </span>
                )
              )}
              {visiblePending.error && (
                <p className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-danger" role="alert">
                  {visiblePending.error}{" "}
                  <button type="button" className="min-h-9 font-semibold underline" onClick={() => setPending(null)}>
                    Cerrar
                  </button>
                </p>
              )}
            </div>
          </>
        )}
        <div ref={endRef} className="scroll-mb-40" />
      </div>

      <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] -mx-1 mt-4 bg-bg px-1 pb-2 pt-1 lg:bottom-0 lg:pb-4">
        {focusDay && (
          <button type="button" onClick={onClearDay} className="mb-2 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary-soft px-3 text-sm font-semibold text-primary-strong">
            Hablando del {WEEKDAY_LONG[focusDay - 1]} <X className="size-4" aria-label="Dejar de hablar de ese día" />
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="glass flex items-end gap-2 rounded-3xl p-1.5"
        >
          <label htmlFor="coach-input" className="sr-only">
            Mensaje para el coach
          </label>
          <textarea
            id="coach-input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={!ai.enabled ? "Coach desactivado" : online ? "Escribe tu pregunta…" : "Sin conexión"}
            disabled={disabled}
            maxLength={2000}
            className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-3 py-3 text-base outline-none placeholder:text-muted"
          />
          <button
            type="submit"
            aria-label="Enviar"
            disabled={disabled || !input.trim() || busy}
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary transition disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-5 animate-spin" /> : <ArrowUp className="size-5" />}
          </button>
        </form>
      </div>
    </div>
  );
}

function Bubble({ role, text }: { role: "user" | "model"; text: string }) {
  const mine = role === "user";
  return (
    <div className={clsx("flex", mine && "justify-end")}>
      <div className={clsx("max-w-[92%] break-words rounded-2xl p-3.5 text-sm", mine ? "bg-primary text-on-primary" : "glass")}>
        {mine ? <p className="whitespace-pre-wrap">{text}</p> : <RichText text={text} />}
      </div>
    </div>
  );
}
