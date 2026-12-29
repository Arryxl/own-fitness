"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { closeLocalDb, setSignedOutHandler, syncNow } from "@/lib/db/client";

type Status = "loading" | "signed_out" | "signed_in";

export interface User {
  uid: string;
  email: string;
  displayName: string | null;
  admin: boolean;
}

interface AuthCtx {
  status: Status;
  user: User | null;
  isAdmin: boolean;
  /** Leaves the app to choose a Google account; it returns signed in. */
  signInWithGoogle: () => void;
  signOut: () => Promise<void>;
  /** After the server deleted the account: forget everything on this device. */
  forgetAccount: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

// Who is signed in, remembered to open the app without signal. It grants
// nothing: the session itself is an HttpOnly cookie that scripts can't read.
const KEY = "ironlog:user";

function remembered(): User | null {
  try {
    const u = JSON.parse(localStorage.getItem(KEY) ?? "null") as User | null;
    return typeof u?.uid === "string" ? u : null;
  } catch {
    return null;
  }
}

function remember(u: User | null): void {
  try {
    if (u) localStorage.setItem(KEY, JSON.stringify(u));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: Status; user: User | null }>({ status: "loading", user: null });

  const set = useCallback((user: User | null) => {
    remember(user);
    setState({ status: user ? "signed_in" : "signed_out", user });
  }, []);

  useEffect(() => {
    let live = true;
    setSignedOutHandler(() => set(null));
    const known = remembered();
    // Open right away with the remembered account; the server confirms it below.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (known) setState({ status: "signed_in", user: known });
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (!live) return;
        if (res.ok) set((await res.json()) as User);
        else if (res.status === 401 || res.status === 403) set(null);
        else if (!known) set(null);
      })
      .catch(() => {
        if (live && !known) set(null);
      });
    return () => {
      live = false;
    };
  }, [set]);

  // A full page load on purpose: the route answers with a redirect to Google.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  const signInWithGoogle = useCallback(() => window.location.assign("/api/auth/google"), []);

  const signOut = useCallback(async () => {
    await closeLocalDb();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    set(null);
  }, [set]);

  const forgetAccount = useCallback(async () => {
    await closeLocalDb({ deleteAll: true });
    set(null);
  }, [set]);

  const value = useMemo(() => ({ ...state, isAdmin: !!state.user?.admin, signInWithGoogle, signOut, forgetAccount }), [state, signInWithGoogle, signOut, forgetAccount]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

/**
 * Fetch helper for our API routes (the session cookie goes along by itself).
 * Pending changes are sent first so the server works with up-to-date data, and
 * what it changed is brought back afterwards.
 */
export async function authedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const writes = (init.method ?? "GET") !== "GET";
  if (writes) await syncNow();
  const res = await fetch(input, { ...init, headers: { ...(init.headers ?? {}), "Content-Type": "application/json" } });
  // Streams (the chat) sync by themselves when they end.
  if (writes && !res.headers.get("content-type")?.includes("ndjson")) await syncNow();
  return res;
}
