import { connection } from "next/server";
import { errorResponse, isAdmin, requireAdmin } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import type { UserRow } from "@/lib/server/session";

const PAGE = 50;

/** Account metadata only (no training, health or chat data). */
export async function GET(req: Request) {
  await connection(); // per-request: never prerender
  try {
    await requireAdmin(req);
    const after = new URL(req.url).searchParams.get("pageToken") ?? "";
    const rows = db().prepare("SELECT * FROM users WHERE uid > ? ORDER BY uid LIMIT ?").all(after, PAGE + 1) as unknown as UserRow[];
    const page = rows.slice(0, PAGE);
    return Response.json({
      users: page.map((u) => ({ uid: u.uid, email: u.email, disabled: !!u.disabled, admin: isAdmin(u), createdAt: u.created_at, lastSignInAt: u.last_sign_in_at })),
      nextPageToken: rows.length > PAGE ? page[page.length - 1].uid : null,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
