import "server-only";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

// "Continue with Google" without any SDK: OpenID Connect, with the signed ID
// token posted straight to our callback. Nothing else is requested from Google.
export const googleClientId = () => process.env.GOOGLE_CLIENT_ID ?? "";
export const appOrigin = () => (process.env.APP_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
export const callbackUrl = () => `${appOrigin()}/api/auth/google/callback`;
export const STATE_COOKIE = "ironlog-google";

let keys: JWTVerifyGetKey | undefined;

export function authorizeUrl(state: string, nonce: string): string {
  const q = new URLSearchParams({
    client_id: googleClientId(),
    redirect_uri: callbackUrl(),
    response_type: "id_token",
    response_mode: "form_post",
    scope: "openid email profile",
    prompt: "select_account",
    state,
    nonce,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function verifyGoogleToken(idToken: string, nonce: string, getKey?: JWTVerifyGetKey): Promise<{ sub: string; email: string; name: string | null }> {
  keys ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
  const { payload } = await jwtVerify(idToken, getKey ?? keys, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: googleClientId(),
    algorithms: ["RS256"],
    maxTokenAge: "10m",
    clockTolerance: 60,
  });
  if (!nonce || payload.nonce !== nonce) throw new Error("nonce mismatch");
  if (!payload.sub || typeof payload.email !== "string" || payload.email_verified !== true) throw new Error("unverified email");
  return { sub: payload.sub, email: payload.email, name: typeof payload.name === "string" ? payload.name.slice(0, 80) : null };
}
