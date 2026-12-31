"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Chat } from "@/components/coach/Chat";
import { Memories, PendingMemories } from "@/components/coach/Memories";
import { Proposals } from "@/components/coach/Proposals";
import { Reports } from "@/components/coach/Reports";
import { PageHeader, Segmented } from "@/components/ui";
import { useAiEnabled } from "@/lib/hooks/useAi";

type Tab = "chat" | "reports" | "memory";

export default function CoachPage() {
  return (
    <Suspense>
      <Coach />
    </Suspense>
  );
}

function Coach() {
  const [tab, setTab] = useState<Tab>("chat");
  const ai = useAiEnabled();
  const router = useRouter();
  // "Preguntarle al coach" on a day of the plan opens the chat about that day.
  const day = Number(useSearchParams().get("dia"));
  const focusDay = Number.isInteger(day) && day >= 1 && day <= 7 ? day : null;
  return (
    <div className="animate-rise mx-auto max-w-2xl space-y-3">
      <PageHeader title="Coach" />
      {!ai.enabled && (
        <p className="rounded-2xl bg-amber-soft px-4 py-3 text-sm">
          El coach está desactivado.{" "}
          <Link href="/ajustes#ia" className="font-semibold underline">
            Actívalo en Ajustes
          </Link>{" "}
          si aceptas que tus métricas se envíen a Gemini.
        </p>
      )}
      <Segmented
        label="Sección del coach"
        value={tab}
        onChange={setTab}
        options={[
          { value: "chat", label: "Chat" },
          { value: "reports", label: "Informe" },
          { value: "memory", label: "Memoria" },
        ]}
      />
      <Proposals />
      {tab === "chat" && (
        <>
          <PendingMemories />
          <Chat key={focusDay ?? 0} focusDay={focusDay} onClearDay={() => router.replace("/coach")} />
        </>
      )}
      {tab === "reports" && <Reports />}
      {tab === "memory" && <Memories />}
    </div>
  );
}
