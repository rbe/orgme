// id: ADR-0001
import { createRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoteEditor, type NoteEditorHandle } from "./index.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Renders the editor and changes its text, as typing does. */
async function editNote(onContentChange: (md: string) => void) {
  vi.useFakeTimers();
  const editor = createRef<NoteEditorHandle>();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <NoteEditor
        ref={editor}
        initialContent="alt"
        onSave={() => {}}
        onCancel={() => {}}
        onContentChange={onContentChange}
      />
    </QueryClientProvider>,
  );
  await act(async () => editor.current?.setContent("neu"));
  return view;
}

describe("NoteEditor", () => {
  it("reports a changed text after a short pause", async () => {
    const onContentChange = vi.fn();
    await editNote(onContentChange);
    act(() => void vi.advanceTimersByTime(300));
    expect(onContentChange).toHaveBeenLastCalledWith("neu");
  });

  it("reports nothing after it is closed", async () => {
    const onContentChange = vi.fn();
    const { unmount } = await editNote(onContentChange);
    unmount();
    vi.advanceTimersByTime(1000);
    expect(onContentChange).not.toHaveBeenCalled();
  });
});
