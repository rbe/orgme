import { useId, useRef } from "react";
import { X } from "lucide-react";
import { Btn, Modal, mayLeave, type Autosave } from "@rbe/orgme-ui";
import type { Entry } from "../../../../shared/src/kernel/types.ts";
import { useTexts } from "../../core/lib/language.ts";
import { ENTRY_CARD_TEXTS } from "../lib/entryCardTexts.ts";
import { EntryCard } from "./EntryCard.tsx";

interface EntryModalProps {
  entry: Entry;
  onClose: () => void;
}

/** One entry in full. Its look needs a parent `DesignView`. */
export function EntryModal({ entry, onClose }: EntryModalProps) {
  const t = useTexts(ENTRY_CARD_TEXTS);
  const titleId = useId();
  const save = useRef<Autosave | null>(null);
  async function close() {
    if (await mayLeave(save)) onClose();
  }
  return (
    <Modal
      onClose={() => void close()}
      labelledBy={titleId}
      panelClassName="entry-modal"
    >
      <div className="entry-modal-head">
        <h2 id={titleId}>{t(entry.type)}</h2>
        <Btn
          variant="ghost"
          size="sm"
          onClick={() => void close()}
          aria-label={t("closeEntry")}
        >
          <X size={16} aria-hidden="true" />
        </Btn>
      </div>
      <EntryCard entry={entry} showDate expandView saveRef={save} />
    </Modal>
  );
}
