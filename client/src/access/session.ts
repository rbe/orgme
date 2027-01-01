import {
  SIGN_IN_FRAGMENT,
  type SessionState,
} from "../../../shared/src/access/accessTypes.ts";

export const SESSION_KEY = ["session"] as const;

const SESSION_URL = "/api/session";

export interface Session extends SessionState {
  /** The page was opened with a sign-in link that OrgMe refused. */
  linkRefused: boolean;
}

function codeOfAddress(): string | null {
  const fragment = window.location.hash.slice(1);
  return fragment.startsWith(SIGN_IN_FRAGMENT)
    ? fragment.slice(SIGN_IN_FRAGMENT.length)
    : null;
}

/** Takes the code out of the address, so no bookmark or history keeps it. */
function clearCode(): void {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", pathname + search);
}

/** Whether the code of a sign-in link was accepted. */
async function sendCode(code: string): Promise<boolean> {
  const answer = await fetch(SESSION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (answer.status >= 500) throw new Error(`HTTP ${answer.status}`);
  return answer.ok;
}

async function askState(): Promise<SessionState> {
  const answer = await fetch(SESSION_URL);
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  return (await answer.json()) as SessionState;
}

/**
 * Signs in with the code of the address, if there is one. A refused link does
 * not sign out a browser that is signed in already (ADR-0004 decision 12).
 */
export async function loadSession(): Promise<Session> {
  const code = codeOfAddress();
  if (code === null) {
    return { ...(await askState()), linkRefused: false };
  }
  const accepted = await sendCode(code);
  clearCode();
  if (accepted) return { signedIn: true, linkRefused: false };
  const state = await askState();
  return { ...state, linkRefused: !state.signedIn };
}

/** The address that signs this browser in and comes back to the page that is open. */
export function loginAddress(): string {
  const { pathname, search } = window.location;
  return `/login?${new URLSearchParams({ to: pathname + search }).toString()}`;
}
