import { connection } from "next/server";
import { errorResponse, isAdmin, requireUser } from "@/lib/server/auth";
import { extendSession, findSession, sessionCookie } from "@/lib/server/session";

export async function GET(req: Request) {
  await connection(); // per-request: never prerender
  try {
    await requireUser(req);
    const { user, token } = findSession(req)!;
    extendSession(token);
    return Response.json({ uid: user.uid, email: user.email, displayName: user.name, admin: isAdmin(user) }, { headers: { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
