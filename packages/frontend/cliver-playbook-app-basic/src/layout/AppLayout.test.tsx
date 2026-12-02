import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { createI18n } from "../i18n/createI18n.ts";
import { ThemeProvider } from "../theme/ThemeProvider.tsx";
import { AppLayout, basicNavItems, type NavItem } from "./AppLayout.tsx";

// The layout reads every label through i18n and the switchers through the
// theme context; run the real instances so the tests assert on resolved copy
// and the composed chrome, not keys.
createI18n();

function renderAt(path: string, navItems?: NavItem[]) {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppLayout navItems={navItems} />}>
            <Route path="/" element={<div>Home page</div>} />
            <Route path="/a" element={<div>A page</div>} />
            <Route path="/a/deep" element={<div>Deep page</div>} />
            <Route path="/items" element={<div>Items page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

describe("AppLayout nav groups", () => {
  const grouped: NavItem[] = [
    { labelKey: "nav.test", children: [{ to: "/a", labelKey: "nav.a" }] },
  ];

  it("renders a parent without `to` as a trigger button, children in the dropdown", () => {
    renderAt("/", grouped);

    // The parent is a button, not a link.
    expect(screen.getByRole("button", { name: "nav.test" })).toBeTruthy();

    // Radix portals the submenu only once open. jsdom cannot deliver the
    // pointer sequence its trigger expects, so open it the keyboard way;
    // the children render as menu items inside the portal.
    const trigger = screen.getByRole("button", { name: "nav.test" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("menuitem", { name: "nav.a" })).toBeTruthy();
  });

  it("highlights the parent trigger when a child route is open", () => {
    renderAt("/a", grouped);

    const trigger = screen.getByRole("button", { name: "nav.test" });
    expect(trigger.className).toContain("text-foreground");
    expect(trigger.className).toContain("font-medium");
  });

  it("highlights the parent on a deep child route too", () => {
    renderAt("/a/deep", grouped);
    expect(screen.getByRole("button", { name: "nav.test" }).className).toContain(
      "text-foreground",
    );
  });

  it("skips an item with neither `to` nor `children`", () => {
    const malformed: NavItem[] = [
      { labelKey: "nav.test" },
      ...basicNavItems,
    ];
    expect(() => renderAt("/", malformed)).not.toThrow();
    // Only the two basic links render — the malformed entry is skipped.
    expect(screen.getByRole("link", { name: "Home" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Items" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "nav.test" })).toBeNull();
  });
});

describe("AppLayout default shape (0.3.1 pin)", () => {
  it("renders the same header: brand, flat links, switchers, outlet", () => {
    renderAt("/items");

    const header = document.querySelector("header");
    expect(header).toBeTruthy();
    expect(header?.className).toContain("sticky top-0");
    expect(header?.querySelector("div")?.className).toContain("h-14");
    expect(screen.getByText("cliver-app")).toBeTruthy(); // app.title
    expect(screen.getByRole("link", { name: "Home" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Items" })).toBeTruthy();
    expect(screen.getByText("Items page")).toBeTruthy(); // the outlet rendered
  });

  it("keeps a parent with `to` a link plus chevron button (unchanged behavior)", () => {
    const linked: NavItem[] = [
      { to: "/a", labelKey: "nav.test", children: [{ to: "/a/deep", labelKey: "nav.a" }] },
    ];
    renderAt("/", linked);

    expect(screen.getByRole("link", { name: "nav.test" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "nav.test" })).toBeTruthy();
  });
});
