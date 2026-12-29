import type { AddOn, ProgramTemplate, RecommendationRule } from "@/lib/seed/schema";
import type { CatalogExercise, Food } from "@/lib/types";

/** The global catalog as served by /api/catalog and cached on the device. */
export interface CatalogPayload {
  version: string;
  exercises: CatalogExercise[];
  templates: ProgramTemplate[];
  addOns: AddOn[];
  rules: RecommendationRule[];
  foods: Record<"CO" | "DEFAULT", Food[]>;
}
