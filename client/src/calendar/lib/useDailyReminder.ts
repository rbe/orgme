import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTexts, type Translate } from "../../core/lib/language.ts";
import type { Entry } from "../../core/lib/api.ts";
import { stripMarkdown } from "../../journal/lib/plainText.ts";
import { todayStr } from "../../../../shared/src/journal/journalDates.ts";
import { readDueEntries, type DueEntries } from "./dueToday.ts";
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

/** The browser does not keep the day of the last message. */
class StorageError extends Error {
  override name = "StorageError";
}

function shortText(entry: Entry): string {
  const text = stripMarkdown(entry.content);
  return text.length > TEXT_LENGTH ? `${text.slice(0, TEXT_LENGTH)}…` : text;
}

/** What is due today comes first, so that old tasks never hide it. */
function entriesOfMessage(due: DueEntries, today: string): Entry[] {
  // A note or an event cannot be finished, so an old follow-up of it stays on
  // the page Heute and does not come as a message each day.
  const followUps = due.followUps.filter(
    (e) => e.type === "task" || e.follow_up === today,
  );
  return [...due.dueToday, ...followUps, ...due.overdue];
}

function messageBody(entries: Entry[], t: Translator): string {
  // A daily task that is open since days has the same text on each of them.
  const texts = [...new Set(entries.map(shortText))];
  const lines = texts.slice(0, SHOWN_TEXTS);
  const rest = texts.length - lines.length;
  return (rest > 0 ? [...lines, t("more", { count: rest })] : lines).join("\n");
}

function showMessage(
  entries: Entry[],
  today: string,
  t: Translator,
  onClick: () => void,
) {
  const message = new Notification(t("message", { count: entries.length }), {
    body: messageBody(entries, t),
    // Two tabs that look at the same moment show one message. Without the day,
    // it would silently replace the message of yesterday.
    tag: `orgme-day-${today}`,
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
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Another page starts the effect again, and both of these go on.
  const hasFailed = useRef(false);
  const firstLook = useRef({ day: "", at: 0 });

  useEffect(() => {
    if (!on) return;

    /** After a night in sleep, the server needs a moment to add the repeating tasks of today. */
    function isServerReady(today: string): boolean {
      if (firstLook.current.day !== today)
        firstLook.current = { day: today, at: Date.now() };
      return Date.now() - firstLook.current.at >= LOOK_MS;
    }

    async function look() {
      const today = todayStr();
      if (new Date().getHours() < FIRST_HOUR || wasReminded(today)) return;
      if (!isServerReady(today)) return;
      // Without storage, the message would come again at each look.
      if (!rememberReminded("")) throw new StorageError();
      const due = await qc.fetchQuery({
        queryKey: ["entries", "message-of-the-day", today],
        queryFn: () => readDueEntries(today),
        meta: { errorHandledLocally: true },
      });
      // Another look can have shown the message while this one read.
      if (wasReminded(today)) return;
      rememberReminded(today);
      const entries = entriesOfMessage(due, today);
      if (entries.length > 0)
        showMessage(entries, today, t, () => navigate("/today"));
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
  }, [on, t, qc, navigate]);
}
