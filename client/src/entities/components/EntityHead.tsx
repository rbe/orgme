import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Btn, PageHead, leaveWhenStored, useAutosave } from "@rbe/orgme-ui";
import { CloseButtons, SaveLine } from "../../core/components/SaveLine.tsx";
import { api, type Entity } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { useStoreWrite } from "../../core/lib/useStoreWrite.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { ENTITY_SIGIL, ENTITY_TEXTS } from "../lib/entityTexts.ts";

function RenameForm({
  entity,
  onDone,
}: {
  entity: Entity;
  onDone: () => void;
}) {
  const t = useTexts(ENTITY_TEXTS);
  const qc = useQueryClient();
  const [name, setName] = useState(entity.name);
  const write = useStoreWrite(async (changed: string) => {
    await api.entities.update(entity.id, { name: changed });
    void qc.invalidateQueries({ queryKey: ["entries", "entity", entity.id] });
    void qc.invalidateQueries({ queryKey: ["entities"] });
  });
  const save = useAutosave(name.trim() || null, write);
  const close = () => void leaveWhenStored(save, onDone);

  return (
    <form
      className="entity-tools"
      onSubmit={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      onBlur={save.onBlur}
    >
      <label className="entity-field entity-field--search">
        <span>{t("name")}</span>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <CloseButtons save={save} onDone={onDone} />
      <SaveLine save={save} invalid={t("nameMissing")} />
    </form>
  );
}

/** The name of the entity, with the controls to rename and to delete it. */
export function EntityHead({ entity }: { entity: Entity }) {
  const t = useTexts(ENTITY_TEXTS);
  const language = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [renaming, setRenaming] = useState(false);
  // The button that opened the form gets the focus back when the form closes.
  const actionsRef = useRef<HTMLDivElement>(null);
  const wasRenaming = useRef(false);
  useEffect(() => {
    if (wasRenaming.current && !renaming)
      actionsRef.current?.querySelector("button")?.focus();
    wasRenaming.current = renaming;
  }, [renaming]);
  const deleteMutation = useMutation({
    mutationFn: () => api.entities.delete(entity.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["entities"] });
      navigate("/entities");
    },
  });

  return (
    <PageHead
      title={
        <span className={`entity-title entity-title--${entity.type}`}>
          <span className="entity-sigil">{ENTITY_SIGIL[entity.type]}</span>
          {entity.name}
        </span>
      }
      sub={t("since", {
        type: t(entity.type),
        date: formatDate(entity.created_at, language),
      })}
    >
      {renaming ? (
        <RenameForm entity={entity} onDone={() => setRenaming(false)} />
      ) : (
        <div className="entity-actions" ref={actionsRef}>
          <Btn variant="secondary" size="sm" onClick={() => setRenaming(true)}>
            {t("rename")}
          </Btn>
          <Btn
            variant="secondary"
            size="sm"
            className="entity-delete"
            onClick={() => {
              if (confirm(t("confirmDelete", { name: entity.name })))
                deleteMutation.mutate();
            }}
          >
            {t("delete")}
          </Btn>
        </div>
      )}
    </PageHead>
  );
}
