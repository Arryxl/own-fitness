import { z } from "zod";
import { errorResponse, readJson, requireSameOrigin } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { sessionCookie, signIn } from "@/lib/server/session";

// Sign-in without Google for local development and end-to-end tests. Needs
// AUTH_DEV=1 and is always off in production builds.
const enabled = () => process.env.NODE_ENV !== "production" && process.env.AUTH_DEV === "1";
const notFound = () => Response.json({ error: "No existe" }, { status: 404 });

export async function POST(req: Request) {
  if (!enabled()) return notFound();
  try {
    requireSameOrigin(req);
    const { email, name } = z.object({ email: z.email(), name: z.string().max(80) }).parse(await readJson(req, 2_000));
    const s = signIn({ sub: `dev:${email}`, email, name });
    return s ? Response.json({ uid: s.user.uid }, { headers: { "Set-Cookie": sessionCookie(s.token) } }) : Response.json({ error: "blocked" }, { status: 403 });
  } catch (e) {
    return errorResponse(e);
  }
}

/** What is left of an account in the database (tests check deletion with it). */
export async function GET(req: Request) {
  if (!enabled()) return notFound();
  const uid = new URL(req.url).searchParams.get("uid") ?? "";
  const n = (sql: string) => (db().prepare(sql).get(uid) as { n: number }).n;
  return Response.json({ users: n("SELECT count(*) n FROM users WHERE uid = ?"), docs: n("SELECT count(*) n FROM docs WHERE uid = ?"), sessions: n("SELECT count(*) n FROM sessions WHERE uid = ?") });
}
