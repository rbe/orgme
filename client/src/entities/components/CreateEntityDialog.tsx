import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Btn, ChipGroup, Modal } from "@rbe/orgme-ui";
import { api, type EntityType } from "../../core/lib/api.ts";
import { useTexts } from "../../core/lib/language.ts";
import { ENTITY_TEXTS } from "../lib/entityTexts.ts";

/** Creates a person or a topic, then opens its page. */
export function CreateEntityDialog({ onClose }: { onClose: () => void }) {
  const t = useTexts(ENTITY_TEXTS);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const titleId = useId();
  const [name, setName] = useState("");
  const [type, setType] = useState<EntityType>("topic");

  const createMutation = useMutation({
    mutationFn: () => api.entities.create(name.trim(), type),
    onSuccess: (entity) => {
      qc.invalidateQueries({ queryKey: ["entities"] });
      navigate(`/entity/${entity.id}`);
    },
  });
  const ready = name.trim() !== "" && !createMutation.isPending;

  return (
    <Modal
      as="form"
      onClose={onClose}
      labelledBy={titleId}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) createMutation.mutate();
      }}
    >
      <h2 id={titleId}>{t("create")}</h2>
      <div className="entity-form">
        <label className="entity-field">
          <span>{t("name")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <ChipGroup
          label={t("filter")}
          options={[
            { value: "person", label: `@ ${t("person")}` },
            { value: "topic", label: `# ${t("topic")}` },
          ]}
          value={type}
          onChange={(value) => setType(value as EntityType)}
        />
      </div>
      <div className="ui-modal-actions">
        <Btn variant="secondary" onClick={onClose}>
          {t("cancel")}
        </Btn>
        <Btn type="submit" disabled={!ready}>
          {t("createSubmit")}
        </Btn>
      </div>
    </Modal>
  );
}
