// Prism language side-effects (same set as the editor)
import "prismjs";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-python";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-json";
import "prismjs/components/prism-css";
import "prismjs/components/prism-markup";
import "prismjs/components/prism-sql";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-go";

import { useEffect, useRef } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { ClickableLinkPlugin } from "@lexical/react/LexicalClickableLinkPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $convertFromMarkdownString } from "@lexical/markdown";
import { registerCodeHighlighting } from "@lexical/code";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListNode, ListItemNode } from "@lexical/list";
import { CodeNode, CodeHighlightNode } from "@lexical/code";
import { LinkNode, AutoLinkNode } from "@lexical/link";
import { TableNode, TableCellNode, TableRowNode } from "@lexical/table";

import EditorTheme from "./EditorTheme.ts";
import { TRANSFORMERS } from "./transformers.ts";
import {
  SigilNode,
  SigilContext,
  AT_SIGIL_TRANSFORMER,
  HASH_SIGIL_TRANSFORMER,
} from "./SigilNode.tsx";
import type { Entity } from "../../../../../shared/src/kernel/types.ts";

// Transformers that include sigil support — only for read-only display
const DISPLAY_TRANSFORMERS = [
  ...TRANSFORMERS,
  AT_SIGIL_TRANSFORMER,
  HASH_SIGIL_TRANSFORMER,
];

// ── Plugins (read-only context) ───────────────────────────────────────────────

function CodeHighlightPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => registerCodeHighlighting(editor), [editor]);
  return null;
}

function applyLineNumbers(codeEl: HTMLElement) {
  // Count lines by counting <br> elements (Lexical uses br for line breaks)
  const brCount = codeEl.querySelectorAll("br").length;
  const lineCount = brCount + 1;

  let gutter = codeEl.querySelector(".code-line-gutter") as HTMLElement | null;
  if (!gutter) {
    gutter = document.createElement("div");
    gutter.className = "code-line-gutter";
    gutter.setAttribute("aria-hidden", "true");
    // Insert before first child so it doesn't shift the code content
    codeEl.insertBefore(gutter, codeEl.firstChild);
    // Make space for gutter
    codeEl.style.paddingLeft = "2.75rem";
    codeEl.style.position = "relative";
  }

  gutter.innerHTML = Array.from(
    { length: lineCount },
    (_, i) => `<span>${i + 1}</span>`,
  ).join("");
}

function CodeLineNumbersPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    let frame: ReturnType<typeof requestAnimationFrame>;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        editor
          .getRootElement()
          ?.querySelectorAll<HTMLElement>("code.editor-code")
          .forEach(applyLineNumbers);
      });
    };
    refresh();
    return editor.registerUpdateListener(refresh);
  }, [editor]);
  return null;
}

/** Syncs editor state when content prop changes after mount. */
function SyncPlugin({ content }: { content: string }) {
  const [editor] = useLexicalComposerContext();
  const prevRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevRef.current === content) return;
    prevRef.current = content;
    editor.update(() => {
      $convertFromMarkdownString(content, DISPLAY_TRANSFORMERS);
    });
  }, [editor, content]);

  return null;
}

// ── Public component ──────────────────────────────────────────────────────────

const DISPLAY_NODES = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  CodeNode,
  CodeHighlightNode,
  LinkNode,
  AutoLinkNode,
  TableNode,
  TableCellNode,
  TableRowNode,
  SigilNode,
];

interface Props {
  content: string;
  className?: string;
  entities?: (Entity & { role: string })[];
}

export function MarkdownDisplay({
  content,
  className = "",
  entities = [],
}: Props) {
  const initialConfig = {
    namespace: "MarkdownDisplay",
    theme: EditorTheme,
    editable: false,
    onError: (err: Error) => console.error("[MarkdownDisplay]", err),
    editorState: () => {
      $convertFromMarkdownString(content, DISPLAY_TRANSFORMERS);
    },
    nodes: DISPLAY_NODES,
  };

  return (
    <SigilContext.Provider value={entities}>
      <LexicalComposer initialConfig={initialConfig}>
        <div className={`markdown-display ${className}`}>
          <RichTextPlugin
            contentEditable={
              <ContentEditable className="md-disp-ce" aria-readonly="true" />
            }
            placeholder={null}
            ErrorBoundary={LexicalErrorBoundary}
          />
          <CodeHighlightPlugin />
          <CodeLineNumbersPlugin />
          <ClickableLinkPlugin />
          <SyncPlugin content={content} />
        </div>
      </LexicalComposer>
    </SigilContext.Provider>
  );
}
