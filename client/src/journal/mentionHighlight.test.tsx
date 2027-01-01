// id: ADR-0006
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRef, type ReactNode } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { EditorRefPlugin } from "@lexical/react/LexicalEditorRefPlugin";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  type LexicalEditor,
} from "lexical";
import { CaptureBar } from "../core/components/CaptureBar.tsx";
import { AssistantPanelProvider } from "../ai/lib/assistantPanel.tsx";
import { EntryCard } from "./components/EntryCard.tsx";
import { EntityMentionPlugin } from "./components/NoteEditor/EntityMentionPlugin.tsx";
import {
  AT_SIGIL_TRANSFORMER,
  HASH_SIGIL_TRANSFORMER,
} from "./components/NoteEditor/SigilNode.tsx";
import type { Entry } from "../../../shared/src/kernel/types.ts";

/**
 * ORGME-MENTION-HIGHLIGHT-ASCII: mentions link with any script since
 * ORGME-MENTION-UNICODE, but the client highlighting matched `[\w-]`, which
 * is ASCII only, so `@Jürgen` was highlighted as `@J` and `#Überstunden` not
 * at all. Each case below fails on that code: the capture bar overlay, the
 * entry card excerpt, the editor's colouring, and the editor's markdown
 * import all now take the shared `MENTION_NAME` class.
 */

const TEXT = "Treffen mit @Jürgen zu #Überstunden";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        ({
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: async () => [],
        }) as unknown as Response,
    ),
  );
}

function withQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <AssistantPanelProvider>{ui}</AssistantPanelProvider>
    </QueryClientProvider>
  );
}

describe("mention highlighting (ORGME-MENTION-HIGHLIGHT-ASCII)", () => {
  it("capture bar overlay marks the whole non-ASCII name", () => {
    stubFetch();
    const { container } = render(withQuery(<CaptureBar />));

    fireEvent.change(screen.getByPlaceholderText(/Was gibt's Neues\?/), {
      target: { value: TEXT },
    });

    expect(container.querySelector(".cbar-hl-inner-at")?.textContent).toBe(
      "@Jürgen",
    );
    expect(container.querySelector(".cbar-hl-inner-hash")?.textContent).toBe(
      "#Überstunden",
    );
  });

  it("entry card excerpt marks the whole non-ASCII name", () => {
    stubFetch();
    const entry: Entry = {
      id: "e1",
      date: "2026-11-19",
      time: null,
      type: "note",
      content: TEXT,
      status: "open",
      priority: null,
      complexity: null,
      deadline: null,
      follow_up: null,
      repeat: null,
      duration: null,
      last_day: null,
      location: null,
      deleted: 0,
      created_at: "2026-11-19T08:00:00.000Z",
      updated_at: "2026-11-19T08:00:00.000Z",
      file_path: "2026-11-19.md",
      entities: [],
    };
    const { container } = render(
      withQuery(<EntryCard entry={entry} compact />),
    );

    expect(container.querySelector(".ec-ref-at")?.textContent).toBe("@Jürgen");
    expect(container.querySelector(".ec-ref-hash")?.textContent).toBe(
      "#Überstunden",
    );
  });

  it("editor markdown import takes the whole non-ASCII name", () => {
    expect(TEXT.match(AT_SIGIL_TRANSFORMER.importRegExp!)?.[1]).toBe("Jürgen");
    expect(TEXT.match(HASH_SIGIL_TRANSFORMER.importRegExp!)?.[1]).toBe(
      "Überstunden",
    );
  });

  it("editor colours the whole non-ASCII name", async () => {
    stubFetch();
    const editorRef = createRef<LexicalEditor>();
    render(
      withQuery(
        <LexicalComposer
          initialConfig={{
            namespace: "mention-test",
            onError: (e: Error) => {
              throw e;
            },
          }}
        >
          <RichTextPlugin
            contentEditable={<ContentEditable />}
            ErrorBoundary={LexicalErrorBoundary}
          />
          <EntityMentionPlugin />
          <EditorRefPlugin editorRef={editorRef} />
        </LexicalComposer>,
      ),
    );

    await act(async () => {
      editorRef.current!.update(() => {
        const p = $createParagraphNode();
        p.append($createTextNode(TEXT));
        $getRoot().clear().append(p);
      });
    });

    await waitFor(() => {
      const styled = editorRef.current!.getEditorState().read(() =>
        $getRoot()
          .getAllTextNodes()
          .filter((n) => n.getStyle())
          .map((n) => n.getTextContent()),
      );
      expect(styled).toEqual(["@Jürgen", "#Überstunden"]);
    });
  });
});
