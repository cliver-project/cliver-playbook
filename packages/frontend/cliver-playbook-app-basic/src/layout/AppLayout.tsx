import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { ChevronDownIcon } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "cliver-playbook-app-basic/components/ui/dropdown-menu.tsx";
import { LanguageSwitcher } from "cliver-playbook-app-basic/i18n/LanguageSwitcher.tsx";
import { ErrorBoundary } from "cliver-playbook-app-basic/layout/ErrorBoundary.tsx";
import { ThemeToggle } from "cliver-playbook-app-basic/theme/ThemeToggle.tsx";

/** One header navigation entry: a route and the i18n key of its label. */
export interface NavItem {
  /**
   * Route this entry links to. Optional for a pure group: a parent with
   * ``children`` and no ``to`` renders as a chevron-only dropdown trigger —
   * how a composed app groups another package's entries under one area
   * without inventing a route for the group itself. An item with neither
   * ``to`` nor ``children`` is skipped (never crashes on malformed data).
   */
  to?: string;
  labelKey: string;
  /**
   * Match the route exactly. Needed for "/" — a prefix match would keep the
   * home entry highlighted on every page.
   */
  end?: boolean;
  /**
   * Optional second-level entries. The parent stays a link to ``to``; a
   * chevron beside it opens the submenu. This is how a package with many
   * pages keeps the header from crowding — one entry per area, pages
   * underneath.
   */
  children?: NavItem[];
}

/** This package's pages — the navigation of a basic-only app. */
export const basicNavItems: NavItem[] = [
  { to: "/", labelKey: "nav.home", end: true },
  { to: "/items", labelKey: "nav.items" },
];

export interface AppLayoutProps {
  /** Header entries; defaults to this package's pages. */
  navItems?: NavItem[];
  /**
   * Extra controls rendered beside the language and theme switchers — where a
   * composing package puts its account menu (it knows its own auth state; this
   * layout deliberately knows nothing about permissions).
   */
  headerExtra?: ReactNode;
  /**
   * The chrome shape: a sticky header (the default, and the only shape before
   * this prop existed) or a fixed left column. Two shapes are the ceiling —
   * anything a project needs beyond them is a project-owned layout route.
   */
  variant?: "topbar" | "sidebar";
  /**
   * Replaces the default text mark (the app title). Consumer-owned markup: a
   * logo, a wordmark, a link home. The package holds no brand values.
   */
  brand?: ReactNode;
}

/**
 * Application chrome: brand + navigation on a sticky header, language and
 * theme controls (plus anything the app adds) on the right, routed content in
 * the outlet.
 *
 * An entry with ``children`` renders as a link plus a chevron dropdown: the
 * label keeps its own route, the submenu holds the second-level pages, and
 * the parent reads as active whenever any child route is open.
 *
 * The outlet is wrapped in an `ErrorBoundary`, so a render or lazy-chunk
 * failure below the layout shows the recoverable error panel instead of a
 * blank page. The boundary resets when the pathname changes: navigating away
 * from a crashed page is enough to recover. Errors thrown by the layout's own
 * header are outside that boundary by design.
 *
 * Used as the app's single layout route, so a composing app passes the header
 * entries of every package it includes:
 *
 *     { element: <AppLayout navItems={[...basicNavItems, ...userNavItems]} />,
 *       children: [...basicRoutes, ...userRoutes] }
 */
