// id: ADR-0025
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SubsystemStatus } from "../../../../shared/src/kernel/types.ts";
import { sendToOf } from "./sendTo.ts";

// Decision 14: a page gets `sendTo` only when its subsystem gives records
// (rule 15) and another started subsystem takes them (rule 16).

function status(
  name: string,
  over: Partial<SubsystemStatus> = {},
): SubsystemStatus {
  return {
    name,
    state: "started",
    version: "1.0.0",
    detail: null,
    startHint: "",
    exports: false,
    imports: false,
    tools: false,
    ...over,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("sendToOf", () => {
  it("offers each other started subsystem that takes records", () => {
    const list = [
      status("reelbox", { exports: true }),
      status("emailtodisk", { imports: true }),
      status("dashboard"),
      status("ernaehrung", { imports: true, state: "not-started" }),
    ];
    expect(sendToOf("reelbox", list, "de")?.targets).toEqual([
      { name: "emailtodisk", title: "EmailToDisk" },
    ]);
  });

  it("gives nothing when the subsystem gives no records or no target takes them", () => {
    expect(
      sendToOf(
        "reelbox",
        [status("reelbox"), status("emailtodisk", { imports: true })],
        "de",
      ),
    ).toBeUndefined();
    expect(
      sendToOf(
        "reelbox",
        [status("reelbox", { exports: true, imports: true })],
        "de",
      ),
    ).toBeUndefined();
  });

  it("sends through the OrgMe server and links each record to its OrgMe page", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            sent: [{ path: "a.mp4", title: "a", href: "unit?path=x%2Fy" }],
            problems: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const sendTo = sendToOf(
      "reelbox",
      [
        status("reelbox", { exports: true }),
        status("emailtodisk", { imports: true }),
      ],
      "de",
    );
    const result = await sendTo?.send("emailtodisk", ["a.mp4"]);
    expect(result).toEqual({
      sent: [
        {
          path: "a.mp4",
          title: "a",
          href: "/subsystems/emailtodisk/unit?path=x%2Fy",
        },
      ],
      problems: [],
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/subsystems/send");
    expect(JSON.parse(String(init.body))).toEqual({
      from: "reelbox",
      to: "emailtodisk",
      paths: ["a.mp4"],
    });
  });
});
