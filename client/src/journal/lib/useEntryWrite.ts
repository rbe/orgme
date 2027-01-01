import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type Entry } from "../../core/lib/api.ts";
import { isUnanswered } from "../../core/lib/storeRequest.ts";
import { useStoreWrite } from "../../core/lib/useStoreWrite.ts";
import { reportWriteError } from "../../core/lib/writeErrors.ts";
import { typeAfterEdit } from "./entryType.ts";

const FIELDS = ["content", "date", "time", "duration"] as const;

/** The fields of an entry that its editor writes. */
export type EntryFields = Pick<Entry, (typeof FIELDS)[number]>;

const fieldsOf = ({ content, date, time, duration }: Entry): EntryFields => ({
  content,
  date,
  time,
  duration,
});

/** The fields of `next` that differ from `before`. An empty text clears a field. */
function changedFields(
  before: EntryFields,
  next: EntryFields,
): Partial<EntryFields> {
  const changed = FIELDS.filter(
    (field) => (before[field] ?? "") !== (next[field] ?? ""),
  );
  return Object.fromEntries(changed.map((field) => [field, next[field] ?? ""]));
}

/** Whether the server holds `sent`. A day file has no space around a text. */
const isHeld = (now: EntryFields, sent: EntryFields) =>
  Object.keys(changedFields(now, { ...sent, content: sent.content.trim() }))
    .length === 0;

/** The lists that show an entry. */
const LISTS = ["entries", "todos", "calendar", "search"];

/**
 * Writes the fields of an open entry. Each write names what the server holds,
 * so that a change from elsewhere is not overwritten (ADR-2027-01-01-rs6
 * rule 7).
 *
 * The type of the entry and the lists wait until the editor closes: while the
 * owner types, a half typed text would make a task a note, and the entry would
 * leave the page (ADR-2027-01-01-n4s rule 2).
 */
export function useEntryWrite(entry: Entry) {
  const qc = useQueryClient();
  const [opened] = useState(entry);
  /** What the editor sent last, and what the server made of it. */
  const sent = useRef(fieldsOf(opened));
  const held = useRef(fieldsOf(opened));
  /** What went out without an answer. The server can hold it. */
  const [unanswered, setUnanswered] = useState<EntryFields[]>([]);
  const attempts = useRef(unanswered);
  const heldType = useRef(opened.type);
  const [stored, setStored] = useState({
    fields: fieldsOf(opened),
    shown: entry,
  });
  const shown = useRef(entry);
  useLayoutEffect(() => {
    shown.current = entry;
  });
  const [isWriting, setIsWriting] = useState(false);
  const isSending = useRef(false);
  const isOpen = useRef(true);
  const isListOld = useRef(false);

  const typeOf = useCallback(
    (content: string) =>
      content === opened.content ? opened.type : typeAfterEdit(opened, content),
    [opened],
  );

  /** Gives the entry the type of its text, and loads the lists again. */
  const finish = useCallback(async () => {
    const type = typeOf(sent.current.content);
    if (type !== heldType.current) {
      heldType.current = type;
      // The editor is closing and shows nothing any more.
      await api.entries
        .update(opened.id, { type })
        .catch((error: Error) => reportWriteError(error.message));
    }
    isListOld.current = false;
    await Promise.all(
      LISTS.map((key) => qc.invalidateQueries({ queryKey: [key] })),
    );
  }, [qc, opened.id, typeOf]);

  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      // The last write of the form starts after this, and finishes itself.
      queueMicrotask(() => {
        if (!isOpen.current && !isSending.current && isListOld.current)
          void finish();
      });
    };
  }, [finish]);

  function rememberAttempts(next: EntryFields[]) {
    attempts.current = next;
    setUnanswered(next);
  }

  /** Looks whether a write without an answer arrived. The next one then starts from it. */
  async function readAfterLostAnswer() {
    if (attempts.current.length === 0) return;
    const now = fieldsOf(await api.entries.get(opened.id));
    const arrived = attempts.current
      .filter((attempt) => isHeld(now, attempt))
      .at(-1);
    if (arrived) {
      sent.current = arrived;
      held.current = now;
    }
    rememberAttempts([]);
  }

  async function send(next: EntryFields) {
    await readAfterLostAnswer();
    const changes = changedFields(sent.current, next);
    const type = isOpen.current ? opened.type : typeOf(next.content);
    try {
      const answer = await api.entries.store(opened.id, {
        ...changes,
        ...(changes.content !== undefined && { type }),
        opened: held.current,
      });
      sent.current = next;
      held.current = fieldsOf(answer);
      if (changes.content !== undefined) heldType.current = type;
    } catch (error) {
      if (isUnanswered(error)) rememberAttempts([...attempts.current, next]);
      throw error;
    }
  }

  const write = useStoreWrite(async (next: EntryFields) => {
    isSending.current = true;
    setIsWriting(true);
    try {
      await send(next);
      isListOld.current = true;
      setStored({ fields: held.current, shown: shown.current });
    } finally {
      isSending.current = false;
      setIsWriting(false);
      if (!isOpen.current) void finish();
    }
  });

  // A list that loads during a write can show it before its answer comes, and
  // the entry of a list that did not load again is older than the last write.
  const now = fieldsOf(entry);
  const isChangedElsewhere =
    !isWriting &&
    entry !== stored.shown &&
    Object.keys(changedFields(stored.fields, now)).length > 0 &&
    !unanswered.some((attempt) => isHeld(now, attempt));
  return { write, finish, stored: stored.fields, isChangedElsewhere };
}
