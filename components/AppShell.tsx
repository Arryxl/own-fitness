"use client";

import clsx from "clsx";
import { ArrowRight, BarChart3, CalendarRange, CloudOff, Dumbbell, House, RefreshCw, Settings, Sparkles, UserCog, Utensils } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import { useOptionalData } from "@/components/providers/DataProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { isStaleWorkout } from "@/lib/workout";

/** The whole app in five places. `also` = screens reached from each one. */
const SECTIONS = [
  { href: "/", label: "Hoy", icon: House, also: ["/entrenar", "/actividad"] },
  { href: "/semana", label: "Plan", icon: CalendarRange, also: ["/planes", "/rutinas", "/ejercicios"] },
  { href: "/progreso", label: "Progreso", icon: BarChart3, also: ["/marcas"] },
  { href: "/nutricion", label: "Comida", icon: Utensils, also: [] },
  { href: "/coach", label: "Coach", icon: Sparkles, also: [] },
];

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

function isActive(pathname: string, s: { href: string; also?: string[] }) {
  return [s.href, ...(s.also ?? [])].some((h) => (h === "/" ? pathname === "/" : pathname === h || pathname.startsWith(h + "/")));
}

function SyncPill() {
  const online = useOnline();
  const data = useOptionalData();
  if (!online)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-3 py-1 text-xs font-semibold text-amber" role="status">
        <CloudOff className="size-3.5" /> Sin conexión · se guarda en el teléfono
      </span>
    );
  if (data?.hasPendingWrites)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary-strong" role="status">
        <RefreshCw className="size-3.5 animate-spin" /> Sincronizando…
      </span>
    );
  return null;
}

/** A workout in progress is one tap away from any screen. */
function ActiveWorkoutBar({ pathname }: { pathname: string }) {
  const active = useOptionalData()?.workouts.find((w) => w.status === "in_progress");
  if (!active || pathname === "/entrenar" || pathname === "/" || isStaleWorkout(active)) return null;
  return (
    <Link href="/entrenar" className="mx-auto mb-2 flex min-h-12 max-w-md items-center gap-3 rounded-2xl bg-primary px-4 text-sm font-semibold text-on-primary">
      <Dumbbell className="size-5 shrink-0" />
      <span className="flex-1 truncate">{active.sessionName}</span>
      Continuar <ArrowRight className="size-4 shrink-0" />
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { isAdmin } = useAuth();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-surface-strong focus:p-3">
        Saltar al contenido
      </a>

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 overflow-y-auto border-r border-line bg-surface p-3 lg:flex">
        <Link href="/" className="mb-4 flex items-center gap-2.5 px-2 py-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-on-primary">
            <Dumbbell className="size-5 -rotate-30" />
          </span>
          <span className="text-lg font-extrabold tracking-tight">IronLog</span>
        </Link>
        {SECTIONS.map((n) => (
          <SideLink key={n.href} {...n} active={isActive(pathname, n)} />
        ))}
        <div className="mt-auto space-y-1 pt-4">
          <div className="px-2 pb-2">
            <SyncPill />
          </div>
          <ActiveWorkoutBar pathname={pathname} />
          {isAdmin && <SideLink href="/admin" label="Administración" icon={UserCog} active={pathname === "/admin"} />}
          <SideLink href="/ajustes" label="Ajustes" icon={Settings} active={pathname === "/ajustes"} />
        </div>
      </aside>

      <div className="min-w-0">
        <div className="sticky top-0 z-30 flex justify-center px-4 pt-[max(0.5rem,env(safe-area-inset-top))] empty:hidden lg:hidden">
          <SyncPill />
        </div>
        <main id="main" className="pb-nav mx-auto w-full max-w-5xl px-4 pt-3 sm:px-6 lg:px-8 lg:pt-8">
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden">
        <div className="px-3">
          <ActiveWorkoutBar pathname={pathname} />
        </div>
        <nav aria-label="Principal" className="border-t border-line bg-surface-strong pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto grid max-w-md grid-cols-5">
            {SECTIONS.map((n) => {
              const active = isActive(pathname, n);
              const Icon = n.icon;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={clsx("flex min-h-15 flex-col items-center justify-center gap-1 text-xs font-semibold", active ? "text-primary" : "text-muted hover:text-ink")}
                >
                  <Icon className="size-6" strokeWidth={active ? 2.4 : 1.9} />
                  {n.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

function SideLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof House; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition",
        active ? "bg-primary-soft text-primary-strong" : "text-muted hover:bg-sunken hover:text-ink",
      )}
    >
      <Icon className="size-5 shrink-0" />
      {label}
    </Link>
  );
}

