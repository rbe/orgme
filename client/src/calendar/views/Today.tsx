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
import type { ICloudDate } from "../../../../shared/src/calendar/icloudTypes.ts";
import {
  ICloudDateRow,
  ICloudDatesFailed,
} from "../components/ICloudDateRow.tsx";
import { DAY_TEXTS } from "../lib/dayTexts.ts";
import { dueEntriesQuery, type DueEntries } from "../lib/dueToday.ts";
import { useICloudDates } from "../lib/useICloudDates.ts";

const REFRESH_MS = 15_000;
const NOTHING_DUE: DueEntries = { overdue: [], dueToday: [], followUps: [] };

function EntryStack({ entries }: { entries: Entry[] }) {
  return (
    <div className="today-stack">
      {entries.map((entry) => (
        <EntryCard key={entry.id} entry={entry} />
      ))}
    </div>
  );
}

function TodaySection({
  title,
  entries,
  dates = [],
}: {
  title: string;
  entries: Entry[];
  /** The dates of iCloud that OrgMe only shows. They stand before the entries. */
  dates?: ICloudDate[];
}) {
  const count = entries.length + dates.length;
  if (count === 0) return null;
  return (
    <section>
      <h2 className="ui-section-title">
        {title} <span className="today-count">({count})</span>
      </h2>
      {dates.length > 0 && (
        <div className="today-stack today-dates">
          {dates.map((date, i) => (
            <ICloudDateRow key={i} date={date} />
          ))}
        </div>
      )}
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
  due,
  dates,
  datesArrived,
  complete,
}: {
  dates: ICloudDate[];
  datesArrived: boolean;
  captured: Entry[];
  due: DueEntries;
  /** False when one of the reads failed. Then no text says "nothing". */
  complete: boolean;
}) {
  const t = useTexts(DAY_TEXTS);
  const events = captured.filter((e) => e.type === "event");
  // An event of today that is also due today shows once, as an event.
  const eventIds = new Set(events.map((e) => e.id));
  const isNoEvent = (e: Entry) => !eventIds.has(e.id);
  const open = due.dueToday.filter(isNoEvent);
  const followUps = due.followUps.filter(isNoEvent);
  // What stands in a section is not listed a second time below it. That holds
  // for each repeating task that OrgMe adds today.
  const shown = [...due.overdue, ...open, ...followUps];
  const shownIds = new Set(shown.map((e) => e.id));
  const alsoCaptured = captured.filter((e) => !shownIds.has(e.id));
  const nothingDue =
    shown.length === 0 && events.length === 0 && dates.length === 0;

  // No text says "nothing" before each read has answered.
  const mayBeEmpty = complete && datesArrived && nothingDue;

  if (mayBeEmpty && captured.length === 0)
    return <EmptyState>{t("nothingToday")}</EmptyState>;
  return (
    <>
      <TodaySection title={t("overdue")} entries={due.overdue} />
      <TodaySection title={t("dueToday")} entries={open} />
      <TodaySection title={t("followUps")} entries={followUps} />
      <TodaySection title={t("events")} entries={events} dates={dates} />
      {mayBeEmpty && <EmptyState>{t("nothingDue")}</EmptyState>}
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
    ...dueEntriesQuery(today),
    refetchInterval: REFRESH_MS,
  });

  const icloud = useICloudDates(today, today);
  const complete = !!captured.data && !!due.data;

  function reload() {
    void captured.refetch();
    void due.refetch();
    void icloud.refetch();
  }

  return (
    <div className="today-page">
      <PageHead title={t("today")} sub={formatDate(today, language)} />
      {captured.isLoading || due.isLoading ? (
        <p role="status">{t("loading")}</p>
      ) : (
        <>
          {!complete && (
            <ErrorState retryLabel={t("reload")} onRetry={reload}>
              {t("failed")}
            </ErrorState>
          )}
          {icloud.failed && <ICloudDatesFailed />}
          <TodayEntries
            captured={captured.data ?? []}
            due={due.data ?? NOTHING_DUE}
            dates={icloud.dates}
            datesArrived={icloud.arrived}
            complete={complete}
          />
        </>
      )}
    </div>
  );
}

/** „Heute“: what is overdue, what is due today, the follow-ups, the events of today, and what came in today. */
export function Today() {
  return (
    <DesignView>
      <TodayPage />
    </DesignView>
  );
}
