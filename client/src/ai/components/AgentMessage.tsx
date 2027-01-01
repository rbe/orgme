import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTexts } from "../../core/lib/language.ts";
import { ASSISTANT_TEXTS } from "../lib/assistantTexts.ts";

/** One tool call of an answer. */
export interface ToolCall {
  tool: string;
  input: Record<string, unknown>;
  output?: string;
}

export interface Message {
  role: "user" | "assistant";
  content: string;
  /** Explicit thinking blocks (Ollama think:true / Anthropic extended thinking) — never promoted */
  thinking?: string;
  /** Pre-tool decision tokens — promoted to content when no tools are called */
  reasoning?: string;
  toolCalls?: ToolCall[];
  /** The owner's answers to confirm dialogs of this turn (W-39). */
  notes?: string[];
  streaming?: boolean;
  /** The owner stopped this answer (ADR-0007 decision 11). */
  stopped?: boolean;
}

/** One turn: the question, or the answer with its reasoning and tool calls. */
export function AgentMessage({
  message,
  onApply,
}: {
  message: Message;
  /** Shows „In Notiz übernehmen“ under a finished answer when given. */
  onApply?: (content: string) => void;
}) {
  const t = useTexts(ASSISTANT_TEXTS);
  return (
    <div
      className={
        message.role === "user"
          ? "agt-msg-col agt-msg-col--user"
          : "agt-msg-col agt-msg-col--asst"
      }
    >
      {(message.thinking || message.reasoning) && (
        <ReasoningBlock
          reasoning={[message.thinking, message.reasoning]
            .filter(Boolean)
            .join("\n\n")}
          streaming={message.streaming ?? false}
        />
      )}

      {message.toolCalls && message.toolCalls.length > 0 && (
        <div className="agt-tool-stack">
          {message.toolCalls.map((tc, j) => (
            <ToolCallBubble
              key={j}
              toolCall={tc}
              streaming={message.streaming ?? false}
            />
          ))}
        </div>
      )}

      {message.notes?.map((note, k) => (
        <p key={k} className="agt-note">
          {note}
        </p>
      ))}

      {message.role === "user" && (
        <div className="agt-bubble agt-bubble--user">{message.content}</div>
      )}

      {message.role === "assistant" &&
        (message.content || message.streaming) && (
          <div
            className={
              message.streaming && !message.content
                ? "agt-bubble agt-bubble--wait"
                : "agt-bubble agt-bubble--ok"
            }
          >
            {message.streaming && !message.content ? (
              <span className="agt-dots">
                <span className="agt-dots-rail">
                  {[0, 1, 2].map((n) => (
                    <span
                      key={n}
                      className="agt-dot"
                      style={{ animationDelay: `${n * 150}ms` }}
                    />
                  ))}
                </span>
                <span className="agt-dots-txt">{t("thinking")}</span>
              </span>
            ) : !message.streaming ? (
              <MarkdownMessage content={message.content} />
            ) : (
              message.content
            )}
          </div>
        )}

      {message.role === "assistant" && message.stopped && (
        <p className="agt-note">{t("stopped")}</p>
      )}

      {onApply &&
        message.role === "assistant" &&
        !message.streaming &&
        message.content && (
          <button
            type="button"
            onClick={() => onApply(message.content)}
            className="agt-apply"
          >
            {t("apply")} ↑
          </button>
        )}
    </div>
  );
}

function ReasoningBlock({
  reasoning,
  streaming,
}: {
  reasoning: string;
  streaming: boolean;
}) {
  const t = useTexts(ASSISTANT_TEXTS);
  const [open, setOpen] = useState(true); // start expanded, collapse when streaming ends

  const wasStreaming = useRef(streaming);
  useEffect(() => {
    if (wasStreaming.current && !streaming) setOpen(false);
    wasStreaming.current = streaming;
  }, [streaming]);

  return (
    <div className="agt-collapse">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="agt-colla-hdr"
      >
        <span
          className={
            streaming
              ? "agt-colla-led agt-colla-led--stream"
              : "agt-colla-led agt-colla-led--idle"
          }
          aria-hidden="true"
        />
        <span className="agt-colla-txt">
          {t(streaming ? "reasoningNow" : "reasoning")}
        </span>
        <span className="agt-colla-chev" aria-hidden="true">
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <div className="agt-colla-body">
          <p>{reasoning.trim()}</p>
        </div>
      )}
    </div>
  );
}

function MarkdownMessage({ content }: { content: string }) {
  const t = useTexts(ASSISTANT_TEXTS);
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => <p className="agt-md__p">{children}</p>,
        ul: ({ children }) => <ul className="agt-md__ul">{children}</ul>,
        ol: ({ children }) => <ol className="agt-md__ol">{children}</ol>,
        li: ({ children }) => <li>{children}</li>,
        h1: ({ children }) => <p className="agt-md__h1">{children}</p>,
        h2: ({ children }) => <p className="agt-md__h2">{children}</p>,
        h3: ({ children }) => <p className="agt-md__h3">{children}</p>,
        code: ({ children, className: codeClass }) =>
          codeClass ? (
            <code className="agt-md__code">{children}</code>
          ) : (
            <code className="agt-md__code agt-md__code--inline">
              {children}
            </code>
          ),
        pre: ({ children }) => <div className="agt-md__pre">{children}</div>,
        strong: ({ children }) => (
          <strong className="agt-md__strong">{children}</strong>
        ),
        em: ({ children }) => <em className="agt-md__em">{children}</em>,
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer" className="agt-md__a">
            {children}
          </a>
        ),
        // Never load it: a mail can make the model write an image address that
        // carries data to its host (ADR-0025 decision 12).
        img: ({ alt }) => (
          <span>{alt ? t("imageNamed", { alt }) : t("image")}</span>
        ),
        blockquote: ({ children }) => (
          <blockquote className="agt-md__quote">{children}</blockquote>
        ),
        table: ({ children }) => (
          <table className="agt-md__table">{children}</table>
        ),
        th: ({ children }) => <th className="agt-md__th">{children}</th>,
        td: ({ children }) => <td className="agt-md__td">{children}</td>,
      }}
    >
      {content}
    </ReactMarkdown>
  );
}

function ToolCallBubble({
  toolCall,
  streaming,
}: {
  toolCall: ToolCall;
  streaming: boolean;
}) {
  const t = useTexts(ASSISTANT_TEXTS);
  const [open, setOpen] = useState(true); // start expanded while streaming
  const done = toolCall.output !== undefined;

  // Auto-collapse when streaming ends
  const wasStreaming = useRef(streaming);
  useEffect(() => {
    if (wasStreaming.current && !streaming) setOpen(false);
    wasStreaming.current = streaming;
  }, [streaming]);

  return (
    <div className="agt-collapse--tool">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="agt-colla-hdr"
      >
        <span
          className={
            done
              ? "agt-colla-led agt-colla-led--green"
              : "agt-colla-led agt-colla-led--amber"
          }
          aria-hidden="true"
        />
        <span className="agt-colla-txt agt-colla-mono">{toolCall.tool}</span>
        <span className="agt-colla-chev" aria-hidden="true">
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <div className="agt-colla-body-tool">
          <div>
            <span className="agt-md__lbl">{t("toolInput")} </span>
            {JSON.stringify(toolCall.input, null, 2)}
          </div>
          {done && (
            <div>
              <span className="agt-md__lbl">{t("toolOutput")} </span>
              <span className="agt-md__out">
                {String(toolCall.output).slice(0, 400)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
