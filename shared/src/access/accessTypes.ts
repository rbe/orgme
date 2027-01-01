/** The answer of `GET` and `POST /api/session` (ADR-0004 decision 12). */
export interface SessionState {
  signedIn: boolean;
  /** Only when a login service signs the browser in (rule 20 of rbe/orgme-contract). */
  login?: LoginServiceState;
}

export interface LoginServiceState {
  /** Its page for the browser, with the sign-out. */
  address: string;
  /** False while nobody can sign in, because the service does not answer. */
  answers: boolean;
}

/** The part of a sign-in link after the `#`, before the code. */
export const SIGN_IN_FRAGMENT = "sign-in=";
