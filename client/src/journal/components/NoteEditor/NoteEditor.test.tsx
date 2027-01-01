// id: ADR-0001 ADR-2027-01-01-n4s
import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteEditor, type NoteEditorHandle } from "./index.tsx";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  // jsdom has no layout, and the editor scrolls to the cursor after a change.
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

/** Renders the editor, as a click on a text opens it. */
async function openNote(text: string) {
  const onContentChange = vi.fn();
  const editor = createRef<NoteEditorHandle>();
  await act(async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NoteEditor
          ref={editor}
          initialContent={text}
          onClose={() => {}}
          onContentChange={onContentChange}
        />
      </QueryClientProvider>,
    );
  });
  return { editor, onContentChange };
}

describe("NoteEditor", () => {
  it("reports a changed text at once", async () => {
    const { editor, onContentChange } = await openNote("alt");
    await act(async () => editor.current?.setContent("neu"));
    expect(onContentChange).toHaveBeenLastCalledWith("neu");
  });

  // The editor writes some texts in a form of its own. Only to open a note must not change it.
  it.each([
    "alt",
    "* eins\n* zwei",
    "Zeile\n\n\n\nZeile",
    "a_b @Anna #Thema",
    "- a\n\n- b",
    "1. a\n\n2. b",
    "- [ ] a\n\n- [ ] b",
    "| a | b |\n| --- | --- |\n| 1 |",
  ])("reports no other text when it opens %j", async (text) => {
    const { onContentChange } = await openNote(text);
    for (const [reported] of onContentChange.mock.calls)
      expect(reported).toBe(text);
  });
});
