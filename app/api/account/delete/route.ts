import { HttpError, errorResponse, readJson, requireUser } from "@/lib/server/auth";
import { logEvent } from "@/lib/server/events";
import { clearedSessionCookie, deleteUser } from "@/lib/server/session";

/** Max age of the last real sign-in to allow deleting the account. */
const RECENT_LOGIN_SEC = 15 * 60;

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = await readJson(req, 1_000);
    if (body.confirm !== "BORRAR") throw new HttpError(400, 'Escribe "BORRAR" para confirmar.');
    if (Date.now() / 1000 - user.authTime > RECENT_LOGIN_SEC) {
      throw new HttpError(401, "Por seguridad, cierra sesión, vuelve a entrar y repite el borrado (debe ser un inicio de sesión reciente).");
    }
    // Everything at once: profile, plans, workouts, metrics, meals, chats, reports, memories, counters and every open session.
    deleteUser(user.uid);
    logEvent("account_deleted", null);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": clearedSessionCookie() } });
  } catch (e) {
    return errorResponse(e);
  }
}
