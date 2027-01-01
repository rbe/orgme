/** The answer of `GET` and `POST /api/session` (ADR-0004 decision 12). */
export interface SessionState {
  signedIn: boolean;
}

/** The part of a sign-in link after the `#`, before the code. */
export const SIGN_IN_FRAGMENT = "sign-in=";
