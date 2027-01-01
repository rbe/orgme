import type { Texts } from "../../core/lib/language.ts";

/** The texts of the message of the day and of its switch. */
const DE = {
  message: "Heute offen: {count}",
  more: "und {count} weitere",
  reminders: "Erinnerungen",
  daily: "Tägliche Meldung des Browsers",
  dailyHint:
    "Ab 8 Uhr zeigt dieser Browser einmal am Tag, was überfällig oder heute fällig ist und welche Wiedervorlagen anstehen. OrgMe muss dafür in einem Tab offen sein. Die Meldung zeigt die ersten drei Texte. Nichts verlässt diesen Computer.",
  refused:
    "Der Browser lässt keine Meldungen von OrgMe zu. Erlaube sie in den Einstellungen des Browsers für diese Seite.",
};

export const REMINDER_TEXTS: Texts<keyof typeof DE> = {
  de: DE,
  en: {
    message: "Open today: {count}",
    more: "and {count} more",
    reminders: "Reminders",
    daily: "Daily message of the browser",
    dailyHint:
      "From 8:00, this browser shows once a day what is overdue or due today, and which follow-ups are due. OrgMe must be open in a tab for it. The message shows the first three texts. Nothing leaves this computer.",
    refused:
      "The browser does not allow messages from OrgMe. Allow them for this page in the settings of the browser.",
  },
};
