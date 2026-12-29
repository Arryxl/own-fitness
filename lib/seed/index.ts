// The validated seed, importable on server and client (bundled JSON).
// The server sends it to the app through /api/catalog, which caches it for offline use.
import raw from "@/data/seed/rutinas_seed.json";
import { SeedSchema, type Seed } from "./schema";

let cached: Seed | null = null;

export function seed(): Seed {
  cached ??= SeedSchema.parse(raw);
  return cached;
}
