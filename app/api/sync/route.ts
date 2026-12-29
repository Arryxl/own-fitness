import { z } from "zod";
import type { Op } from "@/lib/db/ops";
import { HttpError, errorResponse, limitRate, readJson, requireUser } from "@/lib/server/auth";
import { catalogVersion } from "@/lib/server/catalog";
import { applyClientOps, changesSince } from "@/lib/server/store";

const Body = z.object({
  /** Whose local data this is: a browser that changed accounts must not mix them. */
  uid: z.string().max(128),
  since: z.number().int().min(0),
  ops: z
    .array(
      z.object({
        opId: z.string().min(8).max(64),
        type: z.enum(["set", "merge", "patch", "delete"]),
        col: z.string().max(80),
        id: z.string().max(200),
        data: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .max(500),
});

/** Receives the browser's pending writes and returns what changed since its last sync. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    limitRate(`sync:${user.uid}`, 240);
    const parsed = Body.safeParse(await readJson(req, 4_000_000));
    if (!parsed.success) throw new HttpError(400, "Solicitud inválida");
    const { uid, since, ops } = parsed.data;
    if (uid !== user.uid) throw new HttpError(409, "La sesión es de otra cuenta. Recarga la página.");
    const rejected = applyClientOps(user.uid, ops as Op[]);
    return Response.json({ ...changesSince(user.uid, since), rejected, catalogVersion: catalogVersion() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
