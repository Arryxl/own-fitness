import "server-only";
import { statfs } from "node:fs/promises";
import { pacificDay } from "@/lib/ai/rate-limit";
import { dataDir, db } from "./db";

export async function storage(): Promise<{ dbBytes: number; diskFree: number; diskTotal: number }> {
  const page = db().prepare("PRAGMA page_count").get() as { page_count: number };
  const size = db().prepare("PRAGMA page_size").get() as { page_size: number };
  const s = await statfs(/* turbopackIgnore: true */ dataDir()).catch(() => null);
  return { dbBytes: page.page_count * size.page_size, diskFree: s ? s.bavail * s.bsize : 0, diskTotal: s ? s.blocks * s.bsize : 0 };
}

export function aiUsageDays(days: number): { day: string; count: number; tokens: number }[] {
  const get = db().prepare("SELECT count, tokens FROM ai_usage WHERE day = ? AND uid = '*'");
  return Array.from({ length: days }, (_, i) => {
    const day = pacificDay(new Date(Date.now() - i * 86_400_000));
    const r = get.get(day) as { count: number; tokens: number } | undefined;
    return { day, count: r?.count ?? 0, tokens: r?.tokens ?? 0 };
  }).reverse();
}
