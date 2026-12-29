import { clientIp, limitRate } from "@/lib/server/auth";
import { logEvent } from "@/lib/server/events";
import { STATE_COOKIE, appOrigin, verifyGoogleToken } from "@/lib/server/google";
import { readCookie, sessionCookie, signIn } from "@/lib/server/session";

function go(path: string, cookie?: string): Response {
  const headers = new Headers({ Location: `${appOrigin()}${path}`, "Cache-Control": "no-store" });
  headers.append("Set-Cookie", `${STATE_COOKIE}=; Path=/api/auth/google; HttpOnly; Secure; SameSite=None; Max-Age=0`);
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

/** Google posts the signed identity here. The state cookie proves this browser started the sign-in. */
export async function POST(req: Request) {
  try {
    limitRate(`login:${clientIp(req)}`, 20);
    if (Number(req.headers.get("content-length") ?? 0) > 20_000) return go("/login?error=google");
    const form = await req.formData();
    const [state, nonce] = (readCookie(req, STATE_COOKIE) ?? "").split(".");
    if (form.get("error")) return go(form.get("error") === "access_denied" ? "/login" : "/login?error=google");
    if (!state || !nonce || form.get("state") !== state) return go("/login?error=expired");
    const google = await verifyGoogleToken(String(form.get("id_token") ?? ""), nonce);
    const session = signIn(google);
    if (!session) {
      logEvent("sign_in_failed", null);
      return go("/login?error=blocked");
    }
    logEvent(session.user.created_at === session.user.last_sign_in_at ? "account_created" : "signed_in", session.user.uid);
    return go("/", sessionCookie(session.token));
  } catch (e) {
    console.error("google sign-in:", (e as Error)?.name, (e as Error)?.message);
    logEvent("sign_in_failed", null);
    return go("/login?error=google");
  }
}
