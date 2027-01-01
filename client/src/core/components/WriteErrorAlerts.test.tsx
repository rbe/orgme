// id: ADR-0004
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { WriteErrorAlerts } from "./WriteErrorAlerts.tsx";
import { createAppQueryClient } from "../lib/queryClient.ts";
import {
  MAX_WRITE_ERRORS,
  WRITE_ERROR_TTL_MS,
  clearWriteErrors,
} from "../lib/writeErrors.ts";

/**
 * ORGME-SILENT-WRITES — the safety net lives on the QueryClient, so these
 * tests drive the *real* `createAppQueryClient` rather than a hand-built
 * MutationCache. A rejected write must surface somewhere; a write whose view
 * already reports it must not surface twice.
 */

const BOOM = "Serverfehler 500: Datei nicht schreibbar";

afterEach(() => {
  cleanup();
  clearWriteErrors();
  vi.useRealTimers();
});

interface FailButtonProps {
  label: string;
  message?: string;
  /** Mirrors a view that opted out because it renders its own InlineAlert. */
  optOut?: boolean;
  /** `useMutation({ onError })` — the hook-level handler. */
  hookOnError?: () => void;
  /** `mutate(vars, { onError })` — the call-time handler (Einstellungen). */
  mutateOnError?: () => void;
}

function FailButton({
  label,
  message = BOOM,
  optOut,
  hookOnError,
  mutateOnError,
}: FailButtonProps) {
  const m = useMutation({
    mutationFn: async () => {
      throw new Error(message);
    },
    ...(optOut ? { meta: { errorHandledLocally: true } } : {}),
    ...(hookOnError ? { onError: hookOnError } : {}),
  });
  return (
    <button
      type="button"
      onClick={() =>
        m.mutate(
          undefined,
          mutateOnError ? { onError: mutateOnError } : undefined,
        )
      }
    >
      {label}
    </button>
  );
}

function renderApp(ui: ReactNode): { qc: QueryClient } {
  const qc = createAppQueryClient();
  render(
    <QueryClientProvider client={qc}>
      {ui}
      <WriteErrorAlerts />
    </QueryClientProvider>,
  );
  return { qc };
}

/** The failed-write card, or null while the live region is empty. */
function card(): HTMLElement | null {
  return document.querySelector(".owe-card");
}

