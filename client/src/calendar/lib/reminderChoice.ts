import { useSyncExternalStore } from "react";

/**
 * Whether this browser shows the message of the day, and the day of the last
 * one. Both belong to one browser, as its permission does
 * (ADR-2027-01-01-z9a decision 3).
 */
const CHOICE_KEY = "orgme.reminders";
const LAST_DAY_KEY = "orgme.reminders.last-day";

const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // A browser may block the storage. Then there is no message.
    return null;
  }
}

/** Says whether the browser kept the value. */
function keep(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // Without storage, the message would come again at each look.
    return false;
  }
}

const isAllowed = () =>
  "Notification" in window && Notification.permission === "granted";

const isOn = () => read(CHOICE_KEY) === "on" && isAllowed();

function setChoice(choice: "on" | "off"): void {
  keep(CHOICE_KEY, choice);
  for (const listener of listeners) listener();
}

/** Why the browser shows no message. */
export type ReminderProblem = "refused" | "unsupported" | "notKept";

/**
 * Asks the browser for its permission and shows a first message, so the owner
 * sees whether it works. Answers what is in the way, or null.
 */
export async function turnRemindersOn(
  firstMessage: string,
): Promise<ReminderProblem | null> {
  if (!("Notification" in window)) return "unsupported";
  if ((await Notification.requestPermission()) !== "granted") return "refused";
  try {
    new Notification("OrgMe", { body: firstMessage });
  } catch {
    // Chrome on Android has the class and lets no page use it.
    return "unsupported";
  }
  setChoice("on");
  return isOn() ? null : "notKept";
}

export const turnRemindersOff = () => setChoice("off");

export const wasReminded = (day: string) => read(LAST_DAY_KEY) === day;

/** False when the browser cannot keep the day. */
export const rememberReminded = (day: string) => keep(LAST_DAY_KEY, day);

/** Another tab that changes the choice changes it here too. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const useRemindersOn = () => useSyncExternalStore(subscribe, isOn);
