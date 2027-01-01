// id: ADR-0026
import { describe, expect, it } from "vitest";
import { UI_PACKAGES, subsystemTitle } from "./uiPackages.ts";

describe("UI_PACKAGES", () => {
  it.each(Object.keys(UI_PACKAGES))(
    "%s has the same pages in the bar in German and English",
    (name) => {
      const hrefs = (language: "de" | "en") =>
        UI_PACKAGES[name]?.navGroups?.[language].items.map((item) => item.href);
      expect(hrefs("de")?.length).toBeGreaterThan(0);
      expect(hrefs("en")).toEqual(hrefs("de"));
    },
  );
});

describe("subsystemTitle", () => {
  it("is in the language of OrgMe, and the name without a UI package", () => {
    expect(subsystemTitle("finance", "de")).toBe("Finanzen");
    expect(subsystemTitle("finance", "en")).not.toBe("Finanzen");
    expect(subsystemTitle("odisee", "en")).toBe("odisee");
  });
});
