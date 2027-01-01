import { useQuery } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useTexts } from "../core/lib/language.ts";
import { loadSession, SESSION_KEY } from "./session.ts";
import { SIGN_IN_TEXTS } from "./signInTexts.ts";

/** The way to the page of the login service, which signs out one browser or all. */
export function SignOutLink({ collapsed }: { collapsed: boolean }) {
  const t = useTexts(SIGN_IN_TEXTS);
  // SignInGate asks for the session, and this link only reads the answer.
  const { data } = useQuery({
    queryKey: SESSION_KEY,
    queryFn: loadSession,
    enabled: false,
  });
  if (!data?.login) return null;
  return (
    <a
      href={data.login.address}
      title={collapsed ? t("signOut") : undefined}
      aria-label={t("signOut")}
      className="ui-nav"
    >
      <LogOut size={16} aria-hidden="true" />
      <span className="shell-nav-label">{t("signOut")}</span>
    </a>
  );
}
