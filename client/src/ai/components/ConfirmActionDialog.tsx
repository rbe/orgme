import { useState } from "react";
import { Btn, Modal } from "@rbe/orgme-ui";
import { api } from "../../core/lib/api.ts";
import { useTexts } from "../../core/lib/language.ts";
import { ASSISTANT_TEXTS } from "../lib/assistantTexts.ts";
import type { ConfirmAction } from "../../core/lib/api.ts";

interface Props {
  action: ConfirmAction;
  /** The line for the transcript, once the owner has answered. */
  onAnswered: (line: string) => void;
}

/** A value as the dialog shows it: strings as they are, everything else as JSON. */
function shownValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

/**
 * The owner's confirmation of a tool that reaches the internet (W-39), of a
 * subsystem or of the AI service. „Ausführen“ runs the tool, „Abbrechen“, Escape and a click on the
 * backdrop drop it and send nothing.
 */
export function ConfirmActionDialog({ action, onAnswered }: Props) {
  const t = useTexts(ASSISTANT_TEXTS);
  const { tool } = action;
  const [running, setRunning] = useState(false);
  const titleId = `confirm-action-${action.id}`;

  async function run() {
    setRunning(true);
    let line: string;
    try {
      const result = await api.ai.confirmAction(action.id);
      if (!result.ok) line = t("failed", { tool, detail: result.text });
      else if (action.inAnswer) line = t("confirmed", { tool });
      else line = `${tool}: ${result.text}`;
    } catch (err) {
      line = t("failed", { tool, detail: errorText(err) });
    }
    onAnswered(line);
  }

  async function cancel() {
    // While the confirm request runs, the answer is already given.
    if (running) return;
    // Nothing is sent either way: only „Ausführen“ runs the tool, and the
    // server drops a waiting call after 10 minutes. A failed cancel request
    // is still named in the line.
    let line = t("cancelled", { tool });
    try {
      await api.ai.cancelAction(action.id);
    } catch (err) {
      line = t("cancelUnconfirmed", { tool, detail: errorText(err) });
    }
    onAnswered(line);
  }

  const args = Object.entries(action.args);

  return (
    <Modal onClose={cancel} labelledBy={titleId}>
      <h2 id={titleId}>{t("confirmTitle")}</h2>
      <div className="agt-confirm">
        <p>
          {action.inAnswer
            ? t("confirmTextAi")
            : t("confirmText", { subsystem: action.subsystem })}
        </p>
        <p className="agt-confirm-tool">{tool}</p>
        <p>{action.description}</p>
        {args.length > 0 && (
          <ul className="agt-confirm-args">
            {args.map(([key, value]) => (
              <li key={key}>
                <span className="agt-md__lbl">{key}:</span> {shownValue(value)}
              </li>
            ))}
          </ul>
        )}
        {action.hosts.length > 0 && (
          <p>{t("target", { hosts: action.hosts.join(", ") })}</p>
        )}
      </div>
      <div className="ui-modal-actions">
        <Btn variant="secondary" onClick={() => void cancel()}>
          {t("cancel")}
        </Btn>
        <Btn onClick={() => void run()} disabled={running}>
          {t("run")}
        </Btn>
      </div>
    </Modal>
  );
}
