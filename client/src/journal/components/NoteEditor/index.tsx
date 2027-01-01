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
  type RefObject,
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
  setContent: (markdown: string) => void;
}

export interface NoteEditorProps {
  initialContent: string;
  /** Runs on Escape. */
  onClose: () => void;
  /** Runs on each change of the text, and not when the editor only reads it. */
  onContentChange: (md: string) => void;
}

/** A text from outside, and how the editor writes the same text. */
interface ReadText {
  given: string;
  written: string;
  /** The owner did something in the editor since the text came. */
  isTouched: boolean;
}

/** Puts `given` into the editor. Call it in an update of the editor. */
function $readMarkdown(given: string): ReadText {
  $convertFromMarkdownString(given, TRANSFORMERS);
  const written = $convertToMarkdownString(TRANSFORMERS);
  return { given, written, isTouched: false };
}

/**
 * The text of the editor. Reading a text can change its form, such as `*` to
 * `-` in a list, and the plugins then merge lists and fill up tables. That is no
 * change of the owner, so the text stays as given.
 */
function $ownedMarkdown(read: ReadText): string {
  const now = $convertToMarkdownString(TRANSFORMERS);
  if (!read.isTouched) read.written = now;
  return now === read.written ? read.given : now;
}

/** What the owner can do to change the text. */
const TOUCHES = [
  "keydown",
  "beforeinput",
  "compositionstart",
  "pointerdown",
  "click",
  "paste",
  "cut",
  "drop",
] as const;

/** Notes the first touch of the owner, before the editor acts on it. */
function useTouch(readRef: RefObject<ReadText>) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = wrap.current;
    const touch = () => {
      readRef.current.isTouched = true;
    };
    TOUCHES.forEach((type) => element?.addEventListener(type, touch, true));
    return () =>
      TOUCHES.forEach((type) =>
        element?.removeEventListener(type, touch, true),
      );
  }, [readRef]);
  return wrap;
}

// ── Inner component (needs composer context) ──────────────────────────────────

interface InnerProps {
  onContentChange: (md: string) => void;
  readRef: RefObject<ReadText>;
  view: "rich" | "source";
  setView: (v: "rich" | "source") => void;
  sourceContent: string;
  setSourceContent: (s: string) => void;
  setContentRef: RefObject<((md: string) => void) | null>;
}

function EditorInner({
  onContentChange,
  readRef,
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
        readRef.current = $readMarkdown(md);
      });
      setSourceContent(md);
    };
    return () => {
      setContentRef.current = null;
    };
  }, [editor, readRef, setSourceContent, setContentRef]);

  // A chosen text reports here too, and the parent then knows it already.
  const handleChange = useCallback(
    (editorState: EditorState) => {
      editorState.read(() => onContentChange($ownedMarkdown(readRef.current)));
    },
    [readRef, onContentChange],
  );

  function switchToSource() {
    editor.getEditorState().read(() => {
      setSourceContent($ownedMarkdown(readRef.current));
    });
    setView("source");
  }

  function switchToRich() {
    editor.update(() => {
      readRef.current = $readMarkdown(sourceContent);
    });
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
              onContentChange(md);
            }}
          />
        )}
      </div>
    </>
  );
}

// ── Public component ──────────────────────────────────────────────────────────

export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(
  function NoteEditor({ initialContent, onClose, onContentChange }, ref) {
    const readRef = useRef<ReadText>({
      given: initialContent,
      written: initialContent,
      isTouched: false,
    });
    const wrap = useTouch(readRef);
    const [view, setView] = useState<"rich" | "source">("rich");
    const [sourceContent, setSourceContent] = useState(initialContent);
    const setContentCallbackRef = useRef<((md: string) => void) | null>(null);

    useImperativeHandle(ref, () => ({
      setContent: (md: string) => setContentCallbackRef.current?.(md),
    }));

    const initialConfig = {
      namespace: "NoteEditor",
      theme: EditorTheme,
      onError: (err: Error) => console.error("[NoteEditor]", err),
      editorState: () => {
        readRef.current = $readMarkdown(initialContent);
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
          ref={wrap}
          className="ne-wrap"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <EditorInner
            onContentChange={onContentChange}
            readRef={readRef}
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
