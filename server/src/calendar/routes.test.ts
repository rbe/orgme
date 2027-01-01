// id: ADR-0006
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import type { Server } from "http";

/**
 * `GET /api/calendar` validated its `month` param with `/^\d{4}-\d{2}$/`, the
 * third copy of a pattern that accepts month `00` and `13`–`99`. All three now
 * share `isMonthKey` from `shared/src/kernel/dateKey.ts`.
 */
async function startCalendarServer(root: string) {
  vi.resetModules();
  const { initStore } = await import("../core/store.ts");
  initStore(root);
  const { calendarRouter } = await import("./routes.ts");

  const app = express();
  app.use(express.json());
  app.use("/api/calendar", calendarRouter);

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("GET /api/calendar month validation", () => {
  let tmpDir: string;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "orgme-calendar-"));
    ({ server, baseUrl } = await startCalendarServer(tmpDir));
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("accepts a real month", async () => {
    const res = await fetch(`${baseUrl}/api/calendar?month=2026-03`);
    expect(res.status).toBe(200);
    expect(Array.isArray(await res.json())).toBe(true);
  });

  it("rejects months the loose pattern used to accept", async () => {
    // Before the fix these answered 200 and were queried as if real.
    for (const bad of ["2026-00", "2026-13", "2026-99"]) {
      const res = await fetch(`${baseUrl}/api/calendar?month=${bad}`);
      expect(res.status).toBe(400);
    }
  });

  it("still rejects a missing or malformed month", async () => {
    for (const q of ["", "?month=", "?month=2026", "?month=2026-03-01"]) {
      const res = await fetch(`${baseUrl}/api/calendar${q}`);
      expect(res.status).toBe(400);
    }
  });
});
