import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getSelection,
  $isRangeSelection,
  TextNode,
  COMMAND_PRIORITY_HIGH,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  KEY_ESCAPE_COMMAND,
} from "lexical";
import { useQuery } from "@tanstack/react-query";
import { api, type Entity } from "../../../core/lib/api.ts";
import {
  getAutocompleteContext,
  MENTION_NAME,
} from "../../../../../shared/src/journal/captureParser.ts";

// Mention colors matching the rest of the app — theme tokens (see
// client/src/core/styles/themes/default.css) so both themes stay AA-compliant;
// the previous hardcoded violet-400/cyan-400 hex only passed contrast on a dark
// background and failed against the light theme's white surfaces.
const MENTION_STYLES = {
  "@": "color: var(--side-i); font-weight: 500", // person mention
  "#": "color: var(--side-a); font-weight: 500", // topic mention
} as const;

function sigilToType(sigil: "@" | "#"): "person" | "topic" {
  return sigil === "@" ? "person" : "topic";
}

export function EntityMentionPlugin() {
  const [editor] = useLexicalComposerContext();

  // ── Autocomplete state ────────────────────────────────────────────────────
  const [acContext, setAcContext] = useState<{
    sigil: "@" | "#";
    query: string;
    start: number;
  } | null>(null);
  const [acIndex, setAcIndex] = useState(0);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 });
  const anchorNodeKeyRef = useRef<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const { data: acResults = [] } = useQuery<Entity[]>({
    queryKey: ["ac-mention", acContext?.sigil, acContext?.query],
    queryFn: () =>
      api.entities.list({
        type: sigilToType(acContext!.sigil),
        q: acContext!.query,
      }),
    enabled: !!acContext,
  });

  // ── Colorization transform ────────────────────────────────────────────────
  useEffect(() => {
    const applyColor = (node: TextNode, sigil: "@" | "#") => {
      const text = node.getTextContent();
      const re = new RegExp(`^${sigil}${MENTION_NAME}$`, "u");
      const style = MENTION_STYLES[sigil];

      if (re.test(text)) {
        // Pure mention token
        if (node.getStyle() !== style) {
          node.setStyle(style);
        }
        return;
      }

      // Mixed content — split at mention boundaries
      const splitRe = new RegExp(`${sigil}${MENTION_NAME}`, "gu");
      let match: RegExpExecArray | null;
      let lastIndex = 0;
      const parts: { text: string; isMention: boolean }[] = [];

      while ((match = splitRe.exec(text)) !== null) {
        if (match.index > lastIndex) {
          parts.push({
            text: text.slice(lastIndex, match.index),
            isMention: false,
          });
        }
        parts.push({ text: match[0], isMention: true });
        lastIndex = match.index + match[0].length;
      }
      if (lastIndex < text.length) {
        parts.push({ text: text.slice(lastIndex), isMention: false });
      }

      if (parts.length <= 1) return; // no split needed

      // Replace node with split fragments
      const [first, ...rest] = parts;
      node.setTextContent(first.text);
      if (first.isMention) node.setStyle(style);
      else if (node.getStyle()) node.setStyle("");

      let prev = node;
      for (const part of rest) {
        const newNode = prev.insertAfter(new TextNode(part.text)) as TextNode;
        if (part.isMention) newNode.setStyle(MENTION_STYLES[sigil]);
        prev = newNode;
      }
    };

    const removeAt = editor.registerNodeTransform(TextNode, (node) => {
      applyColor(node, "@");
    });
    const removeHash = editor.registerNodeTransform(TextNode, (node) => {
      applyColor(node, "#");
    });

    return () => {
      removeAt();
      removeHash();
    };
  }, [editor]);

  // ── Autocomplete detection ────────────────────────────────────────────────
  const updateAcState = useCallback(() => {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
        setAcContext(null);
        return;
      }
      const node = selection.anchor.getNode();
      if (!(node instanceof TextNode)) {
        setAcContext(null);
        return;
      }

      const text = node.getTextContent();
      const offset = selection.anchor.offset;
      const ctx = getAutocompleteContext(text, offset);

      if (ctx) {
        anchorNodeKeyRef.current = node.getKey();
        setAcContext(ctx as { sigil: "@" | "#"; query: string; start: number });
        setAcIndex(0);

        // Position dropdown at cursor
        const nativeSel = window.getSelection();
        if (nativeSel && nativeSel.rangeCount > 0) {
          const rect = nativeSel.getRangeAt(0).getBoundingClientRect();
          setDropdownPos({
            top: rect.bottom + window.scrollY + 4,
            left: rect.left + window.scrollX,
          });
        }
      } else {
        setAcContext(null);
      }
    });
  }, [editor]);

  useEffect(() => {
    return editor.registerUpdateListener(() => {
      updateAcState();
    });
  }, [editor, updateAcState]);

  // ── Keyboard commands when dropdown is open ───────────────────────────────
  const selectItem = useCallback(
    (entity: Entity) => {
      editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !acContext) return;

        const node = selection.anchor.getNode();
        if (!(node instanceof TextNode)) return;

        const text = node.getTextContent();
        const before = text.slice(0, acContext.start);
        const after = text.slice(acContext.start + acContext.query.length + 1);
        const inserted = `${acContext.sigil}${entity.name} `;

        node.setTextContent(`${before}${inserted}${after}`);
        node.select(
          before.length + inserted.length,
          before.length + inserted.length,
        );
      });
      setAcContext(null);
    },
    [editor, acContext],
  );

  useEffect(() => {
    if (!acContext || acResults.length === 0) return;

    const removeDown = editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      () => {
        setAcIndex((i) => Math.min(i + 1, acResults.length - 1));
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const removeUp = editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      () => {
        setAcIndex((i) => Math.max(i - 1, 0));
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const removeEnter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      () => {
        if (acResults[acIndex]) {
          selectItem(acResults[acIndex]);
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const removeTab = editor.registerCommand(
      KEY_TAB_COMMAND,
      () => {
        if (acResults[acIndex]) {
          selectItem(acResults[acIndex]);
          return true;
        }
        return false;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const removeEsc = editor.registerCommand(
      KEY_ESCAPE_COMMAND,
      () => {
        setAcContext(null);
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );

    return () => {
      removeDown();
      removeUp();
      removeEnter();
      removeTab();
      removeEsc();
    };
  }, [editor, acContext, acResults, acIndex, selectItem]);

  // Scroll selected item into view
  useEffect(() => {
    const el = listRef.current?.children[acIndex] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [acIndex]);

  if (!acContext || acResults.length === 0) return null;

  return createPortal(
    <ul
      ref={listRef}
      role="listbox"
      className="ne-ment"
      style={{ top: dropdownPos.top, left: dropdownPos.left }}
    >
      {acResults.map((entity, i) => (
        <li
          key={entity.id}
          role="option"
          aria-selected={i === acIndex}
          onMouseDown={(e) => {
            e.preventDefault();
            selectItem(entity);
          }}
          className={[
            "ne-ment__it",
            i === acIndex ? "ne-ment__it--hi" : "",
            acContext.sigil === "@" ? "ne-ment__it--at" : "ne-ment__it--hash",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <span
            className={
              acContext.sigil === "@"
                ? "ne-ment__sig ne-ment__sig--at"
                : "ne-ment__sig ne-ment__sig--hash"
            }
          >
            {acContext.sigil}
          </span>
          {entity.name}
        </li>
      ))}
    </ul>,
    document.body,
  );
}
