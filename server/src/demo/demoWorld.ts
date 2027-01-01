/**
 * The invented people, topics, and accounts of the demo data. Every module
 * uses the same ones, and so do the demo data of the other programs: the
 * kitchen of Alex Muster, built by Tom Berger.
 * Nothing here belongs to a real person or a real bank account.
 */

import type { EntityFrontmatter } from "../journal/markdown.ts";

const demoId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type DemoEntity = Pick<EntityFrontmatter, "id" | "type" | "name"> & {
  about: string;
};

/** A name is one word, because `@name` in a note ends at the first space. */
export const DEMO_ENTITIES = {
  alex: {
    id: demoId(1),
    type: "person",
    name: "Alex",
    about: "Alex Muster, die Person dieser Testdaten.",
  },
  mia: {
    id: demoId(2),
    type: "person",
    name: "Mia",
    about: "Mia Sommer. Wohnt mit Alex zusammen.",
  },
  tom: {
    id: demoId(3),
    type: "person",
    name: "Tom",
    about: "Tom Berger, Tischlerei Berger. Baut die Küche ein.",
  },
  petra: {
    id: demoId(4),
    type: "person",
    name: "Petra",
    about: "Petra Wolff, Steuerberatung Wolff.",
  },
  kitchen: {
    id: demoId(11),
    type: "topic",
    name: "Küche",
    about: "Neue Küche: Angebot, Anzahlung, Einbau.",
  },
  trip: {
    id: demoId(12),
    type: "topic",
    name: "Ostsee",
    about: "Kurzurlaub an der Ostsee.",
  },
  tax: {
    id: demoId(13),
    type: "topic",
    name: "Steuer",
    about: "Unterlagen für die Steuererklärung.",
  },
} as const satisfies Record<string, DemoEntity>;

export type DemoEntityKey = keyof typeof DEMO_ENTITIES;

/** Ids for records that are not people or topics, one range for each module. */
export const demoRecordId = (range: number, n: number) =>
  demoId(range * 1000 + n);

/** The checking account of Alex. The bank code belongs to no bank. */
export const DEMO_IBAN = "DE00500000000000000001";

/** The invoice of the carpenter, which also is a mail in rbe/emailtodisk. */
export const DEMO_INVOICE = {
  number: "TB-117",
  payee: "Tischlerei Berger",
  iban: "DE00500000000000000117",
  totalCents: 238_000,
  depositCents: 95_200,
} as const;

/** Two invoices of Alex as a photographer, which rbe/erechnung holds. The second is overdue. */
export const DEMO_OWN_INVOICES = {
  paid: { number: "1010001", totalCents: 53_300 },
  overdue: "1010002",
} as const;