describe("global failed-write surface", () => {
  it("surfaces a German message for a mutation with no local handling", async () => {
    const user = userEvent.setup();
    renderApp(<FailButton label="Speichern" />);

    await user.click(screen.getByRole("button", { name: "Speichern" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Änderung nicht gespeichert");
    expect(alert.textContent).toContain(BOOM);
    expect(alert.textContent).toContain("Bitte erneut versuchen.");
  });

  it("stays silent for a mutation whose hook-level onError already reports", async () => {
    // Paired with a control that *is* unhandled, so this cannot pass merely
    // because nothing is ever reported.
    const user = userEvent.setup();
    const local = vi.fn();
    renderApp(
      <>
        <FailButton
          label="Speichern"
          message="Leise"
          optOut
          hookOnError={local}
        />
        <FailButton label="Kontrolle" message="Kontrollfehler" />
      </>,
    );

    await user.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(local).toHaveBeenCalledTimes(1));
    expect(card()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Kontrolle" }));
    await waitFor(() => expect(card()).not.toBeNull());
    expect(card()!.textContent).toContain("Kontrollfehler");
    expect(card()!.textContent).not.toContain("Leise");
    expect(card()!.textContent).toContain("Änderung nicht gespeichert");
  });

  it("stays silent for an opted-out mutation whose handler is passed to mutate()", async () => {
    // The `Einstellungen.setCats` shape: `useSaveCats()` carries the meta, the
    // German message is supplied at call time. A global handler that sniffed
    // `mutation.options.onError` would report this one anyway — see the
    // mechanism test below for why that check cannot work.
    const user = userEvent.setup();
    const local = vi.fn();
    renderApp(
      <>
        <FailButton
          label="Speichern"
          message="Leise"
          optOut
          mutateOnError={local}
        />
        <FailButton label="Kontrolle" message="Kontrollfehler" />
      </>,
    );

    await user.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(local).toHaveBeenCalledTimes(1));
    expect(card()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Kontrolle" }));
    await waitFor(() => expect(card()).not.toBeNull());
    expect(card()!.textContent).toContain("Kontrollfehler");
    expect(card()!.textContent).not.toContain("Leise");
  });

  it("still reports a mutate-time handler that did not opt out", async () => {
    // The opt-out is the `meta`, never the presence of a handler: a view may
    // pass `onError` for a rollback and still show the user nothing.
    const user = userEvent.setup();
    renderApp(<FailButton label="Speichern" mutateOnError={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Speichern" }));

    expect((await screen.findByRole("alert")).textContent).toContain(BOOM);
  });

  it("exposes the failure to assistive tech as an assertive live region", async () => {
    const user = userEvent.setup();
    renderApp(<FailButton label="Speichern" />);

    // The region exists *before* the first message — screen readers ignore
    // text that arrives together with the region that holds it.
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(card()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Speichern" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(BOOM);
    expect(
      screen.getByRole("button", { name: "Meldung schließen" }),
    ).toBeTruthy();
  });

  it("is dismissible from the keyboard without stealing focus first", async () => {
    const user = userEvent.setup();
    renderApp(<FailButton label="Speichern" />);

    const trigger = screen.getByRole("button", { name: "Speichern" });
    await user.click(trigger);
    await screen.findByRole("alert");

    // The alert announced itself but left focus on the button the user used.
    expect(document.activeElement).toBe(trigger);

    await user.tab();
    const close = screen.getByRole("button", { name: "Meldung schließen" });
    expect(document.activeElement).toBe(close);

    await user.keyboard("{Enter}");
    await waitFor(() => expect(card()).toBeNull());
    // Focus must not be dropped on <body> when the card unmounts under it.
    expect(document.activeElement).toBe(trigger);
  });

  it("dismisses on Escape while focus is inside the card", async () => {
    const user = userEvent.setup();
    renderApp(<FailButton label="Speichern" />);

    await user.click(screen.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(card()).not.toBeNull());
    await user.tab();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(card()).toBeNull());
  });

  it("collapses repeats and caps distinct failures instead of stacking", async () => {
    const user = userEvent.setup();
    renderApp(
      <>
        <FailButton label="A" message="Fehler A" />
        <FailButton label="B" message="Fehler B" />
        <FailButton label="C" message="Fehler C" />
        <FailButton label="D" message="Fehler D" />
      </>,
    );

    await user.click(screen.getByRole("button", { name: "A" }));
    await user.click(screen.getByRole("button", { name: "A" }));
    for (const l of ["B", "C", "D"]) {
      await user.click(screen.getByRole("button", { name: l }));
    }

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert.textContent).toContain("Fehler C"));

    expect(alert.querySelectorAll(".owe-item")).toHaveLength(MAX_WRITE_ERRORS);
    expect(alert.textContent).toContain("(2×)"); // A collapsed, not stacked
    expect(alert.textContent).toContain("und 1 weitere Fehlermeldung");
    expect(alert.textContent).toContain("5 Änderungen nicht gespeichert");
    expect(alert.textContent).not.toContain("Fehler D");
  });

  it("self-clears only after a readable delay", async () => {
    vi.useFakeTimers();
    renderApp(<FailButton label="Speichern" />);

    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await act(async () => {});
    expect(card()).not.toBeNull();

    // Still on screen well after a blink-and-miss-it toast would have gone.
    await act(async () => {
      vi.advanceTimersByTime(WRITE_ERROR_TTL_MS - 1_000);
    });
    expect(card()).not.toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(card()).toBeNull();
  });
});

describe("why the opt-out must be `meta`", () => {
  it("does not expose a mutate-time onError on mutation.options", async () => {
    // Guards the comment in `WriteErrorMeta`: query-core keeps call-time
    // handlers in the MutationObserver's private `#mutateOptions`, so a global
    // handler that skipped mutations "which look handled" would miss exactly
    // the call sites that do report properly.
    const user = userEvent.setup();
    const { qc } = renderApp(
      <FailButton label="Speichern" optOut mutateOnError={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "Speichern" }));

    await waitFor(() => expect(qc.getMutationCache().getAll()).toHaveLength(1));
    const mutation = qc.getMutationCache().getAll()[0]!;

    expect(mutation.options.onError).toBeUndefined();
    expect(mutation.meta).toEqual({ errorHandledLocally: true });
  });
});

describe("failed reads use the same surface (ORGME-UNREADABLE-READ-VIEWS)", () => {
  const UNREADABLE =
    "Datei OrgMe/settings.json ist beschädigt und konnte nicht gelesen werden";

  function FailingRead({
    id = "failing-read",
    message = UNREADABLE,
    optOut = false,
  }: {
    id?: string;
    message?: string;
    optOut?: boolean;
  }) {
    const { isError } = useQuery({
      queryKey: [id],
      queryFn: async () => {
        throw new Error(message);
      },
      retry: false,
      ...(optOut ? { meta: { errorHandledLocally: true } } : {}),
    });
    return <p>{isError ? `${id} leer` : `${id} lädt`}</p>;
  }

  it("shows a failed read with its reason instead of a silently empty view", async () => {
    // Before, only mutations reached the global surface: a view whose month
    // file could not be read just rendered empty, as if there were no data.
    renderApp(<FailingRead />);

    await screen.findByText("failing-read leer");
    const alert = screen.getByRole("alert");
    await waitFor(() => expect(alert.textContent).toContain(UNREADABLE));
    expect(alert.textContent).toContain("Daten nicht geladen");
    expect(alert.textContent).not.toContain("nicht gespeichert");
  });

  it("stays silent for an opted-out query that renders its own refusal", async () => {
    // Paired with a control that does not opt out, so this cannot pass
    // merely because nothing is ever reported.
    renderApp(
      <>
        <FailingRead id="what-if" message="Kurs nicht lesbar" optOut />
        <FailingRead id="control" />
      </>,
    );

    await screen.findByText("what-if leer");
    await screen.findByText("control leer");
    const alert = screen.getByRole("alert");
    await waitFor(() => expect(alert.textContent).toContain(UNREADABLE));
    expect(alert.textContent).not.toContain("Kurs nicht lesbar");
  });
});
