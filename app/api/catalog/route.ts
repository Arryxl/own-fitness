import { connection } from "next/server";
import { errorResponse, requireUser } from "@/lib/server/auth";
import { catalog } from "@/lib/server/catalog";

export async function GET(req: Request) {
  await connection(); // per-request: never prerender
  try {
    await requireUser(req);
    return Response.json(catalog(), { headers: { "Cache-Control": "private, no-cache" } });
  } catch (e) {
    return errorResponse(e);
  }
}
