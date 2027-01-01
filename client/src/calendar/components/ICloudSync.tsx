import { useEffect, useId, useRef, useState } from "react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
    <li className="icloud-conflict" data-entry={entryId}>
      <h3 id={heading} tabIndex={-1}>
        {title}
      </h3>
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
        {/* Btn of the design package drops the aria attributes. */}
        {(["orgme", "icloud"] as const).map((keep) => (
          <button
            key={keep}
            type="button"
            className="ui-btn ui-btn--secondary ui-btn--sm"
            aria-disabled={busy}
            aria-describedby={heading}
            onClick={() => onKeep({ entryId, version, keep })}
          >
            {t(keep === "orgme" ? "keepOrgMe" : "keepICloud")}
          </button>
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

/** The conflict after the chosen one that is still open, else the first one. */
function nextConflict(
  before: ICloudConflict[],
  after: ICloudConflict[],
  chosen: string,
): string | null {
  const at = before.findIndex((c) => c.entryId === chosen);
  const order = [...before.slice(at + 1), ...before.slice(0, at)];
  const open = new Set(after.map((c) => c.entryId));
  const next = order.find((c) => open.has(c.entryId)) ?? after[0];
  return next?.entryId ?? null;
}

/** Moves the focus after the answer to a conflict choice is on the page. */
function useFocusAfterChoice(status: ICloudStatus) {
  const section = useRef<HTMLElement>(null);
  const [request, setRequest] = useState<{
    status: ICloudStatus;
    entryId: string | null;
  } | null>(null);
  useEffect(() => {
    if (!request || request.status !== status) return;
    const conflicts =
      section.current?.querySelectorAll<HTMLElement>("[data-entry]");
    const heading = [...(conflicts ?? [])]
      .find((el) => el.dataset.entry === request.entryId)
      ?.querySelector<HTMLElement>("h3");
    const button = section.current?.querySelector<HTMLElement>(
      ".icloud-sync-head button",
    );
    (heading ?? button)?.focus();
  }, [request, status]);
  return { section, setRequest };
}

function ConnectedSync({ status }: { status: ICloudStatus }) {
  const t = useTexts(ICLOUD_TEXTS);
  const qc = useQueryClient();
  const busy = useIsMutating({ mutationKey: ICLOUD_SYNC_KEY }) > 0;
  const { section, setRequest } = useFocusAfterChoice(status);
  const sync = useMutation({
    mutationKey: ICLOUD_SYNC_KEY,
    mutationFn: (choices?: ICloudChoice[]) => icloudApi.sync(choices),
    meta: { errorHandledLocally: true },
    onSuccess: (next, choices) => {
      const stored = qc.setQueryData<ICloudStatus>(ICLOUD_STATUS_KEY, next);
      const chosen = choices?.[0]?.entryId;
      if (!chosen || !stored) return;
      const entryId = nextConflict(status.conflicts, stored.conflicts, chosen);
      setRequest({ status: stored, entryId });
    },
    // A sync that stops in the middle has changed entries too.
    onSettled: () => {
      for (const queryKey of SYNCED_KEYS)
        void qc.invalidateQueries({ queryKey });
    },
  });
  // The button stays focusable while busy, so a second click does nothing.
  function start(choices?: ICloudChoice[]) {
    if (qc.isMutating({ mutationKey: ICLOUD_SYNC_KEY }) === 0)
      sync.mutate(choices);
  }
  return (
    <section ref={section} className="icloud-sync" aria-label={t("title")}>
      <div className="icloud-sync-head">
        <button
          type="button"
          className="ui-btn ui-btn--secondary"
          aria-disabled={busy}
          onClick={() => start()}
        >
          {t(busy ? "syncing" : "sync")}
        </button>
        <div role="status">
          <LastSync status={status} />
          {sync.isSuccess && (
            <p>
              {t("done", {
                conflicts: status.conflicts.length,
                problems: status.problems.length,
              })}
            </p>
          )}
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
                onKeep={(choice) => start([choice])}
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
