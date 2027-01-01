import type { ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Btn, EmptyState, ErrorState, PageHead } from "@rbe/orgme-ui";
import { api } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { RECYCLE_TEXTS } from "../lib/recycleTexts.ts";

const LABEL_LENGTH = 60;

/** The first line of an item, short enough for the name of a button. */
function shortName(name: string): string {
  const line = name.trim().split("\n")[0];
  return line.length > LABEL_LENGTH
    ? `${line.slice(0, LABEL_LENGTH).trimEnd()}…`
    : line;
}

function RecycleRow({
  name,
  meta,
  onRestore,
  onPurge,
}: {
  name: string;
  meta: string;
  onRestore: () => Promise<unknown>;
  onPurge: () => Promise<unknown>;
}) {
  const t = useTexts(RECYCLE_TEXTS);
  const qc = useQueryClient();
  // An item that comes back can show in every view.
  const onSuccess = () => qc.invalidateQueries();
  const restore = useMutation({ mutationFn: onRestore, onSuccess });
  const purge = useMutation({ mutationFn: onPurge, onSuccess });
  const busy = restore.isPending || purge.isPending;

  return (
    <li className="recycle-row">
      <div className="recycle-body">
        <p className="recycle-name">{name}</p>
        <p className="recycle-meta">{meta}</p>
      </div>
      <Btn
        variant="secondary"
        size="sm"
        disabled={busy}
        aria-label={t("restoreNamed", { name: shortName(name) })}
        onClick={() => restore.mutate()}
      >
        {t("restore")}
      </Btn>
      <Btn
        variant="ghost"
        size="sm"
        className="recycle-purge"
        disabled={busy}
        aria-label={t("purgeNamed", { name: shortName(name) })}
        onClick={() => {
          if (confirm(t("confirmPurge"))) purge.mutate();
        }}
      >
        {t("purge")}
      </Btn>
    </li>
  );
}

function RecycleSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="ui-section-title">{title}</h2>
      <ul className="recycle-list">{children}</ul>
    </section>
  );
}

function RecyclePage() {
  const t = useTexts(RECYCLE_TEXTS);
  const language = useLanguage();
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["recycle"],
    queryFn: api.recycle,
  });
  const entries = data?.entries ?? [];
  const entities = data?.entities ?? [];
  const count = entries.length + entities.length;

  return (
    <div className="recycle-page">
      <PageHead
        title={t("title")}
        sub={count > 0 ? t("count", { count }) : undefined}
      />

      {isLoading ? (
        <p role="status">{t("loading")}</p>
      ) : !data ? (
        <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
          {t("failed")}
        </ErrorState>
      ) : (
        count === 0 && <EmptyState>{t("empty")}</EmptyState>
      )}

      {entries.length > 0 && (
        <RecycleSection title={t("entries", { count: entries.length })}>
          {entries.map((e) => (
            <RecycleRow
              key={e.id}
              name={e.content}
              meta={`${t(e.type)} · ${formatDate(e.date, language)}`}
              onRestore={() => api.entries.restore(e.id)}
              onPurge={() => api.entries.purge(e.id)}
            />
          ))}
        </RecycleSection>
      )}
      {entities.length > 0 && (
        <RecycleSection title={t("entities", { count: entities.length })}>
          {entities.map((e) => (
            <RecycleRow
              key={e.id}
              name={e.name}
              meta={`${t(e.type)} · ${formatDate(e.created_at, language)}`}
              onRestore={() => api.entities.restore(e.id)}
              onPurge={() => api.entities.purge(e.id)}
            />
          ))}
        </RecycleSection>
      )}

      {count > 0 && <p className="recycle-hint">{t("hint")}</p>}
    </div>
  );
}

/** „Papierkorb“: deleted entries and entities, to restore or delete for good. */
export function RecycleBin() {
  return (
    <DesignView>
      <RecyclePage />
    </DesignView>
  );
}
