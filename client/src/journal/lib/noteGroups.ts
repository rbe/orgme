import type { Entry } from "../../core/lib/api.ts";

/** The notes of one topic, newest first. `topic` is null for notes without one. */
export interface NoteGroup {
  topic: { id: string; name: string } | null;
  notes: Entry[];
}

const newestFirst = (a: Entry, b: Entry) => b.date.localeCompare(a.date);

/**
 * One group for each topic, the topic with the newest note first, and the
 * notes without a topic last. A note with two topics stands in both groups.
 */
export function noteGroups(notes: readonly Entry[]): NoteGroup[] {
  const byTopic = new Map<string, NoteGroup>();
  const withoutTopic: Entry[] = [];

  for (const note of [...notes].sort(newestFirst)) {
    const topics = note.entities.filter((e) => e.type === "topic");
    if (topics.length === 0) withoutTopic.push(note);
    for (const topic of topics) {
      const group = byTopic.get(topic.id);
      if (group) group.notes.push(note);
      else byTopic.set(topic.id, { topic, notes: [note] });
    }
  }

  const groups = [...byTopic.values()].sort((a, b) =>
    newestFirst(a.notes[0], b.notes[0]),
  );
  return withoutTopic.length > 0
    ? [...groups, { topic: null, notes: withoutTopic }]
    : groups;
}
