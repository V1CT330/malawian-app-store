import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  Gamepad2,
  LayoutGrid,
  Search,
  User,
} from "lucide-react";
import { type ReactNode } from "react";

import logo from "@/assets/logo-mark.png";
import { GeminiIcon } from "@/components/GeminiIcon";
import { useMode, useUnreadCount } from "@/hooks/useSession";
import { SOCIAL_LINKS } from "@/lib/store";
import { cn } from "@/lib/utils";

const USER_NAV = [
  { to: "/", label: "Apps", icon: Gamepad2 },
  { to: "/library", label: "Library", icon: LayoutGrid },

  { to: "/notifications", label: "Alerts", icon: Bell },
  { to: "/settings", label: "Account", icon: User },
] as const;


export function AppShell({
  children,
  search,
  onSearchChange,
}: {
  children: ReactNode;
  search?: string;
  onSearchChange?: (value: string) => void;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const mode = useMode();
  const unread = useUnreadCount("user");
  const isSettingsPage = pathname === "/settings" || pathname.startsWith("/settings/");
  const isUserSettingsPage = isSettingsPage && mode !== "developer";
  const hideGlobalHeader = mode === "developer" || isSettingsPage || pathname.startsWith("/console") || pathname === "/notifications" || pathname.startsWith("/developers/") || pathname.startsWith("/apps/");
  // Search belongs exclusively to the public App Store home, never Library or Developer Mode.
  const showGlobalSearch = pathname === "/" && mode !== "developer";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header
        className={cn("sticky top-0 z-30 bg-background px-3 pb-2 pt-3", hideGlobalHeader && "hidden")}
        style={{ paddingTop: "calc(0.75rem + env(safe-area-inset-top))" }}
      >
        <div className="mx-auto w-full max-w-5xl">
          <div className={cn("flex items-center gap-3", showGlobalSearch ? "rounded-full bg-secondary px-3 py-2 shadow-soft" : "py-1")}>
            <Link to="/" aria-label="Malawian App Store home" className="shrink-0">
              <img
                src={logo}
                alt="Malawian App Store logo"
                width={28}
                height={28}
                className="h-7 w-7"
              />
            </Link>
            {showGlobalSearch && (
              <>
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  type="search"
                  value={search ?? ""}
                  maxLength={120}
                  autoComplete="off"
                  enterKeyHint="search"
                  onChange={(e) =>
                    onSearchChange
                      ? onSearchChange(e.target.value)
                      : navigate({ to: "/", search: { q: e.target.value } })
                  }
                  onFocus={() => {
                    if (!onSearchChange) navigate({ to: "/", search: { q: "" } });
                  }}
                  placeholder="Search apps & websites"
                  aria-label="Search apps and websites"
                  className="min-w-0 min-h-10 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
                />
              </>
            )}
          </div>
        </div>
      </header>

      <main
        className="mas-mobile-main mx-auto w-full max-w-5xl flex-1 px-3 pb-28 sm:pb-12"
        style={{ paddingTop: isUserSettingsPage ? "calc(0.5rem + env(safe-area-inset-top))" : undefined }}
      >
        {children}
      </main>

      <footer className="border-t border-border px-4 py-8 pb-28 sm:pb-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 text-sm text-muted-foreground">
          <p className="flex items-center gap-2 font-display font-semibold text-foreground">
            {pathname !== "/notifications" && <img src={logo} alt="" width={20} height={20} loading="lazy" className="h-5 w-5" />}
            Malawian App Store
          </p>
          <p>Discover and publish apps and websites built in Malawi.</p>
          <div className="flex flex-wrap gap-4">
            {SOCIAL_LINKS.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noreferrer noopener"
                className="hover:text-primary"
              >
                {s.label}
              </a>
            ))}
          </div>
          <nav aria-label="Legal policies" className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
            <a href="/legal/terms-of-service" className="hover:text-primary">Terms of Service</a>
            <a href="/legal/privacy-notice" className="hover:text-primary">Privacy Notice</a>
            <a href="/legal/acceptable-use" className="hover:text-primary">Acceptable Use</a>
            <a href="/legal/copyright-takedown" className="hover:text-primary">Copyright &amp; Takedown</a>
            <a href="/legal/refund-policy" className="hover:text-primary">Refund Policy</a>
            <a href="/legal/developer-agreement" className="hover:text-primary">Developer Agreement</a>
          </nav>
        </div>
      </footer>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 w-full bg-background/95 backdrop-blur"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Primary navigation"
      >
        <div className="mx-auto flex max-w-5xl items-stretch">
          {USER_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className="flex min-h-14 flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium no-underline hover:no-underline"
              >
                <span
                  className="relative flex h-7 w-16 items-center justify-center rounded-full transition-colors"
                  style={active
                    ? { backgroundColor: "#D2E3FC", color: "#1A73E8" }
                    : { backgroundColor: "transparent", color: "#5F6368" }}
                >
                  <Icon className="h-5 w-5" />
                  {item.to === "/notifications" && unread > 0 && (
                    <span className="absolute right-3 top-0 h-2 w-2 rounded-full bg-destructive" />
                  )}
                </span>
                <span className="text-muted-foreground">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
