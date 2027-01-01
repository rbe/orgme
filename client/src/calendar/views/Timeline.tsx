import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Btn, EmptyState, ErrorState, PageHead } from "@rbe/orgme-ui";
import { api, type Entry, type EntryType } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import { SubsystemSearchHits } from "../../subsystems/components/SubsystemSearchHits.tsx";
import { SubsystemTimelineItems } from "../../subsystems/components/SubsystemTimelineItems.tsx";
import {
  firstPageTo,
  nextPageTo,
  pageDays,
} from "../../subsystems/lib/timelineDays.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { localDateKey } from "../../../../shared/src/kernel/dateKey.ts";
import { DAY_TEXTS } from "../lib/dayTexts.ts";
import { timelineDays, type TimelineDay } from "../lib/timelineGroups.ts";

const PAGE = 30;

function DayBlock({ day }: { day: TimelineDay }) {
  const language = useLanguage();
  return (
    <section className="timeline-day">
      <h2 className="timeline-day-head">
        {formatDate(day.date, language)}
        <span className="timeline-day-count">
          {day.entries.length + day.items.length}
        </span>
      </h2>
      {day.entries.map((e) => (
        <EntryCard key={e.id} entry={e} />
      ))}
      <SubsystemTimelineItems items={day.items} />
    </section>
  );
}

function DayList({ days, empty }: { days: TimelineDay[]; empty: string }) {
  if (days.length === 0) return <EmptyState>{empty}</EmptyState>;
  return days.map((day) => <DayBlock key={day.date} day={day} />);
}

function LoadState({
  failed,
  reload,
}: {
  failed: boolean;
  reload: () => void;
}) {
  const t = useTexts(DAY_TEXTS);
  return failed ? (
    <ErrorState retryLabel={t("reload")} onRetry={reload}>
      {t("failed")}
    </ErrorState>
  ) : (
    <p role="status">{t("loading")}</p>
  );
}

/** What the search field of the shell finds, in OrgMe and in the subsystems. */
function SearchHits({ q, type }: { q: string; type: EntryType | "" }) {
  const t = useTexts(DAY_TEXTS);
  const { data, isError, refetch } = useQuery({
    queryKey: ["search", q, type],
    queryFn: () => api.search(q, type || undefined),
  });
  return (
    <>
      <SubsystemSearchHits q={q} />
      {data ? (
        <DayList days={timelineDays(data, [])} empty={t("noHits", { q })} />
      ) : (
        <LoadState failed={isError} reload={() => void refetch()} />
      )}
    </>
  );
}

/** All entries, `PAGE` at a time, with the records of the subsystems. */
function EntryPages({ type }: { type: EntryType | "" }) {
  const t = useTexts(DAY_TEXTS);
  // The upper day of each older page, for the records of the subsystems.
  const [olderTops, setOlderTops] = useState<string[]>([]);
  const offset = olderTops.length * PAGE;

  const { data, isError, isPlaceholderData, refetch } = useQuery<Entry[]>({
    queryKey: ["entries", "timeline", type, offset],
    queryFn: () =>
      api.entries.list({ type: type || undefined, limit: PAGE, offset }),
    placeholderData: (prev) => prev,
  });

  // The records of the subsystems on the days of this page (rule 14 of
  // rbe/orgme-contract). A filter shows only entries of OrgMe.
  const dates = (data ?? []).map((e) => e.date);
  const isFull = dates.length === PAGE;
  const pageTo = olderTops.at(-1) ?? firstPageTo(dates, localDateKey());
  const days = pageDays(dates, isFull, pageTo);
  const { data: subsystemDays } = useQuery({
    queryKey: ["subsystem-timeline", days.from, days.to],
    queryFn: () => api.subsystems.timeline(days.from, days.to),
    enabled: !type && data !== undefined && !isPlaceholderData,
  });

  const empty = offset > 0 ? "noOlder" : type ? "noneOfType" : "noEntries";
  return (
    <>
      {data ? (
        <DayList
          days={timelineDays(data, type ? [] : (subsystemDays?.items ?? []))}
          empty={t(empty)}
        />
      ) : (
        <LoadState failed={isError} reload={() => void refetch()} />
      )}
      <div className="timeline-pages">
        <Btn
          variant="secondary"
          disabled={offset === 0}
          aria-label={t("newerEntries")}
          onClick={() => setOlderTops((tops) => tops.slice(0, -1))}
        >
          <ChevronLeft size={14} aria-hidden="true" />
          {t("newer")}
        </Btn>
        <Btn
          variant="secondary"
          disabled={!isFull || isPlaceholderData}
          aria-label={t("olderEntries")}
          onClick={() => setOlderTops((tops) => [...tops, nextPageTo(days)])}
        >
          {t("older")}
          <ChevronRight size={14} aria-hidden="true" />
        </Btn>
      </div>
    </>
  );
}

function TimelinePage() {
  const t = useTexts(DAY_TEXTS);
  const [searchParams] = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const type = (searchParams.get("type") ?? "") as EntryType | "";
  const isSearch = q.length > 1;
  return (
    <div className="timeline-page">
      <PageHead
        title={t("timeline")}
        sub={isSearch ? t("searchFor", { q }) : undefined}
      />
      {isSearch ? (
        <SearchHits q={q} type={type} />
      ) : (
        // A new filter starts at the first page.
        <EntryPages key={type} type={type} />
      )}
    </div>
  );
}

/** „Timeline“: all entries by day, or the hits of the search. */
export function Timeline() {
  return (
    <DesignView>
      <TimelinePage />
    </DesignView>
  );
}
