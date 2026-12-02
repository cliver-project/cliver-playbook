import { AxiosError } from "axios";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "cliver-playbook-app-basic/api/client.ts";

import { AuthProvider } from "./AuthContext.tsx";
import { installAuthClient, setStoredToken } from "../../auth/session.ts";
import { AuthShell } from "./AuthShell.tsx";

/**
 * Tests for the registration seams: the AuthShell footer slot, the login
 * page's register link, and the auth-page allow-list that keeps a 401 from
 * a project's own registration flow from hijacking the page.
 *
 * i18n runs against the real bundles (the pages read `auth.*` and
 * `app.title` through useTranslation), so initialize the same instance the
 * app uses.
 */
import { createI18n } from "cliver-playbook-app-basic/i18n/createI18n.ts";
import { userTranslations } from "../../locales/index.ts";

// createI18n merges the basic bundle itself; only the user bundle is passed.
createI18n(userTranslations);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

function shellRender(node: React.ReactNode) {
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter>{node}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("AuthShell footer slot", () => {
  it("renders the footer below the form card", () => {
    shellRender(
      <AuthShell title="Sign in" subtitle="Use your credentials">
        <p>Form body</p>
        <footer data-testid="auth-footer">Create account</footer>
      </AuthShell>,
    );

    expect(screen.getByText("Form body")).toBeTruthy();
    expect(screen.getByTestId("auth-footer")).toBeTruthy();
    const card = screen.getByText("Sign in").closest("div.rounded-xl");
    if (!card) throw new Error("form card not found");
    const footer = screen.getByTestId("auth-footer");
    // The footer sits after the card in the column.
    expect(card.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("LoginPage registerHref", () => {
  it("renders a create-account link when registerHref is set", async () => {
    const LoginPage = (await import("../../pages/LoginPage.tsx")).default;
    shellRender(<LoginPage registerHref="/register" />);

    const link = await screen.findByRole("link", { name: "Create account" });
    expect(link.getAttribute("href")).toBe("/register");
  });

  it("renders no link by default", async () => {
    const LoginPage = (await import("../../pages/LoginPage.tsx")).default;
    shellRender(<LoginPage />);

    expect(screen.getByRole("button")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
  });
});

/**
 * Drive the response interceptor exactly as axios would: a rejected request
 * with this status reaches the handler's `rejected` hook with an AxiosError
 * whose `.response` is set. jsdom blocks real network and axios strips
 * `.response` from adapter-thrown errors, so the handler is invoked directly
 * with the object shape axios itself builds for an HTTP error response.
 */
async function driveRejected(status: number): Promise<unknown> {
  const handlers = (
    api.interceptors.response as unknown as {
      handlers: Array<{ rejected?: (error: unknown) => Promise<unknown> }>;
    }
  ).handlers;
  const handler = handlers[handlers.length - 1]?.rejected;
  if (!handler) throw new Error("no response interceptor installed");
  const error = new AxiosError(
    `Request failed with status code ${status}`,
    String(status),
    undefined,
    undefined,
    { status, data: {}, statusText: "", headers: {}, config: {} } as never,
  );
  return handler(error).catch(() => error);
}

describe("installAuthClient extraAuthPaths", () => {
  const assignSpy = vi.fn();
  const originalLocation = window.location;

  beforeEach(() => {
    // jsdom's location is read-only; replace the whole object with a stub
    // whose assign is observable.
    vi.stubGlobal(
      "location",
      Object.assign(Object.create(null), originalLocation, {
        assign: assignSpy,
        href: "http://localhost/",
      }),
    );
    setStoredToken("test-token");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    assignSpy.mockClear();
    setStoredToken(null);
    vi.restoreAllMocks();
  });

  it("does not redirect a 401 from a registered extra auth path", async () => {
    installAuthClient({ extraAuthPaths: ["/register"] });
    (window as unknown as { location: { pathname: string } }).location.pathname = "/register";

    await driveRejected(401);

    expect(assignSpy).not.toHaveBeenCalled();
  });

  it("still suppresses redirect on the built-in login path", async () => {
    installAuthClient();
    (window as unknown as { location: { pathname: string } }).location.pathname = "/login";

    await driveRejected(401);

    expect(assignSpy).not.toHaveBeenCalled();
  });

  it("redirects a 401 from a non-auth path to /login", async () => {
    installAuthClient({ extraAuthPaths: ["/register"] });
    (window as unknown as { location: { pathname: string } }).location.pathname = "/onboarding";

    await driveRejected(401);

    // /onboarding is not an auth path — the 401 must hard-redirect to /login.
    expect(assignSpy).toHaveBeenCalledWith("/login");
  });
});
