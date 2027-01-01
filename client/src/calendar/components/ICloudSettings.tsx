import { useEffect, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, Card, ErrorState } from "@rbe/orgme-ui";
import type { ICloudStatus } from "../../../../shared/src/calendar/icloudTypes.ts";
import { useTexts } from "../../core/lib/language.ts";
import {
  ICLOUD_DATES_KEY,
  ICLOUD_STATUS_KEY,
  icloudApi,
  type ICloudCalendarChoice,
} from "../lib/icloudApi.ts";
import { ICLOUD_TEXTS } from "../lib/icloudTexts.ts";

const ACCOUNT_URL = "https://account.apple.com";

/** Takes an answer of a route as the new status. */
function useStatusUpdate() {
  const qc = useQueryClient();
  return (status: ICloudStatus) => {
    qc.setQueryData(ICLOUD_STATUS_KEY, status);
    void qc.invalidateQueries({ queryKey: ICLOUD_DATES_KEY });
  };
}

/** Focuses an element after the owner's button replaced the part with it. */
function useArrivalFocus<T extends HTMLElement>(arrived: RefObject<boolean>) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!arrived.current) return;
    arrived.current = false;
    ref.current?.focus();
  }, [arrived]);
  return ref;
}

function ErrorText({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p className="icloud-error" role="alert">
      {error.message}
    </p>
  );
}

function LoginForm({ moved }: { moved: RefObject<boolean> }) {
  const t = useTexts(ICLOUD_TEXTS);
  const update = useStatusUpdate();
  const [appleId, setAppleId] = useState("");
  const [password, setPassword] = useState("");
  const first = useArrivalFocus<HTMLInputElement>(moved);
  const login = useMutation({
    mutationFn: icloudApi.login,
    meta: { errorHandledLocally: true },
    // The variables hold the password, so the cache drops them at once.
    gcTime: 0,
    onSuccess: (status) => {
      setPassword("");
      login.reset();
      moved.current = true;
      update(status);
    },
  });
  return (
    <form
      className="icloud-form"
      onSubmit={(e) => {
        e.preventDefault();
        login.mutate({
          appleId: appleId.trim(),
          password,
          zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
      }}
    >
      <div className="design-view-fields">
        <label className="design-view-field">
          {t("appleId")}
          <input
            ref={first}
            type="email"
            required
            autoComplete="username"
            value={appleId}
            onChange={(e) => setAppleId(e.target.value)}
          />
        </label>
        <label className="design-view-field">
          {t("password")}
          <input
            type="password"
            required
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      <p className="settings-hint">
        {t("passwordHint")}{" "}
        <a href={ACCOUNT_URL} target="_blank" rel="noreferrer">
          {t("passwordLink")}
        </a>
      </p>
      <p className="settings-hint">{t("sendHint")}</p>
      <ErrorText error={login.error} />
      <div className="design-view-actions">
        <Btn type="submit" disabled={login.isPending}>
          {t(login.isPending ? "connecting" : "connect")}
        </Btn>
      </div>
    </form>
  );
}

function CalendarChoices({ status }: { status: ICloudStatus }) {
  const t = useTexts(ICLOUD_TEXTS);
  const update = useStatusUpdate();
  const save = useMutation({
    mutationFn: icloudApi.choose,
    meta: { errorHandledLocally: true },
    onSuccess: update,
  });
  // A change counts at once, so that the next one builds on it.
  const [sent, setSent] = useState<ICloudCalendarChoice | null>(null);
  const choice = sent ?? {
    selected: status.selected,
    target: status.target,
  };
  function change(next: ICloudCalendarChoice) {
    setSent(next);
    // Runs for the last of several changes only: the answer of the server
    // counts, and after an error the stored choice shows again.
    save.mutate(next, {
      onSuccess: ({ selected, target }) => setSent({ selected, target }),
      onError: () => setSent(null),
    });
  }
  const writable = status.calendars.filter(
    (c) => c.canWrite && choice.selected.includes(c.url),
  );

  function select(url: string, on: boolean) {
    const selected = on
      ? [...choice.selected, url]
      : choice.selected.filter((u) => u !== url);
    const target = selected.includes(choice.target ?? "")
      ? choice.target
      : null;
    change({ selected, target });
  }

  return (
    <>
      <fieldset className="icloud-calendars">
        <legend>{t("calendars")}</legend>
        {status.calendars.length === 0 && <p>{t("noCalendars")}</p>}
        {status.calendars.map((calendar) => (
          <label key={calendar.url} className="icloud-calendar">
            <input
              type="checkbox"
              checked={choice.selected.includes(calendar.url)}
              onChange={(e) => select(calendar.url, e.target.checked)}
            />
            <span>{calendar.name}</span>
            {!calendar.canWrite && (
              <span className="settings-hint">({t("readOnly")})</span>
            )}
          </label>
        ))}
      </fieldset>
      <label className="design-view-field icloud-target">
        {t("target")}
        <select
          value={choice.target ?? ""}
          onChange={(e) =>
            change({ ...choice, target: e.target.value || null })
          }
        >
          <option value="">{t("noTarget")}</option>
          {writable.map((c) => (
            <option key={c.url} value={c.url}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <ErrorText error={save.error} />
    </>
  );
}

function Connection({
  status,
  moved,
}: {
  status: ICloudStatus;
  moved: RefObject<boolean>;
}) {
  const t = useTexts(ICLOUD_TEXTS);
  const update = useStatusUpdate();
  const top = useArrivalFocus<HTMLParagraphElement>(moved);
  const logout = useMutation({
    mutationFn: icloudApi.logout,
    meta: { errorHandledLocally: true },
    onSuccess: (next) => {
      moved.current = true;
      update(next);
    },
  });
  return (
    <div className="icloud-form">
      <p ref={top} tabIndex={-1}>
        {t("connectedAs", { appleId: status.appleId ?? "" })}
      </p>
      <p className="settings-hint">{t("zone", { zone: status.zone ?? "" })}</p>
      <CalendarChoices status={status} />
      <p className="settings-hint">{t("sendHint")}</p>
      <p className="settings-hint">{t("disconnectHint")}</p>
      <ErrorText error={logout.error} />
      <div className="design-view-actions">
        <Btn
          variant="secondary"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          {t("disconnect")}
        </Btn>
      </div>
    </div>
  );
}

/** The connection to the calendars of iCloud (ADR-2027-01-01-rs6). */
export function ICloudSettings() {
  const t = useTexts(ICLOUD_TEXTS);
  // True after a press of „Verbinden“ or „Trennen“, so the focus follows.
  const moved = useRef(false);
  const { data, isError, refetch } = useQuery({
    queryKey: ICLOUD_STATUS_KEY,
    queryFn: icloudApi.status,
    meta: { errorHandledLocally: true },
  });
  return (
    <Card title={t("title")}>
      {data?.connected ? (
        <Connection status={data} moved={moved} />
      ) : data ? (
        <LoginForm moved={moved} />
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} retryLabel={t("reload")}>
          {t("failed")}
        </ErrorState>
      ) : (
        <p role="status">{t("loading")}</p>
      )}
    </Card>
  );
}
