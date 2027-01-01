import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useTexts, type Translate } from "../../core/lib/language.ts";
import type { Entry } from "../../core/lib/api.ts";
import { stripMarkdown } from "../../journal/lib/plainText.ts";
import { todayStr } from "../../../../shared/src/journal/journalDates.ts";
import { readDueEntries } from "./dueToday.ts";
import {
  rememberReminded,
  useRemindersOn,
  wasReminded,
} from "./reminderChoice.ts";
import { REMINDER_TEXTS } from "./reminderTexts.ts";

const LOOK_MS = 60_000;
const FIRST_HOUR = 8;
const SHOWN_TEXTS = 3;
const TEXT_LENGTH = 80;

type Translator = Translate<keyof (typeof REMINDER_TEXTS)["de"]>;

function shortText(entry: Entry): string {
  const text = stripMarkdown(entry.content);
  return text.length > TEXT_LENGTH ? `${text.slice(0, TEXT_LENGTH)}…` : text;
}

function messageBody(entries: Entry[], t: Translator): string {
  const lines = entries.slice(0, SHOWN_TEXTS).map(shortText);
  const rest = entries.length - lines.length;
  return (rest > 0 ? [...lines, t("more", { count: rest })] : lines).join("\n");
}

function showMessage(entries: Entry[], t: Translator, onClick: () => void) {
  const message = new Notification(t("message", { count: entries.length }), {
    body: messageBody(entries, t),
    // Two tabs that look at the same moment show one message.
    tag: "orgme-day",
  });
  message.onclick = () => {
    window.focus();
    onClick();
    message.close();
  };
}

/** Shows the message of the day once, from 8:00 on (ADR-2027-01-01-z9a decision 2). */
export function useDailyReminder() {
  const on = useRemindersOn();
  const t = useTexts(REMINDER_TEXTS);
  const navigate = useNavigate();
  // Another page starts the effect again, and the row of failures goes on.
  const hasFailed = useRef(false);

  useEffect(() => {
    if (!on) return;

    async function look() {
      const today = todayStr();
      if (new Date().getHours() < FIRST_HOUR || wasReminded(today)) return;
      // Without storage, the message would come again at each look.
      if (!rememberReminded("")) throw new DOMException("", "StorageError");
      const due = await readDueEntries(today);
      // Another look can have shown the message while this one read.
      if (wasReminded(today)) return;
      rememberReminded(today);
      const entries = [...due.overdue, ...due.dueToday, ...due.followUps];
      if (entries.length > 0) showMessage(entries, t, () => navigate("/today"));
    }

    /** One warning for a row of failures. It holds no text of an entry. */
    function warn(err: unknown) {
      if (!hasFailed.current)
        console.warn(
          "[reminder] the look at what is due failed:",
          err instanceof Error ? err.name : "unknown",
        );
      hasFailed.current = true;
    }

    const lookAndWarn = () =>
      void look().then(() => {
        hasFailed.current = false;
      }, warn);

    lookAndWarn();
    const timer = setInterval(lookAndWarn, LOOK_MS);
    return () => clearInterval(timer);
  }, [on, t, navigate]);
}
