import { connection } from "next/server";
import { limits } from "@/lib/ai/rate-limit";
import { errorResponse, requireAdmin } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { aiUsageDays, storage } from "@/lib/server/usage";

/** Aggregates only: user counts, AI usage and disk space. No user content. */
export async function GET(req: Request) {
  await connection(); // per-request: never prerender
  try {
    await requireAdmin(req);
    const users = db()
      .prepare("SELECT count(*) AS total, coalesce(sum(disabled), 0) AS disabled, coalesce(sum(created_at > ?), 0) AS newLast7, coalesce(sum(last_sign_in_at > ?), 0) AS signedIn30 FROM users")
      .get(Date.now() - 7 * 86_400_000, Date.now() - 30 * 86_400_000);
    return Response.json({ users, ai: { days: aiUsageDays(14), limits: limits() }, storage: await storage() });
  } catch (e) {
    return errorResponse(e);
  }
}
