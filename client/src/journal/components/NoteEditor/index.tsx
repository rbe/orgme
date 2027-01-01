// Prism language imports — side-effect only, must come before CodeHighlightPlugin init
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

import {
  useRef,
  useState,
  useCallback,
  useImperativeHandle,
  forwardRef,
  useEffect,
  type MutableRefObject,
} from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { CheckListPlugin } from "@lexical/react/LexicalCheckListPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin";
import { TablePlugin } from "@lexical/react/LexicalTablePlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { registerCodeHighlighting } from "@lexical/code";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
} from "@lexical/markdown";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListNode, ListItemNode } from "@lexical/list";
import { CodeNode, CodeHighlightNode } from "@lexical/code";
import { LinkNode, AutoLinkNode } from "@lexical/link";
import { TableNode, TableCellNode, TableRowNode } from "@lexical/table";
import { EditorState } from "lexical";

// Code highlight plugin using registerCodeHighlighting from @lexical/code
function CodeHighlightPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    return registerCodeHighlighting(editor);
  }, [editor]);
  return null;
}

import { useTexts } from "../../../core/lib/language.ts";
import { EDITOR_TEXTS } from "../../lib/editorTexts.ts";
import EditorTheme from "./EditorTheme.ts";
import { TRANSFORMERS } from "./transformers.ts";
import { Toolbar } from "./Toolbar.tsx";
import { EntityMentionPlugin } from "./EntityMentionPlugin.tsx";
import { FloatingLinkPlugin } from "./plugins/FloatingLinkPlugin.tsx";
import { MarkdownSourceView } from "./MarkdownSourceView.tsx";

// ── Public API ────────────────────────────────────────────────────────────────

export interface NoteEditorHandle {
  triggerSave: () => void;
  setContent: (markdown: string) => void;
}

export interface NoteEditorProps {
  initialContent: string;
  onSave: (markdown: string) => void;
  onCancel: () => void;
  /** Optional: fires (debounced) on every content change to keep parent in sync */
  onContentChange?: (md: string) => void;
}

// ── Inner component (needs composer context) ──────────────────────────────────

interface InnerProps {
  onSave: (markdown: string) => void;
  onCancel: () => void;
  onContentChange?: (md: string) => void;
  latestMarkdownRef: MutableRefObject<string>;
  view: "rich" | "source";
  setView: (v: "rich" | "source") => void;
  sourceContent: string;
  setSourceContent: (s: string) => void;
  setContentRef: MutableRefObject<((md: string) => void) | null>;
}

function EditorInner({
  onSave: _onSave,
  onCancel: _onCancel,
  onContentChange,
  latestMarkdownRef,
  view,
  setView,
  sourceContent,
  setSourceContent,
  setContentRef,
}: InnerProps) {
  const [editor] = useLexicalComposerContext();
  const t = useTexts(EDITOR_TEXTS);
  const [linkOpen, setLinkOpen] = useState(false);

  // Expose setContent to the outer forwardRef handle via a shared callback ref
  useEffect(() => {
    setContentRef.current = (md: string) => {
      editor.update(() => {
        $convertFromMarkdownString(md, TRANSFORMERS);
      });
      latestMarkdownRef.current = md;
      setSourceContent(md);
    };
    return () => {
      setContentRef.current = null;
    };
  }, [editor, latestMarkdownRef, setSourceContent, setContentRef]);

  // Debounce ref for onContentChange
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A closed editor reports nothing more.
  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  const handleChange = useCallback(
    (editorState: EditorState) => {
      editorState.read(() => {
        const md = $convertToMarkdownString(TRANSFORMERS);
        latestMarkdownRef.current = md;

        if (onContentChange) {
          if (debounceRef.current) clearTimeout(debounceRef.current);
          debounceRef.current = setTimeout(() => {
            onContentChange(md);
          }, 300);
        }
      });
    },
    [latestMarkdownRef, onContentChange],
  );

  function switchToSource() {
    editor.getEditorState().read(() => {
      const md = $convertToMarkdownString(TRANSFORMERS);
      setSourceContent(md);
      latestMarkdownRef.current = md;
    });
    setView("source");
  }

  function switchToRich() {
    editor.update(() => {
      $convertFromMarkdownString(sourceContent, TRANSFORMERS);
    });
    latestMarkdownRef.current = sourceContent;
    setView("rich");
  }

  function handleViewChange(v: "rich" | "source") {
    if (v === "source") switchToSource();
    else switchToRich();
  }

  return (
    <>
      <Toolbar
        onLinkClick={() => setLinkOpen(true)}
        view={view}
        onViewChange={handleViewChange}
      />

      <div className="ne-scroll">
        {view === "rich" ? (
          <div className="ne-rich">
            <RichTextPlugin
              contentEditable={
                <ContentEditable className="ne-ce" aria-label={t("editor")} />
              }
              placeholder={
                <div className="ne-placeholder">{t("placeholder")}</div>
              }
              ErrorBoundary={LexicalErrorBoundary}
            />
            <OnChangePlugin onChange={handleChange} ignoreSelectionChange />
            <AutoFocusPlugin />
            <HistoryPlugin />
            <ListPlugin />
            <CheckListPlugin />
            <LinkPlugin />
            <TablePlugin />
            <CodeHighlightPlugin />
            <MarkdownShortcutPlugin transformers={TRANSFORMERS} />
            <EntityMentionPlugin />
            <FloatingLinkPlugin
              open={linkOpen}
              onClose={() => setLinkOpen(false)}
            />
          </div>
        ) : (
          <MarkdownSourceView
            content={sourceContent}
            onChange={(md) => {
              setSourceContent(md);
              latestMarkdownRef.current = md;
              if (onContentChange) {
                if (debounceRef.current) clearTimeout(debounceRef.current);
                debounceRef.current = setTimeout(
                  () => onContentChange(md),
                  300,
                );
              }
            }}
          />
        )}
      </div>
    </>
  );
}

// ── Public component ──────────────────────────────────────────────────────────

export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(
  function NoteEditor(
    { initialContent, onSave, onCancel, onContentChange },
    ref,
  ) {
    const latestMarkdownRef = useRef<string>(initialContent);
    const [view, setView] = useState<"rich" | "source">("rich");
    const [sourceContent, setSourceContent] = useState(initialContent);
    const setContentCallbackRef = useRef<((md: string) => void) | null>(null);

    useImperativeHandle(ref, () => ({
      triggerSave: () => onSave(latestMarkdownRef.current),
      setContent: (md: string) => setContentCallbackRef.current?.(md),
    }));

    const initialConfig = {
      namespace: "NoteEditor",
      theme: EditorTheme,
      onError: (err: Error) => console.error("[NoteEditor]", err),
      editorState: () => {
        $convertFromMarkdownString(initialContent, TRANSFORMERS);
      },
      nodes: [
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
      ],
    };

    return (
      <LexicalComposer initialConfig={initialConfig}>
        <div
          className="ne-wrap"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onCancel();
            }
          }}
        >
          <EditorInner
            onSave={onSave}
            onCancel={onCancel}
            onContentChange={onContentChange}
            latestMarkdownRef={latestMarkdownRef}
            view={view}
            setView={setView}
            sourceContent={sourceContent}
            setSourceContent={setSourceContent}
            setContentRef={setContentCallbackRef}
          />
        </div>
      </LexicalComposer>
    );
  },
);
