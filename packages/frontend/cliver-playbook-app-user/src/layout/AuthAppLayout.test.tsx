import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeProvider } from "cliver-playbook-app-basic/theme/ThemeProvider.tsx";
import { createI18n } from "cliver-playbook-app-basic/i18n/createI18n.ts";

import { userTranslations } from "../locales/index.ts";
import { visibleNavItems } from "./AuthAppLayout.tsx";

createI18n(userTranslations);

/** The auth state the mocked `useAuth` reports; each test sets what it needs. */
let mockHasPerm: (code: string) => boolean = () => false;

vi.mock("cliver-playbook-app-user/components/auth/AuthContext.tsx", () => ({
  useAuth: () => ({
    status: "authenticated",
    user: {
      username: "alice",
      display_name: "Alice",
      role_codes: ["admin"],
      must_change_password: false,
    },
    hasPerm: (code: string) => mockHasPerm(code),
    logout: async () => {},
  }),
}));

async function renderLayout(
  props: { variant?: "topbar" | "sidebar"; brand?: ReactNode } = {},
  path = "/",
) {
  const { AuthAppLayout: Layout } = await import("./AuthAppLayout.tsx");
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            element={<Layout extraNavItems={[]} {...props} />}
          >
            <Route path="/" element={<div>Home page</div>} />
            <Route path="/users" element={<div>Users page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("visibleNavItems (group rule)", () => {
  const items = [
    {
      labelKey: "nav.administration",
      perm: null,
      children: [
        { to: "/users", labelKey: "nav.users", perm: "user:read" },
        { to: "/roles", labelKey: "nav.roles", perm: "role:read" },
      ],
    },
    { to: "/free", labelKey: "nav.free", perm: null },
  ];

  it("drops a perm-null group whose children are all filtered out", () => {
    expect(visibleNavItems(items, () => false)).toEqual([
      { to: "/free", labelKey: "nav.free", perm: null },
    ]);
  });

  it("keeps the group with only the children the viewer can see", () => {
    const visible = visibleNavItems(items, (code) => code === "user:read");
    expect(visible).toHaveLength(2);
    expect(visible[0].children).toEqual([
      { to: "/users", labelKey: "nav.users", perm: "user:read" },
    ]);
  });

  it("keeps a perm-null parent that has its own route, even with no visible children", () => {
    const withRoute = [
      {
        to: "/area",
        labelKey: "nav.area",
        perm: null,
        children: [{ to: "/area/x", labelKey: "nav.x", perm: "x:read" }],
      },
    ];
    const visible = visibleNavItems(withRoute, () => false);
    expect(visible).toHaveLength(1);
    expect(visible[0].to).toBe("/area");
  });
});

describe("AuthAppLayout", () => {
  beforeEach(() => {
    mockHasPerm = () => false;
  });

  it("renders the administration group for a viewer who can see one child", async () => {
    mockHasPerm = (code) => code === "user:read";
    await renderLayout();

    expect(screen.getByRole("button", { name: "Administration" })).toBeTruthy();
  });

  it("forwards variant to AppLayout (sidebar aside renders with the brand)", async () => {
    await renderLayout({ variant: "sidebar", brand: <span>Acme</span> });

    const aside = document.querySelector("aside");
    expect(aside).toBeTruthy();
    expect(aside?.textContent).toContain("Acme");
    expect(aside?.textContent).not.toContain("cliver-app");
  });

  it("forwards brand in topbar mode", async () => {
    await renderLayout({ brand: <span>Acme</span> });

    const header = document.querySelector("header");
    expect(header?.textContent).toContain("Acme");
    expect(header?.textContent).not.toContain("cliver-app");
  });
});
