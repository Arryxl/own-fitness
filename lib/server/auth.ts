import "server-only";
import { checkBurst } from "@/lib/ai/quota";
import { findSession, type UserRow } from "./session";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface AuthedUser {
  uid: string;
  email: string;
  admin: boolean;
  /** Seconds since epoch of the last real sign-in. */
  authTime: number;
}

/** Admins are the ADMIN_EMAILS accounts (Google has verified the address). */
export function isAdmin(user: Pick<UserRow, "email">): boolean {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(user.email.toLowerCase());
}

/** Requests that change something must come from our own pages (CSRF). */
export function requireSameOrigin(req: Request): void {
  if (req.method === "GET" || req.method === "HEAD") return;
  let host: string | null = null;
  try {
    host = new URL(req.headers.get("origin") ?? "").host;
  } catch {
    /* missing or "null" origin */
  }
  if (!host || host !== req.headers.get("host")) throw new HttpError(403, "Origen no permitido");
}

/** The signed-in user. Blocked and deleted accounts are cut off immediately. */
export async function requireUser(req: Request): Promise<AuthedUser> {
  requireSameOrigin(req);
  const s = findSession(req);
  if (!s) throw new HttpError(401, "Sesión inválida o expirada. Vuelve a iniciar sesión.");
  if (s.user.disabled) throw new HttpError(403, "Tu cuenta está bloqueada.");
  return { uid: s.user.uid, email: s.user.email, admin: isAdmin(s.user), authTime: s.authTime };
}

export async function requireAdmin(req: Request): Promise<AuthedUser> {
  const u = await requireUser(req);
  if (!u.admin) throw new HttpError(403, "Solo para administradores");
  return u;
}

/** Client IP for rate limiting (our Caddy proxy overwrites x-forwarded-for). */
export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

const hits = new Map<string, number[]>();

export function limitRate(key: string, perMinute: number): void {
  if (!checkBurst(hits, key, Date.now(), perMinute)) throw new HttpError(429, "Demasiadas solicitudes. Espera un minuto.");
}

/** Reads a JSON object without ever holding more than maxBytes in memory. */
export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) throw new HttpError(415, "Se esperaba JSON");
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "La solicitud es demasiado grande");
      }
      chunks.push(value);
    }
  }
  try {
    const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new HttpError(400, "Cuerpo de la solicitud inválido");
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status });
  // Never log request bodies or user data: only the error type/message.
  console.error("api error:", (err as Error)?.name, (err as Error)?.message);
  return Response.json({ error: "Error interno. Tus datos están a salvo; intenta de nuevo." }, { status: 500 });
}
