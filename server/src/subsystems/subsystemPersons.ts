/**
 * The persons of the subsystems that link to one person of OrgMe
 * (rbe/orgme-contract ADR-0001 rule 19, ADR-0025 decision 15).
 */

import {
  type LinkedPerson,
  MAX_LINKED_PERSONS,
  PERSONS_PATH,
} from "@rbe/orgme-contract";
import type {
  SubsystemLinkedPerson,
  SubsystemPersonsResult,
} from "../../../shared/src/subsystems/subsystemTypes.ts";
import type { ListedSubsystem } from "./subsystemList.ts";
import { askSubsystems, isRelativeHref } from "./subsystemAsk.ts";

function isLinkedPerson(v: unknown): v is LinkedPerson {
  if (typeof v !== "object" || v === null) return false;
  const person = v as Record<string, unknown>;
  return (
    typeof person.title === "string" &&
    typeof person.text === "string" &&
    typeof person.href === "string" &&
    // An empty href is the first page of the UI package.
    (person.href === "" || isRelativeHref(person.href))
  );
}

/** The persons of a body, or `null` when the body is not the shape of rule 19. */
export function personsOfBody(
  subsystem: string,
  body: unknown,
): SubsystemLinkedPerson[] | null {
  if (typeof body !== "object" || body === null) return null;
  const persons = (body as { persons?: unknown }).persons;
  if (!Array.isArray(persons) || !persons.every(isLinkedPerson)) return null;
  return persons.slice(0, MAX_LINKED_PERSONS).map((p) => ({
    subsystem,
    title: p.title,
    text: p.text,
    href: p.href,
  }));
}

/** The linked persons of every listed subsystem that announces persons, in the order of the list. */
export async function linkedPersonsOfSubsystems(
  dataRoot: string,
  list: readonly ListedSubsystem[],
  id: string,
): Promise<SubsystemPersonsResult> {
  const { rows, problems } = await askSubsystems(dataRoot, list, {
    flag: "persons",
    route: PERSONS_PATH,
    query: `id=${encodeURIComponent(id)}`,
    rowsOfBody: personsOfBody,
  });
  return { persons: rows, problems };
}
