import { useRef, useEffect } from "react";
import { useTexts } from "../../../core/lib/language.ts";
import { EDITOR_TEXTS } from "../../lib/editorTexts.ts";

interface Props {
  content: string;
  onChange: (md: string) => void;
}

export function MarkdownSourceView({ content, onChange }: Props) {
  const t = useTexts(EDITOR_TEXTS);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lines = content.split("\n");

  // Keep textarea scrolled in sync with line numbers
  const gutterRef = useRef<HTMLDivElement>(null);

  function handleScroll() {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  return (
    <div className="ne-src ne-md-lh">
      {/* Line number gutter */}
      <div
        ref={gutterRef}
        className="ne-src-gutter ne-md-lh"
        aria-hidden="true"
      >
        {lines.map((_, i) => (
          <div key={i} className="ne-src-ln">
            {i + 1}
          </div>
        ))}
      </div>

      {/* Editable area (dynamic min-height: line count × row height) */}
      <textarea
        ref={textareaRef}
        aria-label={t("source")}
        value={content}
        onChange={(e) => onChange(e.target.value)}
        onScroll={handleScroll}
        spellCheck={false}
        className="ne-src-ta ne-md-lh"
        style={{ minHeight: `${Math.max(5, lines.length) * 26 + 16}px` }}
      />
    </div>
  );
}
