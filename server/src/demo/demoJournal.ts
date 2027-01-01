import path from "node:path";
import {
  upsertJournalEntry,
  writeEntityFile,
  type EntryMeta,
} from "../journal/markdown.ts";
import { addDaysToKey } from "../../../shared/src/kernel/dateKey.ts";
import {
  DEMO_ENTITIES,
  DEMO_INVOICE,
  DEMO_OWN_INVOICES,
  demoRecordId,
  type DemoEntityKey,
} from "./demoWorld.ts";

/** One entry, `day` days from today. Deadline and follow-up count the same way. */
interface DemoEntry extends Pick<
  EntryMeta,
  "type" | "status" | "priority" | "complexity"
> {
  day: number;
  time: string;
  content: string;
  assignees?: DemoEntityKey[];
  deadline?: number;
  followUp?: number;
  repeat?: string;
  deleted?: boolean;
}

const ENTRIES: DemoEntry[] = [
  {
    day: -40,
    time: "19:10",
    type: "note",
    content:
      "Mit @Mia über die #Küche gesprochen. Wünsche:\n\n- Arbeitsplatte aus Eiche\n- Steckdosen an der Insel\n- Budget **2.400 €** für den Einbau",
  },
  {
    day: -33,
    time: "10:00",
    type: "event",
    content: "Aufmaß für die #Küche mit @Tom",
    status: "finished",
  },
  {
    day: -30,
    time: "08:15",
    type: "task",
    content: "Angebot für die #Küche prüfen",
    status: "finished",
    priority: "high",
    complexity: "medium",
    deadline: -26,
  },
  {
    day: -26,
    time: "21:05",
    type: "note",
    content: `Angebot von @Tom angenommen. Rechnung ${DEMO_INVOICE.number}, Anzahlung 40 %.`,
  },
  {
    day: -21,
    time: "12:30",
    type: "note",
    content:
      "Idee: Rezepte sammeln, die auch ohne #Küche gehen.\n\n1. Salat\n2. Brotzeit\n3. Suppe von @Mia",
  },
  {
    day: -14,
    time: "09:00",
    type: "event",
    content: "Beratung zur #Steuer bei @Petra",
    status: "finished",
  },
  {
    day: -13,
    time: "18:20",
    type: "task",
    content: "Belege für die #Steuer an @Petra schicken",
    status: "ongoing",
    priority: "medium",
    complexity: "medium",
    deadline: -2,
  },
  {
    day: -9,
    time: "07:45",
    type: "task",
    content: "Unterkunft an der #Ostsee buchen",
    status: "open",
    priority: "high",
    complexity: "low",
    assignees: ["mia"],
    deadline: 3,
  },
  {
    day: -7,
    time: "22:10",
    type: "note",
    content: "Diese Notiz liegt im Papierkorb.",
    deleted: true,
  },
  {
    day: -3,
    time: "20:00",
    type: "note",
    content:
      "Video über das Ausrichten von Hängeschränken gesehen. Für die #Küche merken: erst die Schiene, dann die Schränke.",
  },
  {
    day: -1,
    time: "17:30",
    type: "task",
    content: "@Tom nach den Griffen für die #Küche fragen",
    status: "open",
    priority: "low",
    complexity: "low",
    followUp: 0,
  },
  {
    day: -1,
    time: "18:10",
    type: "task",
    content: `Rechnung ${DEMO_OWN_INVOICES.overdue} an @Petra ist überfällig, nachfragen`,
    status: "open",
    priority: "medium",
    complexity: "low",
    deadline: 1,
  },
  {
    day: 0,
    time: "08:00",
    type: "task",
    content: "Küchenschränke ausräumen",
    status: "open",
    priority: "high",
    complexity: "high",
    assignees: ["alex", "mia"],
    deadline: 0,
  },
  {
    day: -3,
    time: "09:20",
    type: "task",
    content: "Miete überweisen",
    status: "open",
    priority: "high",
    complexity: "low",
    deadline: -1,
    repeat: "1m",
  },
  {
    day: 0,
    time: "12:15",
    type: "note",
    content: "Mittag mit @Mia. Umlaute und Zeichen: äöüß € „Zitat“ <b>&</b>",
  },
  {
    day: 0,
    time: "18:00",
    type: "event",
    content: "Telefonat mit @Tom wegen Liefertermin",
  },
  {
    day: 2,
    time: "07:30",
    type: "event",
    content: "Einbau der #Küche, @Tom kommt mit zwei Leuten",
  },
  {
    day: 3,
    time: "07:30",
    type: "event",
    content: "Einbau der #Küche, zweiter Tag",
  },
  {
    day: 5,
    time: "09:00",
    type: "task",
    content: `Restbetrag der Rechnung ${DEMO_INVOICE.number} überweisen`,
    status: "open",
    priority: "high",
    complexity: "low",
    deadline: 9,
  },
  {
    day: 16,
    time: "10:30",
    type: "event",
    content: "Abfahrt an die #Ostsee mit @Mia",
  },
];

function writeEntities(dataRoot: string, today: string): void {
  for (const { about, ...entity } of Object.values(DEMO_ENTITIES)) {
    writeEntityFile(
      path.join(dataRoot, "entities", `${entity.id}.md`),
      { ...entity, created: `${addDaysToKey(today, -60)}T09:00:00.000Z` },
      `# ${entity.name}\n\n${about}\n`,
    );
  }
}

/** `@Name` and `#Topic` of an entry, with the id that each one means. */
function refsOf(entry: DemoEntry): Record<string, string> {
  const refs: Record<string, string> = {};
  for (const [key, { id, type, name }] of Object.entries(DEMO_ENTITIES)) {
    const ref = `${type === "person" ? "@" : "#"}${name}`;
    const assigned = entry.assignees?.includes(key as DemoEntityKey);
    if (assigned || entry.content.includes(ref)) refs[ref] = id;
  }
  return refs;
}

function metaOf(entry: DemoEntry, n: number, today: string): EntryMeta {
  const dayKey = (offset?: number) =>
    offset === undefined ? undefined : addDaysToKey(today, offset);
  return {
    id: demoRecordId(1, n),
    type: entry.type,
    time: entry.time,
    assigneeNames: entry.assignees?.map((k) => `@${DEMO_ENTITIES[k].name}`),
    deadline: dayKey(entry.deadline),
    follow_up: dayKey(entry.followUp),
    repeat: entry.repeat,
    priority: entry.priority,
    complexity: entry.complexity,
    status: entry.status ?? "open",
    deleted: entry.deleted,
  };
}

function writeEntries(dataRoot: string, today: string): void {
  for (const [n, entry] of ENTRIES.entries()) {
    const date = addDaysToKey(today, entry.day);
    upsertJournalEntry(
      path.join(dataRoot, "journal", date.slice(0, 4), `${date}.md`),
      date,
      { meta: metaOf(entry, n, today), content: entry.content },
      refsOf(entry),
    );
  }
}

/** People, topics, and entries around `today`, as the journal stores them. */
export function writeDemoJournal(dataRoot: string, today: string): void {
  writeEntities(dataRoot, today);
  writeEntries(dataRoot, today);
}
