import { useParams } from "react-router-dom";
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorState,
  PageHead,
  type BadgeTone,
} from "@rbe/orgme-ui";
import type { SubsystemStatus as Status } from "../../core/lib/api.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useTexts } from "../../core/lib/language.ts";
import { SUBSYSTEM_TEXTS } from "../lib/subsystemTexts.ts";
import { useSubsystems } from "../lib/useSubsystems.ts";

const STATE_TONE: Record<Status["state"], BadgeTone> = {
  started: "ok",
  "not-started": "neutral",
  error: "bad",
};

function StateCard({ subsystem }: { subsystem: Status }) {
  const t = useTexts(SUBSYSTEM_TEXTS);
  return (
    <Card>
      <Badge tone={STATE_TONE[subsystem.state]}>{t(subsystem.state)}</Badge>
      {subsystem.state === "started" ? (
        <p>{t("running", { version: subsystem.version ?? "?" })}</p>
      ) : (
        <>
          {subsystem.detail && <p>{subsystem.detail}</p>}
          <p>{subsystem.startHint}</p>
        </>
      )}
    </Card>
  );
}

function StatusPage() {
  const t = useTexts(SUBSYSTEM_TEXTS);
  const { name = "" } = useParams();
  const { data, isLoading, error, refetch, isFetching } = useSubsystems();
  const subsystem = data?.subsystems.find((s) => s.name === name);
  const checkAgain = () => void refetch();

  return (
    <div className="subsystem-page">
      <PageHead title={name} />
      {isLoading ? (
        <p role="status">{t("loading")}</p>
      ) : error || !data ? (
        // Also with an older answer, because that state may no longer be true.
        <ErrorState retryLabel={t("checkAgain")} onRetry={checkAgain}>
          {t("failed", { detail: error?.message ?? "" })}
        </ErrorState>
      ) : (
        <>
          {subsystem ? (
            <StateCard subsystem={subsystem} />
          ) : (
            <EmptyState>{t("notListed")}</EmptyState>
          )}
          <div>
            <Btn variant="secondary" disabled={isFetching} onClick={checkAgain}>
              {t("checkAgain")}
            </Btn>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The page of one listed subsystem in the shell (ADR-0025 decision 9). It
 * shows only what `GET /api/subsystems` sends: the state, and how to start a
 * subsystem that does not answer.
 */
export function SubsystemStatus() {
  return (
    <DesignView>
      <StatusPage />
    </DesignView>
  );
}
