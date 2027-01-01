// id: ADR-0026
import { describe, expect, it } from "vitest";
import { decimal, EMPTY_LINE, inLanguage } from "./lineInput.ts";

describe("decimal", () => {
  it.each([
    ["1,5", 1.5],
    ["1.5", 1.5],
    ["1.234,50", 1234.5],
    ["1,234.50", 1234.5],
    [" 19 ", 19],
  ])("reads %s", (text, value) => {
    expect(decimal(text, "de")).toBe(value);
    expect(decimal(text, "en")).toBe(value);
  });

  it.each([
    ["1,234", 1.234, 1234],
    ["1.234", 1234, 1.234],
    ["12.345.678", 12345678, Number.NaN],
    ["0,125", 0.125, 0.125],
  ])("reads %s by the language", (text, de, en) => {
    expect(decimal(text, "de")).toBe(de);
    expect(decimal(text, "en")).toBe(en);
  });

  it.each(["", "abc", "1,2,3"])("refuses „%s“", (text) => {
    expect(decimal(text, "de")).toBeNaN();
  });
});

describe("inLanguage", () => {
  it("keeps the value of a line, and a half-typed number as it is", () => {
    const german = { ...EMPTY_LINE, quantity: "1,234", unitPrice: "abc" };
    expect(inLanguage(german, "de", "en")).toEqual({
      ...german,
      quantity: "1.234",
    });
  });
});
