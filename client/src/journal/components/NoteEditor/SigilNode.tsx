import {
  createContext,
  useContext,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  DecoratorNode,
  EditorConfig,
  LexicalNode,
  NodeKey,
  SerializedLexicalNode,
  Spread,
} from "lexical";
import type { TextMatchTransformer } from "@lexical/markdown";
import type { Entity } from "../../../../../shared/src/kernel/types.ts";
import { MENTION_NAME } from "../../../../../shared/src/journal/captureParser.ts";

// ── Context ───────────────────────────────────────────────────────────────────

export const SigilContext = createContext<(Entity & { role: string })[]>([]);

// ── SigilSpan (React component rendered by the decorator node) ────────────────

function SigilSpan({ sigil, name }: { sigil: "@" | "#"; name: string }) {
  const entities = useContext(SigilContext);
  const navigate = useNavigate();

  const sigilClass =
    sigil === "@" ? "ne-sigil ne-sigil--at" : "ne-sigil ne-sigil--hash";

  function handleClick(e: MouseEvent) {
    e.stopPropagation();
    const match = entities.find(
      (en) => en.name.toLowerCase() === name.toLowerCase(),
    );
    if (match) {
      navigate(`/entity/${match.id}`);
    } else {
      navigate(`/timeline?q=${encodeURIComponent(sigil + name)}`);
    }
  }

  return (
    <span className={sigilClass} onClick={handleClick}>
      {sigil}
      {name}
    </span>
  );
}

// ── SigilNode (Lexical DecoratorNode) ─────────────────────────────────────────

export type SerializedSigilNode = Spread<
  { sigil: "@" | "#"; name: string },
  SerializedLexicalNode
>;

export class SigilNode extends DecoratorNode<ReactNode> {
  __sigil: "@" | "#";
  __name: string;

  static getType(): string {
    return "sigil";
  }

  static clone(node: SigilNode): SigilNode {
    return new SigilNode(node.__sigil, node.__name, node.__key);
  }

  static importJSON(serializedNode: SerializedSigilNode): SigilNode {
    return $createSigilNode(serializedNode.sigil, serializedNode.name);
  }

  constructor(sigil: "@" | "#", name: string, key?: NodeKey) {
    super(key);
    this.__sigil = sigil;
    this.__name = name;
  }

  exportJSON(): SerializedSigilNode {
    return {
      ...super.exportJSON(),
      type: "sigil",
      version: 1,
      sigil: this.__sigil,
      name: this.__name,
    };
  }

  createDOM(_config: EditorConfig): HTMLElement {
    return document.createElement("span");
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return true;
  }

  getTextContent(): string {
    return `${this.__sigil}${this.__name}`;
  }

  decorate(): ReactNode {
    return <SigilSpan sigil={this.__sigil} name={this.__name} />;
  }
}

export function $createSigilNode(sigil: "@" | "#", name: string): SigilNode {
  return new SigilNode(sigil, name);
}

export function $isSigilNode(
  node: LexicalNode | null | undefined,
): node is SigilNode {
  return node instanceof SigilNode;
}

// ── TextMatchTransformers (used only in MarkdownDisplay, not in NoteEditor) ───

export const AT_SIGIL_TRANSFORMER: TextMatchTransformer = {
  dependencies: [SigilNode],
  export: (node) => {
    if (!$isSigilNode(node)) return null;
    return `@${node.__name}`;
  },
  importRegExp: new RegExp(`@(${MENTION_NAME})`, "u"),
  regExp: new RegExp(`@(${MENTION_NAME})`, "u"),
  replace: (textNode, match) => {
    const [, name] = match;
    const sigilNode = $createSigilNode("@", name);
    textNode.replace(sigilNode);
  },
  trigger: "@",
  type: "text-match",
};

export const HASH_SIGIL_TRANSFORMER: TextMatchTransformer = {
  dependencies: [SigilNode],
  export: (node) => {
    if (!$isSigilNode(node)) return null;
    return `#${node.__name}`;
  },
  importRegExp: new RegExp(`#(${MENTION_NAME})`, "u"),
  regExp: new RegExp(`#(${MENTION_NAME})`, "u"),
  replace: (textNode, match) => {
    const [, name] = match;
    const sigilNode = $createSigilNode("#", name);
    textNode.replace(sigilNode);
  },
  trigger: "#",
  type: "text-match",
};
