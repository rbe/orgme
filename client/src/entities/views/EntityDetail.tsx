import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, ErrorState, KPI, KPIRow, Tabs } from "@rbe/orgme-ui";
import {
  api,
  type Entity,
  type EntityCounts,
  type EntryType,
} from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useTexts } from "../../core/lib/language.ts";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import { EntityHead } from "../components/EntityHead.tsx";
import { LinkedPersons } from "../components/LinkedPersons.tsx";
import { ENTITY_SIGIL, ENTITY_TEXTS } from "../lib/entityTexts.ts";

const TABS = ["all", "tasks", "notes"] as const;
type Tab = (typeof TABS)[number];

const TAB_ENTRY_TYPE: Record<Tab, EntryType | undefined> = {
  all: undefined,
  tasks: "task",
  notes: "note",
};

const TAB_EMPTY = {
  all: "noEntries",
  tasks: "noTasks",
  notes: "noNotes",
} as const;

/** The most entries that a tab shows. The numbers count all of them. */
const LIST_LIMIT = 100;

function useEntriesOf(entityId: string, tab: Tab) {
  return useQuery({
    queryKey: ["entries", "entity", entityId, tab],
    queryFn: () =>
      api.entries.list({
        entityId,
        type: TAB_ENTRY_TYPE[tab],
        limit: LIST_LIMIT,
      }),
  });
}

function EntityNumbers({ counts }: { counts: EntityCounts }) {
  const t = useTexts(ENTITY_TEXTS);
  return (
    <KPIRow>
      <KPI label={t("total")} value={counts.entries} />
      <KPI label={t("openTasks")} value={counts.openTasks} />
      <KPI label={t("doneTasks")} value={counts.finishedTasks} />
    </KPIRow>
  );
}

function EntityEntries({ entity, tab }: { entity: Entity; tab: Tab }) {
  const t = useTexts(ENTITY_TEXTS);
  const { data: entries, isLoading, refetch } = useEntriesOf(entity.id, tab);

  if (isLoading) return <p role="status">{t("loadingEntries")}</p>;
  if (!entries)
    return (
      <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
        {t("entriesFailed")}
      </ErrorState>
    );
  if (entries.length === 0)
    return (
      <EmptyState>
        {t(TAB_EMPTY[tab], { name: ENTITY_SIGIL[entity.type] + entity.name })}
      </EmptyState>
    );
  return (
    <div className="entity-entries">
      {entries.length === LIST_LIMIT && (
        <p className="entity-limit">{t("newestOnly", { count: LIST_LIMIT })}</p>
      )}
      {entries.map((entry) => (
        <EntryCard key={entry.id} entry={entry} showDate />
      ))}
    </div>
  );
}

function EntityPage({ id }: { id: string }) {
  const t = useTexts(ENTITY_TEXTS);
  const [tab, setTab] = useState<Tab>("all");
  const {
    data: entity,
    isLoading,
    refetch,
  } = useQuery({
    // Below "entries": a write to an entry changes the counts.
    queryKey: ["entries", "entity", id],
    queryFn: () => api.entities.get(id),
  });

  if (isLoading) return <p role="status">{t("loadingOne")}</p>;
  if (!entity)
    return (
      <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
        {t("oneFailed")}
      </ErrorState>
    );

  return (
    <>
      <EntityHead entity={entity} />
      <EntityNumbers counts={entity.counts} />
      {entity.type === "person" && <LinkedPersons id={entity.id} />}
      <Tabs
        label={t("entries")}
        tabs={TABS.map((value) => ({ id: value, label: t(value) }))}
        selected={tab}
        onSelect={(value) => setTab(value as Tab)}
      >
        <EntityEntries entity={entity} tab={tab} />
      </Tabs>
    </>
  );
}

function BackLink() {
  const t = useTexts(ENTITY_TEXTS);
  return (
    <Link to="/entities">
      <span aria-hidden="true">← </span>
      {t("back")}
    </Link>
  );
}

/** One person or topic, with the entries that mention it. */
export function EntityDetail() {
  const { id = "" } = useParams<{ id: string }>();
  return (
    <DesignView>
      <div className="entity-page">
        <BackLink />
        <EntityPage key={id} id={id} />
      </div>
    </DesignView>
  );
}
