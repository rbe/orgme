import { CalendarDays, Clock, RefreshCw } from "lucide-react";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import {
  formatWeekday,
  todayStr,
  weekdayNames,
} from "../../../../shared/src/journal/journalDates.ts";
import { DAY_MARKS, type CalendarDay, type DayMark } from "../lib/monthDays.ts";
import { DAY_TEXTS } from "../lib/dayTexts.ts";

/** The icons are the ones that an entry card shows for the same date. */
const MARK_ICON = { deadline: Clock, followUp: RefreshCw, event: CalendarDays };

function MarkIcon({ mark }: { mark: DayMark }) {
  const Icon = MARK_ICON[mark];
  return (
    <Icon
      size={12}
      className={`cal-mark cal-mark--${mark}`}
      aria-hidden="true"
    />
  );
}

function DayButton({
  day,
  shown,
  onSelect,
}: {
  day: CalendarDay;
  shown: boolean;
  onSelect: () => void;
}) {
  const t = useTexts(DAY_TEXTS);
  const language = useLanguage();
  const name = [
    formatWeekday(day.date, language),
    ...day.marks.map((mark) => t(mark)),
  ].join(", ");
  return (
    <button
      type="button"
      className="cal-day"
      aria-label={name}
      aria-pressed={shown}
      aria-current={day.date === todayStr() ? "date" : undefined}
      onClick={onSelect}
    >
      <span className="cal-day-num">{Number(day.date.slice(8))}</span>
      <span className="cal-marks">
        {day.marks.map((mark) => (
          <MarkIcon key={mark} mark={mark} />
        ))}
      </span>
    </button>
  );
}

function MarkLegend() {
  const t = useTexts(DAY_TEXTS);
  return (
    <ul className="cal-legend">
      {DAY_MARKS.map((mark) => (
        <li key={mark}>
          <MarkIcon mark={mark} /> {t(mark)}
        </li>
      ))}
    </ul>
  );
}

/** One month, Monday first. */
export function MonthGrid({
  days,
  shownDate,
  onSelect,
}: {
  days: CalendarDay[];
  shownDate: string;
  onSelect: (date: string) => void;
}) {
  const language = useLanguage();
  const daysBefore = (new Date(`${days[0].date}T00:00:00`).getDay() + 6) % 7;
  return (
    <div className="cal-month">
      <div className="cal-weekdays" aria-hidden="true">
        {weekdayNames(language).map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div className="cal-days">
        {days.map((day, i) => (
          <div
            key={day.date}
            style={i === 0 ? { gridColumnStart: daysBefore + 1 } : undefined}
          >
            <DayButton
              day={day}
              shown={day.date === shownDate}
              onSelect={() => onSelect(day.date)}
            />
          </div>
        ))}
      </div>
      <MarkLegend />
    </div>
  );
}
