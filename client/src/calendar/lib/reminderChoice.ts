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

/** Asks the browser for its permission. Answers what is in the way, or null. */
export async function turnRemindersOn(): Promise<ReminderProblem | null> {
  if (!("Notification" in window)) return "unsupported";
  if ((await Notification.requestPermission()) !== "granted") return "refused";
  // The message of the day may come again, so the owner sees that it works.
  keep(LAST_DAY_KEY, "");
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
