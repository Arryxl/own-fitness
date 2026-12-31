"use client";

import { usePathname, useRouter } from "next/navigation";
import { useData } from "@/components/providers/DataProvider";
import { newId, putDoc } from "@/lib/db/write";
import type { PlanSession } from "@/lib/types";
import { buildWorkout } from "@/lib/workout";
import { useToday } from "./useToday";

/** Starts a session (null = free workout) and opens it; if one is already open, goes back to it. */
export function useStartWorkout(): (session: PlanSession | null) => void {
  const data = useData();
  const router = useRouter();
  const pathname = usePathname();
  const { today } = useToday();
  return (session) => {
    if (!data.workouts.some((w) => w.status === "in_progress")) {
      const id = newId();
      putDoc(
        data.uid,
        "workouts",
        id,
        buildWorkout({ id, date: today, plan: data.activePlan, session, exercises: data.exerciseMap, addOns: data.addOns, workouts: data.workouts, records: data.records }),
      );
    }
    // Already there: pushing again would reload the screen under the first tap.
    if (pathname !== "/entrenar") router.push("/entrenar");
  };
}
