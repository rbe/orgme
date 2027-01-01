import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { EmptyState, ErrorState, PageHead } from "@rbe/orgme-ui";
import { api, type Entry } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import {
  formatDate,
  todayStr,
} from "../../../../shared/src/journal/journalDates.ts";
import { addDaysToKey } from "../../../../shared/src/kernel/dateKey.ts";
import { DAY_TEXTS } from "../lib/dayTexts.ts";

const REFRESH_MS = 15_000;

function EntryStack({ entries }: { entries: Entry[] }) {
  return (
    <div className="today-stack">
      {entries.map((entry) => (
        <EntryCard key={entry.id} entry={entry} />
      ))}
    </div>
  );
}

function TodaySection({ title, entries }: { title: string; entries: Entry[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h2 className="ui-section-title">
        {title} <span className="today-count">({entries.length})</span>
      </h2>
      <EntryStack entries={entries} />
    </section>
  );
}

function CapturedToday({ entries }: { entries: Entry[] }) {
  const t = useTexts(DAY_TEXTS);
  const [open, setOpen] = useState(false);
  return (
    <section className="today-captured">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="today-captured-toggle"
      >
        <ChevronRight size={14} aria-hidden="true" />
        <span>{t("capturedToday")}</span>
        <span className="today-count">({entries.length})</span>
      </button>
      {open && <EntryStack entries={entries} />}
    </section>
  );
}

function TodayEntries({
  captured,
  overdue,
  due,
  complete,
}: {
  captured: Entry[];
  overdue: Entry[];
  due: Entry[];
  /** False when one of the reads failed. Then no text says "nothing". */
  complete: boolean;
}) {
  const t = useTexts(DAY_TEXTS);
  const events = captured.filter((e) => e.type === "event");
  // An event of today that is also due today shows once, as an event.
  const eventIds = new Set(events.map((e) => e.id));
  const open = due.filter(
    (e) => e.status !== "finished" && !eventIds.has(e.id),
  );
  // What stands under "due today" is not listed a second time below it. That
  // holds for each repeating task that OrgMe adds today.
  const openIds = new Set(open.map((e) => e.id));
  const alsoCaptured = captured.filter((e) => !openIds.has(e.id));
  const nothingDue =
    overdue.length === 0 && open.length === 0 && events.length === 0;

  if (complete && nothingDue && captured.length === 0)
    return <EmptyState>{t("nothingToday")}</EmptyState>;
  return (
    <>
      <TodaySection title={t("overdue")} entries={overdue} />
      <TodaySection title={t("dueToday")} entries={open} />
      <TodaySection title={t("events")} entries={events} />
      {complete && nothingDue && <EmptyState>{t("nothingDue")}</EmptyState>}
      {alsoCaptured.length > 0 && <CapturedToday entries={alsoCaptured} />}
    </>
  );
}

function TodayPage() {
  const t = useTexts(DAY_TEXTS);
  const language = useLanguage();
  const today = todayStr();
  const captured = useQuery({
    queryKey: ["entries", "today", today],
    queryFn: () => api.entries.list({ date: today }),
    refetchInterval: REFRESH_MS,
  });
  const due = useQuery({
    queryKey: ["entries", "deadline", today],
    queryFn: () => api.entries.list({ deadline: today }),
    refetchInterval: REFRESH_MS,
  });
  // Only tasks: a note or an event has no way to be finished.
  const overdue = useQuery({
    queryKey: ["entries", "overdue", today],
    queryFn: () =>
      api.entries.list({ type: "task", dueUntil: addDaysToKey(today, -1) }),
    refetchInterval: REFRESH_MS,
  });

  const complete = !!captured.data && !!due.data && !!overdue.data;

  function reload() {
    void captured.refetch();
    void due.refetch();
    void overdue.refetch();
  }

  return (
    <div className="today-page">
      <PageHead title={t("today")} sub={formatDate(today, language)} />
      {captured.isLoading || due.isLoading || overdue.isLoading ? (
        <p role="status">{t("loading")}</p>
      ) : (
        <>
          {!complete && (
            <ErrorState retryLabel={t("reload")} onRetry={reload}>
              {t("failed")}
            </ErrorState>
          )}
          <TodayEntries
            captured={captured.data ?? []}
            overdue={overdue.data ?? []}
            due={due.data ?? []}
            complete={complete}
          />
        </>
      )}
    </div>
  );
}

/** „Heute“: what is overdue, what is due today, the events of today, and what came in today. */
export function Today() {
  return (
    <DesignView>
      <TodayPage />
    </DesignView>
  );
}
