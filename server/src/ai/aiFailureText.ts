import type { AiFailure } from "./aiService.ts";

/**
 * What the owner reads for each failure of a request to the AI (ADR-0007
 * decision 2). The service sends no text of a provider, and nothing of an
 * error goes into these texts.
 */
export const AI_FAILURE_TEXT: Record<AiFailure, string> = {
  "not-started":
    "Der KI-Dienst antwortet nicht — er startet mit OrgMe über make run, wenn sein Image gebaut ist",
  "not-set-up":
    "Für OrgMe ist keine KI eingerichtet — bitte unter Einstellungen → KI-Einstellungen einrichten",
  "owner-action-missing":
    "Die Cloud-KI antwortet nur auf eine Anfrage, die du selbst startest",
  "rejected-key":
    "Der KI-Anbieter lehnt den Schlüssel ab — bitte in den KI-Einstellungen prüfen",
  "not-found":
    "Der KI-Anbieter kennt das Modell oder die Adresse nicht — bitte beides in den KI-Einstellungen prüfen",
  "rate-limited":
    "Zu viele Anfragen an den KI-Anbieter — bitte kurz warten und erneut versuchen",
  "provider-error":
    "Der KI-Anbieter meldet einen Fehler — bitte später erneut versuchen oder in den KI-Einstellungen ein anderes Modell wählen",
  unreachable:
    "Der KI-Anbieter ist nicht erreichbar — bitte prüfen, ob er läuft und ob die Adresse in den KI-Einstellungen stimmt",
  other:
    "Anfrage an die KI fehlgeschlagen — bitte KI-Einstellungen und Server-Log prüfen",
};
