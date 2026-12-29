import { z } from "zod";
import { HttpError, errorResponse, readJson, requireAdmin } from "@/lib/server/auth";
import { logEvent } from "@/lib/server/events";
import { setDisabled } from "@/lib/server/session";

const Body = z.object({ uid: z.string().min(1).max(128), blocked: z.boolean() });

/** Blocks/unblocks an account. Blocking closes all its sessions immediately. */
export async function POST(req: Request) {
  try {
    const admin = await requireAdmin(req);
    const parsed = Body.safeParse(await readJson(req, 1_000));
    if (!parsed.success) throw new HttpError(400, "Solicitud inválida");
    const { uid, blocked } = parsed.data;
    if (uid === admin.uid) throw new HttpError(400, "No puedes bloquear tu propia cuenta.");
    if (!setDisabled(uid, blocked)) throw new HttpError(404, "Esa cuenta no existe.");
    logEvent(blocked ? "user_blocked" : "user_unblocked", admin.uid);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
