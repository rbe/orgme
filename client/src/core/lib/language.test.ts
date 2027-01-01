// id: ADR-0026
import { describe, expect, it } from "vitest";
import { ENTITY_TEXTS } from "../../entities/lib/entityTexts.ts";
import { SHELL_TEXTS } from "./shellTexts.ts";
import { CAPTURE_TEXTS } from "./captureTexts.ts";
import { SETTINGS_TEXTS } from "../../settings/lib/settingsTexts.ts";
import { INVOICE_TEXTS } from "../../invoices/lib/invoiceTexts.ts";
import { ENTRY_CARD_TEXTS } from "../../journal/lib/entryCardTexts.ts";
import { ASSISTANT_TEXTS } from "../../ai/lib/assistantTexts.ts";
import { RECEIVER_TEXTS } from "../../ai/lib/aiReceiver.ts";
import { EDITOR_TEXTS } from "../../journal/lib/editorTexts.ts";
import { SIGN_IN_TEXTS } from "../../access/signInTexts.ts";
import { NOTE_TEXTS } from "../../journal/lib/noteTexts.ts";
import { ICLOUD_TEXTS } from "../../calendar/lib/icloudTexts.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { translator } from "./language.ts";

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe("the texts of the views", () => {
  it.each([
    ["entities", ENTITY_TEXTS],
    ["entry card", ENTRY_CARD_TEXTS],
    ["shell", SHELL_TEXTS],
    ["capture bar", CAPTURE_TEXTS],
    ["settings", SETTINGS_TEXTS],
    ["invoices", INVOICE_TEXTS],
    ["assistant", ASSISTANT_TEXTS],
    ["receiver of the text", RECEIVER_TEXTS],
    ["note editor", EDITOR_TEXTS],
    ["notes", NOTE_TEXTS],
    ["sign-in", SIGN_IN_TEXTS],
    ["iCloud calendar", ICLOUD_TEXTS],
  ])("names the same values in German and English: %s", (_name, texts) => {
    const de: Record<string, string> = texts.de;
    const en: Record<string, string> = texts.en;
    for (const key of Object.keys(de))
      expect([key, placeholders(en[key])]).toEqual([
        key,
        placeholders(de[key]),
      ]);
  });

  it("puts a value in place as it is, also with a $ sign", () => {
    const t = translator(ENTITY_TEXTS, "en");
    expect(t("confirmDelete", { name: "$& {name}" })).toBe(
      "Delete “$& {name}”?",
    );
  });

  it("formats a date in German when no language is given", () => {
    expect(formatDate("2026-03-15")).toBe("15. März 2026");
    expect(formatDate("2026-03-15", "en")).toBe("15 Mar 2026");
  });
});
