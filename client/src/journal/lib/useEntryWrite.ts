import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type Entry } from "../../core/lib/api.ts";
import { reportWriteError } from "../../core/lib/writeErrors.ts";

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
function changedFields(before: EntryFields, next: EntryFields) {
  const changed = FIELDS.filter(
    (field) => (before[field] ?? "") !== (next[field] ?? ""),
  );
  return Object.fromEntries(changed.map((field) => [field, next[field] ?? ""]));
}

/**
 * Writes the fields of an open entry. Each write names what the server holds,
 * so that a change from elsewhere is not overwritten (ADR-2027-01-01-rs6
 * rule 8). The lists load again when the editor closes: a note whose text
 * becomes a task, or an entry with another date, would leave the page while
 * the owner types.
 */
export function useEntryWrite(entry: Entry) {
  const qc = useQueryClient();
  const [opened] = useState(() => fieldsOf(entry));
  /** What the editor sent last, and what the server made of it. */
  const sent = useRef(opened);
  const held = useRef(opened);
  const [stored, setStored] = useState({ fields: opened, shown: entry });
  const shown = useRef(entry);
  useLayoutEffect(() => {
    shown.current = entry;
  });
  const [isWriting, setIsWriting] = useState(false);
  const isOpen = useRef(true);
  const isListOld = useRef(false);

  const refresh = useCallback(async () => {
    isListOld.current = false;
    await Promise.all(
      ["entries", "todos", "calendar"].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
    );
  }, [qc]);

  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      if (isListOld.current) void refresh();
    };
  }, [refresh]);

  async function write(next: EntryFields) {
    const changes = changedFields(sent.current, next);
    setIsWriting(true);
    try {
      const answer = await api.entries.store(entry.id, {
        ...changes,
        opened: held.current,
      });
      sent.current = next;
      held.current = fieldsOf(answer);
      isListOld.current = true;
      setStored({ fields: held.current, shown: shown.current });
    } catch (error) {
      // The form that would say it is gone.
      if (!isOpen.current) reportWriteError((error as Error).message);
      throw error;
    } finally {
      setIsWriting(false);
      if (!isOpen.current) void refresh();
    }
  }

  // A list that loads during a write can show it before its answer comes, and
  // the entry of a list that did not load again is older than the last write.
  const isChangedElsewhere =
    !isWriting &&
    entry !== stored.shown &&
    Object.keys(changedFields(stored.fields, fieldsOf(entry))).length > 0;
  return { write, refresh, stored: stored.fields, isChangedElsewhere };
}
