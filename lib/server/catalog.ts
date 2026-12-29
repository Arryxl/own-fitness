import "server-only";
import foods from "@/data/seed/foods.json";
import { seed } from "@/lib/seed";
import type { CatalogExercise, Food } from "@/lib/types";

// The global catalog ships with the app: publishing a new version is a deploy.
export type Country = "CO" | "DEFAULT";
export const catalogVersion = () => `${seed().dataVersion}+foods-${foods.version}`;

export const catalogExercises = () => seed().exercises as unknown as CatalogExercise[];
export const catalogFoods = (country: string | null | undefined) => foods.countries[country === "CO" ? "CO" : "DEFAULT"].items as unknown as Food[];

export function catalog() {
  const s = seed();
  return {
    version: catalogVersion(),
    exercises: catalogExercises(),
    templates: s.programTemplates,
    addOns: s.addOns,
    rules: s.recommendationRules,
    foods: { CO: catalogFoods("CO"), DEFAULT: catalogFoods(null) },
  };
}
export type CatalogPayload = ReturnType<typeof catalog>;
