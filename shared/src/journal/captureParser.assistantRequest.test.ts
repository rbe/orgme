// id: ADR-0007
import { describe, expect, it } from "vitest";

import { assistantRequestText } from "./captureParser.ts";

// The marker `ki:` hands the capture bar's text to the assistant (ADR-0007
// decision 10). The text goes as typed: sigils stay in it.
describe("assistantRequestText", () => {
  it("answers the text after the marker, in any case, as typed", () => {
    expect(
      assistantRequestText("ki: Lade https://example.org/v?a=1~x herunter"),
    ).toBe("Lade https://example.org/v?a=1~x herunter");
    expect(assistantRequestText("  KI:Was steht an? !2026-12-24")).toBe(
      "Was steht an? !2026-12-24",
    );
  });

  it("answers an empty text for the marker alone", () => {
    expect(assistantRequestText("ki:   ")).toBe("");
  });

  it("answers null without the marker at the start", () => {
    expect(assistantRequestText("Notiz zu ki: später")).toBeNull();
    expect(assistantRequestText("kiosk öffnet um 8")).toBeNull();
  });
});
