// id: ADR-0004
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_WRITE_ERRORS,
  WRITE_ERROR_TTL_MS,
  clearWriteErrors,
  extendWriteErrors,
  getWriteErrorState,
  pruneWriteErrors,
  reportWriteError,
  subscribeWriteErrors,
} from "./writeErrors.ts";

afterEach(() => clearWriteErrors());

describe("write-error store", () => {
  it("collapses repeats of the same message instead of stacking them", () => {
    reportWriteError("Serverfehler 500: Schreiben fehlgeschlagen", 0);
    reportWriteError("Serverfehler 500: Schreiben fehlgeschlagen", 0);
    reportWriteError("Serverfehler 500: Schreiben fehlgeschlagen", 0);

    const { entries } = getWriteErrorState();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.count).toBe(3);
  });

  it("caps distinct messages and counts the rest as overflow", () => {
    for (let i = 0; i < MAX_WRITE_ERRORS + 2; i++) {
      reportWriteError(`Netzwerkfehler ${i}`, 0);
    }

    const { entries, overflow } = getWriteErrorState();
    expect(entries).toHaveLength(MAX_WRITE_ERRORS);
    expect(overflow).toBe(2);
  });

  it("expires entries only after the TTL, and keeps fresher ones", () => {
    reportWriteError("alt", 0);
    reportWriteError("neu", 5_000);

    pruneWriteErrors(WRITE_ERROR_TTL_MS - 1);
    expect(getWriteErrorState().entries).toHaveLength(2);

    pruneWriteErrors(WRITE_ERROR_TTL_MS + 1);
    expect(getWriteErrorState().entries.map((e) => e.message)).toEqual(["neu"]);
  });

  it("extends every TTL so a message cannot vanish while it is being read", () => {
    reportWriteError("Serverfehler 503", 0);
    extendWriteErrors(10_000);

    pruneWriteErrors(WRITE_ERROR_TTL_MS + 1);
    expect(getWriteErrorState().entries).toHaveLength(1);
  });

  it("returns a stable snapshot when nothing changed (useSyncExternalStore)", () => {
    // A fresh object from `getSnapshot` would re-render forever.
    reportWriteError("Serverfehler 500", 0);
    const first = getWriteErrorState();
    pruneWriteErrors(0);
    expect(getWriteErrorState()).toBe(first);
  });

  it("notifies subscribers and survives one unsubscribing mid-notification", () => {
    const seen: string[] = [];
    const stop = subscribeWriteErrors(() => {
      seen.push("a");
      stop();
    });
    subscribeWriteErrors(() => seen.push("b"));

    expect(() => reportWriteError("Netzwerkfehler", 0)).not.toThrow();
    expect(seen).toEqual(["a", "b"]);
  });
});
