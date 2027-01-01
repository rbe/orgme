import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CAPTURE_TEXTS } from "../lib/captureTexts.ts";
import { useLanguage, useTexts, type Language } from "../lib/language.ts";
import { localDateKey } from "../../../../shared/src/kernel/dateKey.ts";

interface DatePickerProps {
  onSelect: (dateStr: string) => void;
  onClose: () => void;
  /** Escape inside the picker, which held the focus until then. */
  onEscape: () => void;
  initialDate?: string; // YYYY-MM-DD
}

const DAY_HEADERS: Readonly<Record<Language, readonly string[]>> = {
  de: ["M", "D", "M", "D", "F", "S", "S"],
  en: ["M", "T", "W", "T", "F", "S", "S"],
};

const isoDate = localDateKey;

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

function todayStr() {
  return isoDate(new Date());
}

export function DatePicker({
  onSelect,
  onClose,
  onEscape,
  initialDate,
}: DatePickerProps) {
  const t = useTexts(CAPTURE_TEXTS);
  const language = useLanguage();
  const ref = useRef<HTMLDivElement>(null);

  const parseInitial = () => {
    if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) {
      const [y, m] = initialDate.split("-").map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  };

  const [{ year, month }, setYearMonth] = useState(parseInitial);
  const today = todayStr();

  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [onClose]);

  function prevMonth() {
    setYearMonth(({ year, month }) => {
      if (month === 0) return { year: year - 1, month: 11 };
      return { year, month: month - 1 };
    });
  }

  function nextMonth() {
    setYearMonth(({ year, month }) => {
      if (month === 11) return { year: year + 1, month: 0 };
      return { year, month: month + 1 };
    });
  }

  // Build calendar grid — week starts Monday (1)
  // day 0 = Mon, ..., day 6 = Sun
  const firstDay = new Date(year, month, 1);
  // getDay(): 0=Sun,1=Mon,...,6=Sat → convert to Mon-first index
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const monthName = firstDay.toLocaleDateString(language, { month: "long" });

  function selectDay(day: number) {
    const mm = String(month + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    onSelect(`${year}-${mm}-${dd}`);
  }

  function dayStr(day: number) {
    const mm = String(month + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    return `${year}-${mm}-${dd}`;
  }

  return (
    <div
      ref={ref}
      className="dp"
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Escape") onEscape();
      }}
    >
      <div className="dp-nav">
        <button
          type="button"
          onClick={prevMonth}
          aria-label={t("previousMonth")}
          className="dp-nav-btn"
        >
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <span className="dp-title">
          {monthName} {year}
        </span>
        <button
          type="button"
          onClick={nextMonth}
          aria-label={t("nextMonth")}
          className="dp-nav-btn"
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="dp-quick">
        {[
          { label: t("today"), days: 0 },
          { label: t("tomorrow"), days: 1 },
          { label: "+3", days: 3 },
          {
            label: t("endOfWeek"),
            days: null,
            fn: () => {
              const d = new Date();
              const dow = d.getDay();
              const diff = dow <= 5 ? 5 - dow : 6;
              if (!diff) return addDays(d, 7);
              return addDays(d, diff);
            },
          },
          {
            label: t("endOfMonth"),
            days: null,
            fn: () =>
              new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0),
          },
        ].map(({ label, days, fn }) => {
          const date = fn ? fn() : addDays(new Date(), days!);
          const ds = isoDate(date);
          return (
            <button
              key={label}
              type="button"
              onClick={() => onSelect(ds)}
              className="dp-qbtn"
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="dp-grid-h">
        {DAY_HEADERS[language].map((h, i) => (
          <div key={i}>{h}</div>
        ))}
      </div>

      <div className="dp-grid">
        {cells.map((day, i) => {
          if (day === null) return <div key={i} />;
          const ds = dayStr(day);
          const isToday = ds === today;
          const isSelected = ds === initialDate;
          return (
            <button
              key={i}
              type="button"
              onClick={() => selectDay(day)}
              aria-pressed={isSelected}
              aria-current={isToday ? "date" : undefined}
              className={[
                "dp-day",
                isSelected ? "dp-day--selected" : "",
                isToday && !isSelected ? "dp-day--today" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
