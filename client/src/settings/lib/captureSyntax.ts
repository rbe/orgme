import type { Language } from "../../core/lib/language.ts";

/** What the capture bar understands (`shared/src/journal/captureParser.ts`), with its meaning. */
export const CAPTURE_SYNTAX: Readonly<
  Record<Language, readonly (readonly [syntax: string, meaning: string])[]>
> = {
  de: [
    ["@Name", "Person erwähnen oder zuweisen"],
    ["#Name", "Projekt, Thema, Idee oder Plan"],
    ["!YYYY-MM-DD", "Frist setzen"],
    ["~YYYY-MM-DD", "Wiedervorlage setzen"],
    [
      "!+3 / !tom / !fri / !eow / !eom",
      "Kurzformen für Frist und Wiedervorlage (+n = in n Tagen). Was kein Datum ergibt, bleibt als Text stehen",
    ],
    [
      "!monatlich / !wöchentlich / !2w",
      "Aufgabe wiederholen (Zahl mit d, w, m oder y). Auch „jeden Monat“ oder „alle 2 Wochen“ am Anfang oder Ende des Textes",
    ],
    ["^high / ^medium / ^low", "Priorität setzen (Kurzform: ^h / ^m / ^l)"],
    ["%high / %medium / %low", "Komplexität setzen (Kurzform: %h / %m / %l)"],
    ["%(komplexität,priorität)", "Beides zusammen, z. B. %(low,high)"],
    ["- [ ] …", "Aufgabe erstellen"],
    ["event: …", "Termin erstellen (erscheint im Kalender)"],
    ["ki: …", "Text an den Assistenten geben, nichts speichern"],
  ],
  en: [
    ["@name", "Mention or assign a person"],
    ["#name", "Project, topic, idea, or plan"],
    ["!YYYY-MM-DD", "Set a deadline"],
    ["~YYYY-MM-DD", "Set a follow-up"],
    [
      "!+3 / !tom / !fri / !eow / !eom",
      "Short forms for a deadline and a follow-up (+n = in n days). Anything that gives no date stays as text",
    ],
    [
      "!monthly / !weekly / !2w",
      "Repeat a task (a number with d, w, m, or y). Also “every month” or “every 2 weeks” at the start or the end of the text",
    ],
    ["^high / ^medium / ^low", "Set the priority (short: ^h / ^m / ^l)"],
    ["%high / %medium / %low", "Set the complexity (short: %h / %m / %l)"],
    ["%(complexity,priority)", "Both together, for example %(low,high)"],
    ["- [ ] …", "Create a task"],
    ["event: …", "Create an event (shows in the calendar)"],
    ["ki: …", "Give the text to the assistant and store nothing"],
  ],
};
