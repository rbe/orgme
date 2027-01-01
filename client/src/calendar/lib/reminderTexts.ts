import type { Texts } from "../../core/lib/language.ts";

/** The texts of the message of the day and of its switch. */
const DE = {
  message: "Heute offen: {count}",
  more: "und {count} weitere",
  reminders: "Erinnerungen",
  daily: "Tägliche Meldung des Browsers",
  dailyHint:
    "Ab 8 Uhr zeigt dieser Browser einmal am Tag, was überfällig oder heute fällig ist und welche Wiedervorlagen anstehen. OrgMe muss dafür in einem Tab offen sein. Die Meldung zeigt die ersten drei Texte, auch auf dem Sperrbildschirm, wenn dein System Meldungen dort zeigt. Dein System kann sie in seiner Mitteilungsliste behalten. OrgMe sendet dafür nichts an einen anderen Computer.",
  first: "Die tägliche Meldung ist eingeschaltet.",
  shown:
    "Der Browser hat eine erste Meldung gezeigt. Wenn du keine siehst, erlaube dem Browser Mitteilungen in den Einstellungen deines Systems.",
  refused:
    "Der Browser lässt keine Meldungen von OrgMe zu. Erlaube sie in den Einstellungen des Browsers für diese Seite.",
  unsupported: "Dieser Browser kann keine Meldungen zeigen.",
  notKept:
    "Der Browser speichert nichts für OrgMe. Erlaube das Speichern von Websitedaten für diese Seite.",
};

export const REMINDER_TEXTS: Texts<keyof typeof DE> = {
  de: DE,
  en: {
    message: "Open today: {count}",
    more: "and {count} more",
    reminders: "Reminders",
    daily: "Daily message of the browser",
    dailyHint:
      "From 8:00, this browser shows once a day what is overdue or due today, and which follow-ups are due. OrgMe must be open in a tab for it. The message shows the first three texts, also on the lock screen if your system shows messages there. Your system can keep it in its list of messages. OrgMe sends nothing to another computer for it.",
    first: "The daily message is on.",
    shown:
      "The browser showed a first message. If you see none, allow notifications of the browser in the settings of your system.",
    refused:
      "The browser does not allow messages from OrgMe. Allow them for this page in the settings of the browser.",
    unsupported: "This browser cannot show messages.",
    notKept:
      "The browser stores nothing for OrgMe. Allow it to store website data for this page.",
  },
};
