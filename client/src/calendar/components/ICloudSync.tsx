import { useId } from "react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Btn } from "@rbe/orgme-ui";
import type {
  ICloudChoice,
  ICloudConflict,
  ICloudStatus,
  SyncedEvent,
} from "../../../../shared/src/calendar/icloudTypes.ts";
import {
  isWholeDays,
  readEventLength,
} from "../../../../shared/src/journal/eventLength.ts";
import { formatDate } from "../../../../shared/src/journal/journalDates.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import {
  ICLOUD_KEY,
  ICLOUD_STATUS_KEY,
  ICLOUD_SYNC_KEY,
  icloudApi,
} from "../lib/icloudApi.ts";
import { ICLOUD_TEXTS, PROBLEM_TEXT } from "../lib/icloudTexts.ts";

/** What a sync can change on the pages. */
const SYNCED_KEYS = [
  ICLOUD_KEY,
  ["calendar"],
  ["entries"],
  ["todos"],
  ["search"],
];

function Version({ event }: { event: SyncedEvent }) {
  const t = useTexts(ICLOUD_TEXTS);
  const language = useLanguage();
  const length = readEventLength(event.length);
  return (
    <dl>
      <dt className="icloud-version-title">{event.title}</dt>
      <dd>
        {t("date")}: {formatDate(event.date, language)}
      </dd>
      {!isWholeDays(event.length) && (
        <dd>
          {t("time")}: {event.time}
        </dd>
      )}
      <dd>
        {length
          ? t(length.unit === "d" ? "days" : "minutes", {
              count: length.count,
            })
          : t("unknown")}
      </dd>
      {event.notes && (
        <dd className="icloud-version-notes">
          {t("notes")}: {event.notes}
        </dd>
      )}
    </dl>
  );
}

function Conflict({
  conflict,
  busy,
  onKeep,
}: {
  conflict: ICloudConflict;
  busy: boolean;
  onKeep: (choice: ICloudChoice) => void;
}) {
  const t = useTexts(ICLOUD_TEXTS);
  const heading = useId();
  const { entryId, version, orgme, icloud } = conflict;
  const title =
    (orgme.kind === "event" ? orgme.event.title : icloud?.title) ?? entryId;
  return (
    <li className="icloud-conflict">
      <h3 id={heading}>{title}</h3>
      <div className="icloud-versions">
        <section aria-label={t("orgme")}>
          <h4>{t("orgme")}</h4>
          {orgme.kind === "event" ? (
            <Version event={orgme.event} />
          ) : (
            <p>{t(orgme.kind)}</p>
          )}
        </section>
        <section aria-label={t("icloud")}>
          <h4>{t("icloud")}</h4>
          {icloud ? <Version event={icloud} /> : <p>{t("deletedAtICloud")}</p>}
        </section>
      </div>
      <div className="design-view-actions">
        {(["orgme", "icloud"] as const).map((keep) => (
          <Btn
            key={keep}
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-describedby={heading}
            onClick={() => onKeep({ entryId, version, keep })}
          >
            {t(keep === "orgme" ? "keepOrgMe" : "keepICloud")}
          </Btn>
        ))}
      </div>
    </li>
  );
}

function LastSync({ status }: { status: ICloudStatus }) {
  const t = useTexts(ICLOUD_TEXTS);
  const language = useLanguage();
  if (!status.lastSync) return <p>{t("neverSynced")}</p>;
  const time = new Date(status.lastSync).toLocaleString(
    language === "de" ? "de-DE" : "en-GB",
    { dateStyle: "medium", timeStyle: "short" },
  );
  return (
    <p>
      {t("lastSync", { time })} {t("counts", { ...status.lastCounts })}
    </p>
  );
}

function Problems({ status }: { status: ICloudStatus }) {
  const t = useTexts(ICLOUD_TEXTS);
  if (status.problems.length === 0) return null;
  return (
    <div className="icloud-problems">
      <h2 className="ui-section-title">{t("problems")}</h2>
      <ul>
        {status.problems.map((problem, i) => (
          <li key={i}>
            {t(PROBLEM_TEXT[problem.code], { name: problem.name })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ConnectedSync({ status }: { status: ICloudStatus }) {
  const t = useTexts(ICLOUD_TEXTS);
  const qc = useQueryClient();
  const busy = useIsMutating({ mutationKey: ICLOUD_SYNC_KEY }) > 0;
  const sync = useMutation({
    mutationKey: ICLOUD_SYNC_KEY,
    mutationFn: (choices?: ICloudChoice[]) => icloudApi.sync(choices),
    meta: { errorHandledLocally: true },
    onSuccess: (next) => qc.setQueryData(ICLOUD_STATUS_KEY, next),
    // A sync that stops in the middle has changed entries too.
    onSettled: () => {
      for (const queryKey of SYNCED_KEYS)
        void qc.invalidateQueries({ queryKey });
    },
  });
  return (
    <section className="icloud-sync" aria-label={t("title")}>
      <div className="icloud-sync-head">
        <Btn
          variant="secondary"
          disabled={busy}
          onClick={() => sync.mutate(undefined)}
        >
          {t(busy ? "syncing" : "sync")}
        </Btn>
        <div role="status">
          <LastSync status={status} />
        </div>
      </div>
      {sync.isError && (
        <p className="icloud-error" role="alert">
          {sync.error.message}
        </p>
      )}
      <Problems status={status} />
      {status.conflicts.length > 0 && (
        <div>
          <h2 className="ui-section-title">{t("conflicts")}</h2>
          <ul className="icloud-conflicts">
            {status.conflicts.map((conflict) => (
              <Conflict
                key={conflict.entryId}
                conflict={conflict}
                busy={busy}
                onKeep={(choice) => sync.mutate([choice])}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** „Abgleichen“ on the page Kalender. Nothing here starts a sync but a click. */
export function ICloudSync() {
  const { data } = useQuery({
    queryKey: ICLOUD_STATUS_KEY,
    queryFn: icloudApi.status,
  });
  return data?.connected ? <ConnectedSync status={data} /> : null;
}
