import { errorResponse, requireSameOrigin } from "@/lib/server/auth";
import { clearedSessionCookie, endSession, findSession } from "@/lib/server/session";

export async function POST(req: Request) {
  try {
    requireSameOrigin(req);
    const s = findSession(req);
    if (s) endSession(s.token);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie() } });
  } catch (e) {
    return errorResponse(e);
  }
}
