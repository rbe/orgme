import type { Texts } from "../../core/lib/language.ts";

const DE = {
  title: "Notizen",
  sub: "Nach Themen, neueste zuerst",
  loading: "Die Notizen werden geladen.",
  failed: "Die Notizen konnten nicht geladen werden.",
  reload: "Neu laden",
  empty: "Noch keine Notizen. Erfasse eine mit dem Eingabefeld unten.",
  noTopic: "Ohne Thema",
  expand: "Notiz vom {date} ausklappen",
  collapse: "Notiz vom {date} einklappen",
  edit: "Bearbeiten",
  agent: "Agent",
  textMissing: "Noch nicht gespeichert: Die Notiz braucht einen Text.",
  changedMeanwhile:
    "Die Notiz wurde inzwischen geändert. Kopiere deinen Text, schließe die Notiz und öffne sie erneut.",
};

export const NOTE_TEXTS: Texts<keyof typeof DE> = {
  de: DE,
  en: {
    title: "Notes",
    sub: "By topic, newest first",
    loading: "Loading the notes.",
    failed: "The notes did not load.",
    reload: "Load again",
    empty: "No notes yet. Capture one with the input field at the bottom.",
    noTopic: "Without a topic",
    expand: "Expand the note of {date}",
    collapse: "Collapse the note of {date}",
    edit: "Edit",
    agent: "Agent",
    textMissing: "Not saved yet: the note needs a text.",
    changedMeanwhile:
      "The note changed in the meantime. Copy your text, close the note, and open it again.",
  },
};
