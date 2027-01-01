import type { ShellPerson } from "@rbe/orgme-contract";
import { api } from "../../core/lib/api.ts";

/**
 * The prop `persons` of the pages of a subsystem (rule 9 of
 * rbe/orgme-contract, ADR-0025 decision 15): the names of the persons that the
 * owner keeps in OrgMe, and nothing else of them. One function for all pages,
 * because a page loads again when the function changes.
 */
export async function persons(): Promise<ShellPerson[]> {
  const entities = await api.entities.list({ type: "person" });
  return entities.map(({ name }) => ({ name }));
}
