import type { ICloudDate } from "../../../../shared/src/calendar/icloudTypes.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import { ENTRY_CARD_TEXTS } from "../../journal/lib/entryCardTexts.ts";
import { eventTimeText } from "../../journal/lib/eventTimeText.ts";
import { ICLOUD_TEXTS, type ICloudText } from "../lib/icloudTexts.ts";

const REASON_TEXT: Record<ICloudDate["reason"], ICloudText> = {
  series: "series",
  invitation: "invitation",
  calendar: "calendarOnly",
};

/** One date of iCloud that OrgMe only shows (ADR-2027-01-01-rs6 rule 5). */
export function ICloudDateRow({ date }: { date: ICloudDate }) {
  const t = useTexts(ICLOUD_TEXTS);
  const eventText = useTexts(ENTRY_CARD_TEXTS);
  const language = useLanguage();
  return (
    <div className="icloud-date">
      <p className="icloud-date-time">
        {eventTimeText(date, eventText, language)}
      </p>
      <p className="icloud-date-title">{date.title}</p>
      {date.location && <p>{date.location}</p>}
      <p className="icloud-date-note">
        {date.calendar} · {t(REASON_TEXT[date.reason])}
      </p>
    </div>
  );
}

/** One line that says that the dates of iCloud are missing. */
export function ICloudDatesFailed() {
  const t = useTexts(ICLOUD_TEXTS);
  return (
    <p className="icloud-error" role="status">
      {t("datesFailed")}
    </p>
  );
}
