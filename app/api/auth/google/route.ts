import { randomBytes } from "node:crypto";
import { connection } from "next/server";
import { clientIp, errorResponse, limitRate } from "@/lib/server/auth";
import { STATE_COOKIE, authorizeUrl } from "@/lib/server/google";

/** Starts "Continue with Google". */
export async function GET(req: Request) {
  await connection();
  try {
    limitRate(`login:${clientIp(req)}`, 20);
    const state = randomBytes(24).toString("base64url");
    const nonce = randomBytes(24).toString("base64url");
    return new Response(null, {
      status: 302,
      headers: {
        Location: authorizeUrl(state, nonce),
        "Cache-Control": "no-store",
        // SameSite=None: Google returns with a cross-site POST that must carry it.
        "Set-Cookie": `${STATE_COOKIE}=${state}.${nonce}; Path=/api/auth/google; HttpOnly; Secure; SameSite=None; Max-Age=600`,
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
