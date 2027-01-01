import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Trash2 } from "lucide-react";
import {
  Btn,
  ChipGroup,
  EmptyState,
  ErrorState,
  PageHead,
} from "@rbe/orgme-ui";
import { api, type Entity, type EntityType } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { CreateEntityDialog } from "../components/CreateEntityDialog.tsx";
import { ENTITY_SIGIL, ENTITY_TEXTS } from "../lib/entityTexts.ts";

function EntityRow({ entity }: { entity: Entity }) {
  const t = useTexts(ENTITY_TEXTS);
  const language = useLanguage();
  const qc = useQueryClient();
  const deleteMutation = useMutation({
    mutationFn: () => api.entities.delete(entity.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["entities"] }),
  });

  return (
    <li className={`entity-row entity-row--${entity.type}`}>
      <Link to={`/entity/${entity.id}`} className="entity-row-link">
        <span className="entity-row-name">
          <span className="entity-sigil">{ENTITY_SIGIL[entity.type]}</span>
          {entity.name}
        </span>
        <span className="entity-row-meta">{t(entity.type)}</span>
        <span className="entity-row-meta">
          {formatDate(entity.created_at, language)}
        </span>
      </Link>
      <Btn
        variant="ghost"
        size="sm"
        className="entity-row-delete"
        aria-label={t("deleteNamed", { name: entity.name })}
        onClick={() => {
          if (confirm(t("confirmDelete", { name: entity.name })))
            deleteMutation.mutate();
        }}
      >
        <Trash2 size={14} aria-hidden="true" />
      </Btn>
    </li>
  );
}

function EntityList() {
  const t = useTexts(ENTITY_TEXTS);
  const [type, setType] = useState<EntityType | "">("");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const {
    data: entities,
    isLoading,
    refetch,
  } = useQuery<Entity[]>({
    queryKey: ["entities", type, search],
    queryFn: () =>
      api.entities.list({ type: type || undefined, q: search || undefined }),
    placeholderData: (prev) => prev,
  });

  return (
    <div className="entity-page">
      <PageHead title={t("title")} />

      <div className="entity-tools">
        <label className="entity-field entity-field--search">
          <span>{t("searchLabel")}</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <Btn onClick={() => setCreating(true)}>{t("create")}</Btn>
      </div>
      <ChipGroup
        label={t("filter")}
        allLabel={t("all")}
        options={[
          { value: "person", label: t("persons") },
          { value: "topic", label: t("topics") },
        ]}
        value={type}
        onChange={(value) => setType(value as EntityType | "")}
      />

      {isLoading ? (
        <p role="status">{t("loading")}</p>
      ) : !entities ? (
        <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
          {t("listFailed")}
        </ErrorState>
      ) : entities.length === 0 ? (
        <EmptyState>
          {search ? t("noHits", { search }) : t(type ? "noneOfKind" : "empty")}
        </EmptyState>
      ) : (
        <ul className="entity-list">
          {entities.map((entity) => (
            <EntityRow key={entity.id} entity={entity} />
          ))}
        </ul>
      )}

      {creating && <CreateEntityDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

/** „Entitäten“: the persons and topics that entries mention. */
export function EntityManager() {
  return (
    <DesignView>
      <EntityList />
    </DesignView>
  );
}
