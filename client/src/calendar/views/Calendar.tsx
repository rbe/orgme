import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Btn, EmptyState, ErrorState, PageHead } from "@rbe/orgme-ui";
import { api } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { EntryCard } from "../../journal/components/EntryCard.tsx";
import {
  daysInMonth,
  formatMonth,
  formatWeekday,
  monthStr,
  todayStr,
} from "../../../../shared/src/journal/journalDates.ts";
import type { ICloudDate } from "../../../../shared/src/calendar/icloudTypes.ts";
import {
  ICloudDateRow,
  ICloudDatesFailed,
} from "../components/ICloudDateRow.tsx";
import { ICloudSync } from "../components/ICloudSync.tsx";
import { MonthGrid } from "../components/MonthGrid.tsx";
import { DAY_TEXTS } from "../lib/dayTexts.ts";
import {
  calendarDay,
  datesOn,
  offsetMonth,
  type CalendarDay,
} from "../lib/monthDays.ts";
import { useICloudDates } from "../lib/useICloudDates.ts";

/** The dates of a month key (`YYYY-MM`). */
function monthDates(month: string): string[] {
  const [year, number] = month.split("-").map(Number);
  return Array.from(
    { length: daysInMonth(year, number - 1) },
    (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
  );
}

function MonthSwitch({
  month,
  onChange,
}: {
  month: string;
  onChange: (month: string) => void;
}) {
  const t = useTexts(DAY_TEXTS);
  const language = useLanguage();
  return (
    <div className="cal-switch">
      <Btn
        variant="secondary"
        size="sm"
        aria-label={t("previousMonth")}
        onClick={() => onChange(offsetMonth(month, -1))}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </Btn>
      <span className="cal-month-name" aria-live="polite">
        {formatMonth(month, language)}
      </span>
      <Btn
        variant="secondary"
        size="sm"
        aria-label={t("nextMonth")}
        onClick={() => onChange(offsetMonth(month, 1))}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </Btn>
      <Btn variant="secondary" size="sm" onClick={() => onChange(monthStr())}>
        {t("today")}
      </Btn>
    </div>
  );
}

function DayEntries({
  day,
  dates,
  datesArrived,
  isLoading,
}: {
  day: CalendarDay;
  dates: ICloudDate[];
  datesArrived: boolean;
  isLoading: boolean;
}) {
  const t = useTexts(DAY_TEXTS);
  const language = useLanguage();
  const title = formatWeekday(day.date, language);
  return (
    <section className="cal-entries" aria-label={title}>
      <h2 className="ui-section-title">{title}</h2>
      {isLoading ? (
        <p role="status">{t("loading")}</p>
      ) : day.entries.length === 0 && dates.length === 0 ? (
        datesArrived && <EmptyState>{t("nothingHere")}</EmptyState>
      ) : (
        <>
          {dates.map((d, i) => (
            <ICloudDateRow key={i} date={d} />
          ))}
          {day.entries.map((e) => (
            <EntryCard key={e.id} entry={e as never} showDate />
          ))}
        </>
      )}
    </section>
  );
}

function CalendarPage() {
  const t = useTexts(DAY_TEXTS);
  const [month, setMonth] = useState(() => monthStr());
  const [selected, setSelected] = useState<string | null>(null);
  const { data, isError, refetch } = useQuery({
    queryKey: ["calendar", month],
    queryFn: () => api.calendar(month),
  });

  const keys = monthDates(month);
  const icloud = useICloudDates(keys[0], keys[keys.length - 1]);
  const { dates } = icloud;
  const days = keys.map((date) => calendarDay(date, data ?? [], dates));
  const today = todayStr();
  const shown =
    days.find((d) => d.date === selected) ??
    days.find((d) => d.date === today) ??
    days[0];

  function reload() {
    void refetch();
    void icloud.refetch();
  }

  function showMonth(next: string) {
    setMonth(next);
    setSelected(null);
  }

  return (
    <div className="cal-page design-view-fill">
      <PageHead title={t("calendar")} />
      <ICloudSync />
      <MonthSwitch month={month} onChange={showMonth} />
      {icloud.failed && <ICloudDatesFailed />}
      {isError && !data ? (
        <ErrorState retryLabel={t("reload")} onRetry={reload}>
          {t("failed")}
        </ErrorState>
      ) : (
        <div className="cal-body">
          <MonthGrid
            days={days}
            shownDate={shown.date}
            onSelect={setSelected}
          />
          <DayEntries
            day={shown}
            dates={datesOn(shown.date, dates)}
            datesArrived={icloud.arrived}
            isLoading={!data}
          />
        </div>
      )}
    </div>
  );
}

/** „Kalender“: the deadlines, follow-ups, and events of one month. */
export function Calendar() {
  return (
    <DesignView>
      <CalendarPage />
    </DesignView>
  );
}
