import "server-only";
import { db, transaction } from "@/lib/server/db";
import { HttpError } from "@/lib/server/auth";
import { checkBurst, quotaDecision, type QuotaLimits } from "./quota";

// AI usage guards:
//  - burst limiters per user and per IP (in memory, per server instance)
//  - per-user daily request and token quotas: table ai_usage
//  - a global daily cap across all users: the '*' row of the same table
const userHits = new Map<string, number[]>();
const ipHits = new Map<string, number[]>();

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function limits(): QuotaLimits {
  return {
    userRequests: envInt("AI_DAILY_MESSAGES", 60),
    userTokens: envInt("AI_DAILY_TOKENS", 400_000),
    globalRequests: envInt("AI_GLOBAL_DAILY_LIMIT", 1000),
  };
}

/** Pacific-time date, matching when Gemini's daily quota resets. */
export function pacificDay(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(d);
}

function addUsage(day: string, uid: string, count: number, tokens: number): void {
  db()
    .prepare("INSERT INTO ai_usage (day, uid, count, tokens) VALUES (?, ?, ?, ?) ON CONFLICT (day, uid) DO UPDATE SET count = count + excluded.count, tokens = tokens + excluded.tokens")
    .run(day, uid, count, Math.round(tokens));
}

export async function checkAiQuota(uid: string, ip: string): Promise<void> {
  const now = Date.now();
  if (!checkBurst(userHits, uid, now, 12)) throw new HttpError(429, "Vas muy rápido: espera un minuto antes de otra consulta a la IA.");
  if (!checkBurst(ipHits, ip, now, 30)) throw new HttpError(429, "Demasiadas solicitudes desde esta red. Espera un minuto.");

  const day = pacificDay();
  const result = transaction(() => {
    const get = db().prepare("SELECT count, tokens FROM ai_usage WHERE day = ? AND uid = ?");
    const u = get.get(day, uid) as { count: number; tokens: number } | undefined;
    const g = get.get(day, "*") as { count: number } | undefined;
    const decision = quotaDecision({ requests: u?.count ?? 0, tokens: u?.tokens ?? 0, globalRequests: g?.count ?? 0 }, limits());
    if (decision === "ok") for (const who of [uid, "*"]) addUsage(day, who, 1, 0);
    return decision;
  });
  if (result === "user_requests") throw new HttpError(429, "Llegaste al límite diario de consultas a la IA. Se reinicia a medianoche del Pacífico (2-3 a. m. en Colombia).");
  if (result === "user_tokens") throw new HttpError(429, "Llegaste al límite diario de uso de la IA. Intenta mañana.");
  if (result === "global") throw new HttpError(503, "La IA alcanzó su límite diario general. Intenta mañana; tus datos se siguen guardando.");
}

/** Adds the tokens a request used (after it finishes). Never throws. */
export async function recordTokens(uid: string, tokens: number | undefined): Promise<void> {
  if (!tokens || tokens <= 0) return;
  const day = pacificDay();
  try {
    transaction(() => {
      for (const who of [uid, "*"]) addUsage(day, who, 0, tokens);
    });
  } catch {
    /* usage accounting must never break a reply */
  }
}
