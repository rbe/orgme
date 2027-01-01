import type { Texts } from "../core/lib/language.ts";

/** The texts of the sign-in page. */
const DE = {
  title: "Bei OrgMe anmelden",
  refused: "Der Anmelde-Link ist abgelaufen oder ungültig.",
  hint: "Öffne den Anmelde-Link, den „make run“ im Terminal zeigt. Er gilt 10 Minuten. Einen neuen Link zeigt dieser Befehl im Ordner von OrgMe:",
  development:
    "Läuft OrgMe mit „make dev“, dann starte es neu. Es zeigt den Link am Anfang.",
  stays: "Dieser Browser bleibt danach angemeldet.",
  checkAgain: "Erneut prüfen",
  loading: "OrgMe wird geladen…",
  unreachable: "OrgMe antwortet nicht. Läuft „make run“?",
};

export type SignInText = keyof typeof DE;

export const SIGN_IN_TEXTS: Texts<SignInText> = {
  de: DE,
  en: {
    title: "Sign in to OrgMe",
    refused: "The sign-in link has expired or is not valid.",
    hint: "Open the sign-in link that “make run” shows in the terminal. It is valid for 10 minutes. This command in the folder of OrgMe shows a new link:",
    development:
      "If OrgMe runs with “make dev”, start it again. It shows the link at its start.",
    stays: "This browser then stays signed in.",
    checkAgain: "Check again",
    loading: "Loading OrgMe…",
    unreachable: "OrgMe does not answer. Is “make run” running?",
  },
};
