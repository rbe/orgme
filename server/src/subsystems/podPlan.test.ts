// id: ADR-0025
import { describe, expect, it } from "vitest";
import { planPod, podMemberLines, podSkipLines } from "./podPlan.ts";
import { startHintOf } from "./subsystemHealth.ts";

describe("the members of the OrgMe pod", () => {
  it("starts nothing besides OrgMe when no subsystem is listed", () => {
    const plan = planPod([]);
    expect(podMemberLines(plan)).toBe("");
    expect(podSkipLines(plan)).toBe("");
  });

  it("starts each listed subsystem on its fixed port, in the order of the list", () => {
    const plan = planPod([
      { name: "reelbox", origin: "https://127.0.0.1:8787" },
      { name: "dashboard", origin: "https://127.0.0.1:4173" },
    ]);
    expect(podMemberLines(plan)).toBe("reelbox 8787\ndashboard 4173\n");
    expect(plan.skipped).toEqual([]);
  });

  it("starts emailtodisk in the pod on port 8447", () => {
    const plan = planPod([
      { name: "emailtodisk", origin: "https://127.0.0.1:8447" },
    ]);
    expect(podMemberLines(plan)).toBe("emailtodisk 8447\n");
    expect(plan.skipped).toEqual([]);
  });

  it("leaves out a subsystem whose url is not the fixed port on 127.0.0.1", () => {
    const plan = planPod([
      { name: "dashboard", origin: "https://localhost:4173" },
      { name: "ernaehrung", origin: "https://127.0.0.1:9000" },
    ]);
    expect(plan.members).toEqual([]);
    expect(plan.skipped.map((s) => s.name)).toEqual([
      "dashboard",
      "ernaehrung",
    ]);
    expect(podSkipLines(plan)).toContain("https://127.0.0.1:9000");
  });
});

describe("the start hint of a subsystem", () => {
  it("tells to build the image and restart OrgMe for a member of the pod", () => {
    expect(
      startHintOf({ name: "dashboard", origin: "https://127.0.0.1:4173" }),
    ).toBe(
      "Im Repository rbe/dashboard mit „make image“ das Image bauen, dann OrgMe mit „make run“ neu starten.",
    );
  });

  it("tells to start a subsystem on another port on its own", () => {
    expect(
      startHintOf({ name: "dashboard", origin: "https://127.0.0.1:9000" }),
    ).toBe("Im Repository rbe/dashboard mit „make run“ starten.");
  });
});
