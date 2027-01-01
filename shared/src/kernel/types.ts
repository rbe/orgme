/**
 * Shared type barrel: journal (entries, settings), sign-in, subsystems, and errors.
 */
export * from "../journal/journalTypes.ts";
export * from "../access/accessTypes.ts";
export * from "../calendar/icloudTypes.ts";
export * from "../subsystems/subsystemTypes.ts";

/** JSON error body returned by every `/api/*` failure (ADR-0004). */
export interface ApiErrorBody {
  error: string;
}
