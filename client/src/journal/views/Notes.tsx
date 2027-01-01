import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, ErrorState, PageHead } from "@rbe/orgme-ui";
import { api, type Entry } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useTexts } from "../../core/lib/language.ts";
import { NoteCard } from "../components/NoteCard.tsx";
import { noteGroups, type NoteGroup } from "../lib/noteGroups.ts";
import { NOTE_TEXTS } from "../lib/noteTexts.ts";

function TopicSection({ topic, notes }: NoteGroup) {
  const t = useTexts(NOTE_TEXTS);
  return (
    <section className="notes-topic">
      <h2 className="ui-section-title">
        {topic ? `#${topic.name}` : t("noTopic")}{" "}
        <span className="notes-count">({notes.length})</span>
      </h2>
      {notes.map((note) => (
        <NoteCard key={note.id} note={note} />
      ))}
    </section>
  );
}

function NoteList({ notes }: { notes: Entry[] }) {
  const t = useTexts(NOTE_TEXTS);
  const groups = useMemo(() => noteGroups(notes), [notes]);
  if (groups.length === 0) return <EmptyState>{t("empty")}</EmptyState>;
  return groups.map((group) => (
    <TopicSection key={group.topic?.id ?? ""} {...group} />
  ));
}

function NotesPage() {
  const t = useTexts(NOTE_TEXTS);
  const { data, isError, refetch } = useQuery({
    queryKey: ["entries", "notes"],
    queryFn: () => api.entries.list({ type: "note" }),
  });
  return (
    <div className="notes-page">
      <PageHead title={t("title")} sub={t("sub")} />
      {data ? (
        <NoteList notes={data} />
      ) : isError ? (
        <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
          {t("failed")}
        </ErrorState>
      ) : (
        <p role="status">{t("loading")}</p>
      )}
    </div>
  );
}

/** „Notizen“: every note, by topic. */
export function Notes() {
  return (
    <DesignView>
      <NotesPage />
    </DesignView>
  );
}
