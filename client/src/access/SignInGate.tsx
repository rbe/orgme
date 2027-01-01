import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, ErrorState } from "@rbe/orgme-ui";
import { LanguageButton } from "../core/components/LanguageButton.tsx";
import { useLanguage, useTexts } from "../core/lib/language.ts";
import { useTheme } from "../core/lib/useShellChoices.ts";
import { loadSession, loginAddress, SESSION_KEY } from "./session.ts";
import { SIGN_IN_TEXTS } from "./signInTexts.ts";
import { useCoveredApp } from "./useCoveredApp.ts";

/** The session, asked again when the owner pastes a sign-in link into this tab. */
function useSession() {
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession });
  const { refetch } = session;
  useEffect(() => {
    const askAgain = () => void refetch();
    window.addEventListener("hashchange", askAgain);
    return () => window.removeEventListener("hashchange", askAgain);
  }, [refetch]);
  return session;
}

/** Loads again, after a new sign-in, what failed without one. */
function useReloadAfterSignIn(signedOut: boolean): void {
  const client = useQueryClient();
  const wasSignedOut = useRef(false);
  useEffect(() => {
    if (wasSignedOut.current && !signedOut) {
      void client.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0],
      });
    }
    wasSignedOut.current = signedOut;
  }, [client, signedOut]);
}

function SignInHelp({ linkRefused }: { linkRefused: boolean }) {
  const t = useTexts(SIGN_IN_TEXTS);
  return (
    <>
      <h1>{t("title")}</h1>
      {linkRefused && <p role="alert">{t("refused")}</p>}
      <p>{t("hint")}</p>
      <pre>
        <code>make sign-in</code>
      </pre>
      <p>{t("development")}</p>
      <p>{t("stays")}</p>
    </>
  );
}

/** A login service signs the browser in, in a tab of its own, because OrgMe is open here. */
function LoginHelp({ answers }: { answers: boolean }) {
  const t = useTexts(SIGN_IN_TEXTS);
  return (
    <>
      <h1>{t("title")}</h1>
      {answers ? (
        <>
          <p>{t("loginHint")}</p>
          <p>
            <a href="/login" target="_blank" rel="noopener">
              {t("loginOpen")}
            </a>
          </p>
        </>
      ) : (
        <p role="alert">{t("loginSilent")}</p>
      )}
    </>
  );
}

/** Before OrgMe is open, nothing can be lost, so the page goes to the sign-in at once. */
function useGoToLogin(go: boolean): void {
  useEffect(() => {
    if (go) window.location.replace(loginAddress());
  }, [go]);
}

function SignInScreen({
  page,
  children,
}: {
  page: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const language = useLanguage();
  useTheme();
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return (
    <main ref={page} tabIndex={-1} className="sign-in design-view">
      <div className="sign-in-page">
        <div className="sign-in-language">
          <LanguageButton />
        </div>
        {children}
      </div>
    </main>
  );
}

/**
 * Shows OrgMe only to a signed-in browser (ADR-0004 decision 12). When the
 * sign-in ends later, the page lies above OrgMe, which stays mounted, so a text
 * that is not saved yet is still there after the next sign-in.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const t = useTexts(SIGN_IN_TEXTS);
  const { data, isError, refetch } = useSession();
  const [opened, setOpened] = useState(false);
  if (data?.signedIn && !opened) setOpened(true);
  const signedOut = data !== undefined && !data.signedIn;
  const page = useCoveredApp(opened && signedOut);
  useReloadAfterSignIn(signedOut);
  const checkAgain = () => void refetch();
  const login = data?.login;
  useGoToLogin(!opened && signedOut && login?.answers === true);

  return (
    <>
      {opened && (
        <div className="sign-in-app" inert={signedOut}>
          {children}
        </div>
      )}
      {!data?.signedIn && (
        <SignInScreen page={page}>
          {signedOut && login && <LoginHelp answers={login.answers} />}
          {signedOut && !login && <SignInHelp linkRefused={data.linkRefused} />}
          {isError ? (
            <ErrorState retryLabel={t("checkAgain")} onRetry={checkAgain}>
              {t("unreachable")}
            </ErrorState>
          ) : signedOut ? (
            <Btn variant="secondary" onClick={checkAgain}>
              {t("checkAgain")}
            </Btn>
          ) : (
            <p role="status">{t("loading")}</p>
          )}
        </SignInScreen>
      )}
    </>
  );
}
