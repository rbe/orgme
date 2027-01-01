import { createJournalTools } from "../journal/aiTools.ts";
import { createCalendarTools } from "../calendar/aiTools.ts";

/**
 * The one assistant's tools (ADR-0007): each module owns its tools; this only
 * joins them. They only read. The tools of Finanzen and of every other
 * subsystem come from `subsystemAiTools.ts`.
 */
export function createAssistantTools() {
  return [...createJournalTools(), ...createCalendarTools()];
}
