import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useAuth } from "cliver-playbook-app-user/components/auth/AuthContext.tsx";
import { AuthShell } from "cliver-playbook-app-user/components/auth/AuthShell.tsx";
import { ProviderIcon, providerLabel } from "cliver-playbook-app-user/components/auth/ProviderBrand.tsx";
import { Button } from "cliver-playbook-app-basic/components/ui/button.tsx";
import { Input } from "cliver-playbook-app-basic/components/ui/input.tsx";
import { Label } from "cliver-playbook-app-basic/components/ui/label.tsx";
import { apiErrorMessage } from "cliver-playbook-app-basic/api/client.ts";
import { listOAuthProviders, oauthLoginUrl } from "cliver-playbook-app-user/api/auth.ts";

/**
 * Password session login, plus SSO buttons for every configured OIDC
 * provider. The provider list is fetched live: when no provider is configured
 * the SSO section does not render at all.
 *
 * `registerHref` is the seam for a project with its own registration page:
 * when set, a "Create account" link to it renders in the shell's footer —
 * the flow itself (invites, verification, copy) stays with the project.
 *
 * After login the router decides the destination: users the server flagged
 * must_change_password go straight to the gate page, everyone else continues
 * to the page that originally linked here (or home).
 */
export default function LoginPage({ registerHref }: { registerHref?: string }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const providers = useQuery({
    queryKey: ["oauthProviders"],
    queryFn: listOAuthProviders,
    // An unreachable backend here must not wedge the form.
    retry: false,
    staleTime: 5 * 60_000,
  });

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const user = await login(username, password);
      navigate(user.must_change_password ? "/change-password" : from, { replace: true });
    } catch (error) {
      toast.error(apiErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthShell
      title={t("auth.loginTitle")}
      subtitle={t("auth.loginSubtitle")}
      footer={
        registerHref ? (
          <Link to={registerHref} className="text-primary hover:underline">
            {t("auth.createAccount")}
          </Link>
        ) : undefined
      }
    >
      <form onSubmit={handleSubmit} className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="username">{t("auth.username")}</Label>
          <Input
            id="username"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoFocus
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">{t("auth.password")}</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? t("common.pending") : t("auth.signIn")}
        </Button>
      </form>

      {providers.data && providers.data.length > 0 ? (
        <>
          <div className="my-6 flex items-center gap-3">
            <div className="bg-border h-px flex-1" />
            <span className="text-muted-foreground text-xs">{t("auth.orContinueWith")}</span>
            <div className="bg-border h-px flex-1" />
          </div>
          <div className="grid gap-2">
            {providers.data.map((provider) => {
              const label = providerLabel(provider, language);
              return (
                <Button
                  key={provider.key}
                  type="button"
                  variant="outline"
                  className="justify-start"
                  // Full tab navigation: OIDC is a redirect dance across origins.
                  onClick={() => window.location.assign(oauthLoginUrl(provider.key))}
                >
                  <ProviderIcon provider={provider} label={label} />
                  {t("auth.ssoWith", { provider: label })}
                </Button>
              );
            })}
          </div>
        </>
      ) : null}
    </AuthShell>
  );
}
