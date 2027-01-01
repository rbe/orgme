import {
  DoneButtons,
  SAVE_LABELS,
  SaveState,
  type Autosave,
} from "@rbe/orgme-ui";
import { useLanguage, useTexts } from "../lib/language.ts";
import { SAVE_TEXTS } from "../lib/saveTexts.ts";

/** What `fetch` rejects with when no answer came, or none in time. */
const isUnanswered = (error: unknown) =>
  error instanceof TypeError || (error as Error)?.name === "TimeoutError";

/** Says whether a form without a save button is stored (ADR-2027-01-01-k7d of rbe/orgme-ui). */
export function SaveLine({
  save,
  invalid,
}: {
  save: Autosave;
  /** Why the form is not valid. */
  invalid?: string;
}) {
  const t = useTexts(SAVE_TEXTS);
  const problemText = (error: unknown) =>
    isUnanswered(error) ? t("noAnswer") : (error as Error).message;
  return (
    <SaveState
      save={save}
      labels={SAVE_LABELS[useLanguage()]}
      invalid={invalid}
      problemText={problemText}
    />
  );
}

/** „Fertig“, and a way out for a change that cannot be stored. */
export function CloseButtons({
  save,
  onDone,
}: {
  save: Autosave;
  onDone: () => void;
}) {
  return (
    <DoneButtons
      save={save}
      onDone={onDone}
      labels={SAVE_LABELS[useLanguage()]}
      size="sm"
    />
  );
}
