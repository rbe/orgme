import type { Texts } from "../../core/lib/language.ts";

/** The server sends `detail` and `startHint` in German only (ADR-0004 decision 4). */
const DE = {
  hits: "Treffer in Subsystemen",
  searchProblem: "Suche in {name}: {detail}",
  records: "Aus Subsystemen",
  started: "Gestartet",
  "not-started": "Nicht gestartet",
  error: "Fehler",
  running:
    "Version {version}. Die Seiten dieses Subsystems erscheinen hier, sobald sein UI-Paket eingebunden ist.",
  loading: "Der Zustand wird geladen.",
  failed: "Der Zustand der Subsysteme ist nicht lesbar: {detail}",
  notListed:
    "Dieses Subsystem steht nicht in der Datei subsystems.json im Datenordner.",
  checkAgain: "Erneut prüfen",
};

export const SUBSYSTEM_TEXTS: Texts<keyof typeof DE> = {
  de: DE,
  en: {
    hits: "Hits in subsystems",
    searchProblem: "Search in {name}: {detail}",
    records: "From subsystems",
    started: "Started",
    "not-started": "Not started",
    error: "Error",
    running:
      "Version {version}. The pages of this subsystem show here when OrgMe has its UI package.",
    loading: "Loading the state.",
    failed: "The state of the subsystems did not load: {detail}",
    notListed:
      "The file subsystems.json in the data folder does not list this subsystem.",
    checkAgain: "Check again",
  },
};
