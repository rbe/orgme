import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getSelection,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $createParagraphNode,
  $getNodeByKey,
  FORMAT_TEXT_COMMAND,
  UNDO_COMMAND,
  REDO_COMMAND,
  CAN_UNDO_COMMAND,
  CAN_REDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
} from "lexical";
import { $setBlocksType } from "@lexical/selection";
import {
  $findMatchingParent,
  $getNearestNodeOfType,
  mergeRegister,
} from "@lexical/utils";
import {
  $createHeadingNode,
  $isHeadingNode,
  HeadingTagType,
} from "@lexical/rich-text";
import { $createQuoteNode, $isQuoteNode } from "@lexical/rich-text";
import {
  $isListNode,
  ListNode,
  INSERT_UNORDERED_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_CHECK_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import {
  $isCodeNode,
  $createCodeNode,
  normalizeCodeLanguage,
} from "@lexical/code";
import { $isLinkNode } from "@lexical/link";
import { INSERT_TABLE_COMMAND } from "@lexical/table";
import {
  Bold,
  Italic,
  Strikethrough,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Code2,
  Link,
  Table,
  Undo,
  Redo,
  AlignLeft,
} from "lucide-react";
import { useTexts } from "../../../core/lib/language.ts";
import { EDITOR_TEXTS } from "../../lib/editorTexts.ts";

type BlockType =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "quote"
  | "code"
  | "bullet"
  | "number"
  | "check";

interface Props {
  onLinkClick: () => void;
  view: "rich" | "source";
  onViewChange: (v: "rich" | "source") => void;
}

// Values use Lexical's canonical language identifiers (via normalizeCodeLanguage).
// "js" = JavaScript, "typescript" = TypeScript, "py" = Python, etc.
const CODE_LANGUAGES = [
  { value: "", label: "" },
  { value: "js", label: "JS" },
  { value: "typescript", label: "TS" },
  { value: "py", label: "Python" },
  { value: "bash", label: "Bash" },
  { value: "json", label: "JSON" },
  { value: "css", label: "CSS" },
  { value: "html", label: "HTML" },
  { value: "sql", label: "SQL" },
  { value: "rust", label: "Rust" },
  { value: "go", label: "Go" },
];

function Divider() {
  return <div className="ne-tdiv" aria-hidden="true" />;
}

function ToolBtn({
  active = false,
  disabled = false,
  onClick,
  title,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={active ? "ne-tbtn ne-tbtn--on" : "ne-tbtn"}
    >
      {children}
    </button>
  );
}

export function Toolbar({ onLinkClick, view, onViewChange }: Props) {
  const t = useTexts(EDITOR_TEXTS);
  const [editor] = useLexicalComposerContext();

  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isStrike, setIsStrike] = useState(false);
  const [isLink, setIsLink] = useState(false);
  const [blockType, setBlockType] = useState<BlockType>("paragraph");
  const [codeLanguage, setCodeLanguage] = useState("");
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const updateToolbar = useCallback(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;

    setIsBold(selection.hasFormat("bold"));
    setIsItalic(selection.hasFormat("italic"));
    setIsStrike(selection.hasFormat("strikethrough"));

    // Detect link
    const node = selection.anchor.getNode();
    const parent = node.getParent();
    setIsLink($isLinkNode(parent) || $isLinkNode(node));

    // Detect block type
    const anchorNode = selection.anchor.getNode();
    let element =
      anchorNode.getKey() === "root"
        ? anchorNode
        : $findMatchingParent(anchorNode, (e) => {
            const p = e.getParent();
            return p !== null && $isRootOrShadowRoot(p);
          });

    if (element === null) element = anchorNode.getTopLevelElementOrThrow();

    const elementKey = element.getKey();
    setSelectedNodeKey(elementKey);

    if ($isHeadingNode(element)) {
      setBlockType(element.getTag() as BlockType);
    } else if ($isListNode(element)) {
      const parentList = $getNearestNodeOfType(anchorNode, ListNode);
      const type = parentList
        ? parentList.getListType()
        : element.getListType();
      setBlockType(type as BlockType);
    } else if ($isQuoteNode(element)) {
      setBlockType("quote");
    } else if ($isCodeNode(element)) {
      setBlockType("code");
      // Normalize to Lexical canonical names (e.g. "javascript" → "js", "ts" → "typescript")
      setCodeLanguage(normalizeCodeLanguage(element.getLanguage() ?? ""));
    } else {
      setBlockType("paragraph");
    }
  }, []);

  useEffect(() => {
    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) => {
        editorState.read(() => {
          updateToolbar();
        });
      }),
      editor.registerCommand(
        CAN_UNDO_COMMAND,
        (payload) => {
          setCanUndo(payload);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        CAN_REDO_COMMAND,
        (payload) => {
          setCanRedo(payload);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  }, [editor, updateToolbar]);

  // ── Format helpers ─────────────────────────────────────────────────────────

  function formatHeading(tag: HeadingTagType) {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        if (blockType === tag) {
          $setBlocksType(selection, () => $createParagraphNode());
        } else {
          $setBlocksType(selection, () => $createHeadingNode(tag));
        }
      }
    });
  }

  function formatParagraph() {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createParagraphNode());
      }
    });
  }

  function formatQuote() {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        if (blockType === "quote") {
          $setBlocksType(selection, () => $createParagraphNode());
        } else {
          $setBlocksType(selection, () => $createQuoteNode());
        }
      }
    });
  }

  function formatCode() {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        if (blockType === "code") {
          $setBlocksType(selection, () => $createParagraphNode());
        } else {
          $setBlocksType(selection, () => $createCodeNode());
        }
      }
    });
  }

  function formatList(type: "bullet" | "number" | "check") {
    const CMD =
      type === "bullet"
        ? INSERT_UNORDERED_LIST_COMMAND
        : type === "number"
          ? INSERT_ORDERED_LIST_COMMAND
          : INSERT_CHECK_LIST_COMMAND;

    if (blockType === type) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(CMD, undefined);
    }
  }

  function updateCodeLanguage(lang: string) {
    const canonical = normalizeCodeLanguage(lang);
    editor.update(() => {
      if (!selectedNodeKey) return;
      const node = $getNodeByKey(selectedNodeKey);
      if ($isCodeNode(node)) node.setLanguage(canonical);
    });
    setCodeLanguage(canonical);
  }

  function insertTable() {
    editor.dispatchCommand(INSERT_TABLE_COMMAND, { rows: "3", columns: "3" });
  }

  const isInRichView = view === "rich";

  return (
    <div className="ne-tbar" role="toolbar" aria-label={t("toolbar")}>
      {/* History */}
      <ToolBtn
        title={t("undo")}
        onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
        disabled={!canUndo || !isInRichView}
      >
        <Undo size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("redo")}
        onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
        disabled={!canRedo || !isInRichView}
      >
        <Redo size={14} aria-hidden="true" />
      </ToolBtn>

      <Divider />

      {/* Headings */}
      <ToolBtn
        title={t("heading1")}
        active={blockType === "h1"}
        onClick={() => formatHeading("h1")}
        disabled={!isInRichView}
      >
        <Heading1 size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("heading2")}
        active={blockType === "h2"}
        onClick={() => formatHeading("h2")}
        disabled={!isInRichView}
      >
        <Heading2 size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("heading3")}
        active={blockType === "h3"}
        onClick={() => formatHeading("h3")}
        disabled={!isInRichView}
      >
        <Heading3 size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("paragraph")}
        active={blockType === "paragraph"}
        onClick={formatParagraph}
        disabled={!isInRichView}
      >
        <AlignLeft size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("quote")}
        active={blockType === "quote"}
        onClick={formatQuote}
        disabled={!isInRichView}
      >
        <Quote size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("codeBlock")}
        active={blockType === "code"}
        onClick={formatCode}
        disabled={!isInRichView}
      >
        <Code2 size={14} aria-hidden="true" />
      </ToolBtn>

      {/* Code language selector */}
      {blockType === "code" && isInRichView && (
        <select
          value={codeLanguage}
          onChange={(e) => updateCodeLanguage(e.target.value)}
          aria-label={t("codeLanguage")}
          className="ne-tselect"
        >
          {CODE_LANGUAGES.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label || t("plainText")}
            </option>
          ))}
        </select>
      )}

      <Divider />

      {/* Lists */}
      <ToolBtn
        title={t("bulletList")}
        active={blockType === "bullet"}
        onClick={() => formatList("bullet")}
        disabled={!isInRichView}
      >
        <List size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("numberedList")}
        active={blockType === "number"}
        onClick={() => formatList("number")}
        disabled={!isInRichView}
      >
        <ListOrdered size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("checklist")}
        active={blockType === "check"}
        onClick={() => formatList("check")}
        disabled={!isInRichView}
      >
        <ListChecks size={14} aria-hidden="true" />
      </ToolBtn>

      <Divider />

      {/* Inline */}
      <ToolBtn
        title={t("bold")}
        active={isBold}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "bold")}
        disabled={!isInRichView}
      >
        <Bold size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("italic")}
        active={isItalic}
        onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, "italic")}
        disabled={!isInRichView}
      >
        <Italic size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("strike")}
        active={isStrike}
        onClick={() =>
          editor.dispatchCommand(FORMAT_TEXT_COMMAND, "strikethrough")
        }
        disabled={!isInRichView}
      >
        <Strikethrough size={14} aria-hidden="true" />
      </ToolBtn>

      <Divider />

      {/* Insert */}
      <ToolBtn
        title={t("link")}
        active={isLink}
        onClick={onLinkClick}
        disabled={!isInRichView}
      >
        <Link size={14} aria-hidden="true" />
      </ToolBtn>
      <ToolBtn
        title={t("insertTable")}
        onClick={insertTable}
        disabled={!isInRichView}
      >
        <Table size={14} aria-hidden="true" />
      </ToolBtn>

      {/* View toggle — pushed right */}
      <div className="ne-vtoggle-wrap">
        <Divider />
        <button
          type="button"
          onClick={() => onViewChange(view === "rich" ? "source" : "rich")}
          title={view === "rich" ? t("toSource") : t("toRich")}
          aria-label={view === "rich" ? t("sourceView") : t("richView")}
          className={
            view === "source" ? "ne-vtoggle ne-vtoggle--on" : "ne-vtoggle"
          }
        >
          {view === "rich" ? "MD" : "Text"}
        </button>
      </div>
    </div>
  );
}
