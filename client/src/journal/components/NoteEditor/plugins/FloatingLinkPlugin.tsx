import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getSelection,
  $isRangeSelection,
  SELECTION_CHANGE_COMMAND,
  COMMAND_PRIORITY_LOW,
} from "lexical";
import { $isLinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import { $findMatchingParent } from "@lexical/utils";
import { Link, X, Check } from "lucide-react";
import { useTexts } from "../../../../core/lib/language.ts";
import { EDITOR_TEXTS } from "../../../lib/editorTexts.ts";

interface Props {
  /** Controlled by Toolbar — true when user clicks the Link button */
  open: boolean;
  onClose: () => void;
}

export function FloatingLinkPlugin({ open, onClose }: Props) {
  const [editor] = useLexicalComposerContext();
  const t = useTexts(EDITOR_TEXTS);
  const [url, setUrl] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const inputRef = useRef<HTMLInputElement>(null);

  // Detect if cursor is already inside a link node
  const updateLinkState = useCallback(() => {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const node = selection.anchor.getNode();
      const linkNode = $findMatchingParent(node, $isLinkNode);
      if (linkNode && $isLinkNode(linkNode)) {
        setUrl(linkNode.getURL());
        setIsEditing(true);
      } else {
        setUrl("");
        setIsEditing(false);
      }
    });
  }, [editor]);

  // Track selection changes to update link state
  useEffect(() => {
    return editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        updateLinkState();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
  }, [editor, updateLinkState]);

  // Update position when opening
  useEffect(() => {
    if (!open) return;
    updateLinkState();

    const nativeSelection = window.getSelection();
    if (nativeSelection && nativeSelection.rangeCount > 0) {
      const rect = nativeSelection.getRangeAt(0).getBoundingClientRect();
      setPosition({
        top: rect.bottom + window.scrollY + 8,
        left: Math.max(8, rect.left + window.scrollX),
      });
    }

    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open, updateLinkState]);

  function handleConfirm() {
    const trimmed = url.trim();
    if (trimmed) {
      const href = trimmed.match(/^https?:\/\//)
        ? trimmed
        : `https://${trimmed}`;
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, {
        url: href,
        target: "_blank",
        rel: "noopener noreferrer",
      });
    }
    onClose();
  }

  function handleRemove() {
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
    onClose();
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleConfirm();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  }

  if (!open) return null;

  return createPortal(
    <div className="ne-flp" style={{ top: position.top, left: position.left }}>
      <Link size={13} className="ne-flp-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-label={t("linkAddress")}
        placeholder="https://…"
        className="ne-flp-inp"
      />
      <button
        onClick={handleConfirm}
        aria-label={t("applyLink")}
        type="button"
        className="ne-flp-btn ne-flp-btn--ok"
      >
        <Check size={14} aria-hidden="true" />
      </button>
      {isEditing && (
        <button
          onClick={handleRemove}
          type="button"
          aria-label={t("removeLink")}
          className="ne-flp-btn ne-flp-btn--remove"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
      <button
        onClick={onClose}
        type="button"
        aria-label={t("close")}
        className="ne-flp-btn ne-flp-btn--close"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}
