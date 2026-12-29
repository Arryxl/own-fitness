import "server-only";
import { db } from "./db";

export type EventType = "account_created" | "signed_in" | "sign_in_failed" | "account_deleted" | "user_blocked" | "user_unblocked";

const KEEP_DAYS = 90;

/** Minimal log for operations: event type, time and an opaque uid. No health data, no email. */
export function logEvent(type: EventType, actorUid: string | null): void {
  try {
    db().prepare("INSERT INTO events (type, at, actor) VALUES (?, ?, ?)").run(type, Date.now(), actorUid);
    db().prepare("DELETE FROM events WHERE at < ?").run(Date.now() - KEEP_DAYS * 86_400_000);
  } catch {
    /* never block the action because of logging */
  }
}