export function AppLayout({
  navItems = basicNavItems,
  headerExtra,
  variant = "topbar",
  brand,
}: AppLayoutProps) {
  const { t } = useTranslation();
  const location = useLocation();

  const linkClass = (isActive: boolean) =>
    isActive ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground";

  /** The area is active when its own route is open, or any child's is. */
  const groupActive = (item: NavItem) => {
    if (item.to) {
      return (
        location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
      );
    }
    return (item.children ?? []).some(
      (child) =>
        child.to !== undefined &&
        (location.pathname === child.to || location.pathname.startsWith(`${child.to}/`)),
    );
  };

  /** The app's mark: the consumer's `brand` or the default title text. */
  const brandMark = brand ?? (
    <span className="text-base font-semibold tracking-tight">{t("app.title")}</span>
  );

  const outlet = (
    <ErrorBoundary resetKey={location.pathname}>
      <Outlet />
    </ErrorBoundary>
  );

  if (variant === "sidebar") {
    const entryClass = (isActive: boolean) =>
      `block rounded-md px-2 py-1.5 hover:bg-accent ${linkClass(isActive)}`;

    return (
      <div className="flex min-h-svh">
        <aside className="bg-background flex w-60 shrink-0 flex-col gap-4 border-r px-3 py-4">
          <div className="px-2">{brandMark}</div>
          <nav className="flex flex-col gap-0.5 text-sm">
            {navItems.flatMap((item) => {
              const hasChildren = (item.children?.length ?? 0) > 0;
              if (!item.to && !hasChildren) return [];

              const entries = [];
              if (item.to) {
                entries.push(
                  <NavLink
                    key={`parent-${item.to}`}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => entryClass(isActive)}
                  >
                    {t(item.labelKey)}
                  </NavLink>,
                );
              } else {
                // A dropdown-only group in the sidebar is a plain label —
                // the children below it are always visible.
                entries.push(
                  <p key={`label-${item.labelKey}`} className="text-muted-foreground px-2 py-1.5">
                    {t(item.labelKey)}
                  </p>,
                );
              }
              for (const child of item.children ?? []) {
                if (!child.to) continue;
                entries.push(
                  <NavLink
                    key={`child-${child.to}`}
                    to={child.to}
                    end={child.end}
                    className={({ isActive }) => `pl-8 ${entryClass(isActive)}`}
                  >
                    {t(child.labelKey)}
                  </NavLink>,
                );
              }
              return entries;
            })}
          </nav>
          <div className="mt-auto flex items-center gap-1 px-1">
            <LanguageSwitcher />
            <ThemeToggle />
            {headerExtra}
          </div>
        </aside>
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-6xl px-4 py-8">{outlet}</div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-svh">
      <header className="bg-background/80 sticky top-0 z-20 border-b backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          {brandMark}
          <nav className="flex items-center gap-4 text-sm">
            {navItems.flatMap((item) => {
              const hasChildren = (item.children?.length ?? 0) > 0;
              // Runtime guard: skip an entry that goes nowhere and opens
              // nothing — malformed consumer data must not crash the shell.
              if (!item.to && !hasChildren) return [];

              /** The submenu items: links to the children that have routes. */
              const childLinks = (item.children ?? []).flatMap((child) =>
                child.to ? (
                  <DropdownMenuItem key={child.to} asChild>
                    <NavLink
                      to={child.to}
                      end={child.end}
                      className={({ isActive }) =>
                        isActive ? "text-foreground font-medium" : "text-muted-foreground"
                      }
                    >
                      {t(child.labelKey)}
                    </NavLink>
                  </DropdownMenuItem>
                ) : (
                  []
                ),
              );

              if (!hasChildren) {
                const to = item.to!;
                return [
                  <NavLink
                    key={to}
                    to={to}
                    end={item.end}
                    className={({ isActive }) => linkClass(isActive)}
                  >
                    {t(item.labelKey)}
                  </NavLink>,
                ];
              }
              if (!item.to) {
                // A dropdown-only group: one trigger button, no parent link.
                return [
                  <DropdownMenu key={item.labelKey}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t(item.labelKey)}
                        className={linkClass(groupActive(item))}
                      >
                        {t(item.labelKey)}
                        <ChevronDownIcon className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">{childLinks}</DropdownMenuContent>
                  </DropdownMenu>,
                ];
              }
              const parentTo = item.to;
              return [
                <div key={parentTo} className="flex items-center gap-0.5">
                  <NavLink
                    to={parentTo}
                    end={item.end}
                    className={({ isActive }) => linkClass(isActive)}
                  >
                    {t(item.labelKey)}
                  </NavLink>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t(item.labelKey)}
                        className={linkClass(
                          location.pathname === parentTo ||
                            location.pathname.startsWith(`${parentTo}/`),
                        )}
                      >
                        <ChevronDownIcon className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">{childLinks}</DropdownMenuContent>
                  </DropdownMenu>
                </div>,
              ];
            })}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
            {headerExtra}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{outlet}</main>
    </div>
  );
}

export default AppLayout;
