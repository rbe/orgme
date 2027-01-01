// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import { warnAboutRetiredAiSettings } from "./retiredAiSettings.ts";

afterEach(() => vi.restoreAllMocks());

describe("AI settings that settings.json still has", () => {
  it("are named once, without their values", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stored = new Map([
      ["aiProvider", "anthropic"],
      ["aiApiKey", "invented-key"],
      ["mcpServers", '[{"env":{"KEY":"invented-key"}}]'],
      ["aiThinking", "true"],
    ]);
    warnAboutRetiredAiSettings((key) => stored.get(key));
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]);
    expect(line).toContain("aiProvider, aiApiKey, mcpServers");
    expect(line).not.toContain("aiThinking");
    expect(line).not.toContain("invented-key");
  });

  it("write no line when there are none", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    warnAboutRetiredAiSettings((key) =>
      key === "mcpServers" ? "[]" : undefined,
    );
    expect(warn).not.toHaveBeenCalled();
  });
});
