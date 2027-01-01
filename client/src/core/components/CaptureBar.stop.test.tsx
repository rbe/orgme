// id: ADR-0007
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

/**
 * „Stopp“ in the capture bar (ADR-0007 decision 11): while the save waits for
 * the AI choice of the type, the save button is a stop button, and Escape
 * does the same. A stop aborts the request, keeps the text, and reports no
 * write error.
 */

const reported = vi.hoisted(() => ({ writes: [] as string[] }));
vi.mock("../lib/writeErrors.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/writeErrors.ts")>()),
  reportWriteError: (message: string) => reported.writes.push(message),
}));

const { CaptureBar } = await import("./CaptureBar.tsx");
const { createAppQueryClient } = await import("../lib/queryClient.ts");
const { AssistantPanelProvider } =
  await import("../../ai/lib/assistantPanel.tsx");

afterEach(() => {
  cleanup();
  reported.writes = [];
  vi.unstubAllGlobals();
});

/** A server whose save never answers until the request is aborted. */
function stubWaitingSave() {
  const saves: AbortSignal[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST" && url.startsWith("/api/entries")) {
        const signal = init.signal!;
        saves.push(signal);
        return new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        );
      }
      const body = url.startsWith("/api/settings")
        ? { meName: "" }
        : url.startsWith("/api/entities")
          ? []
          : {};
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: { get: () => "application/json" },
        json: async () => body,
      } as unknown as Response);
    }),
  );
  return saves;
}

function renderBar() {
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <AssistantPanelProvider>
        <CaptureBar />
      </AssistantPanelProvider>
    </QueryClientProvider>,
  );
  return screen.getByPlaceholderText(
    /Was gibt's Neues\?/,
  ) as HTMLTextAreaElement;
}

describe("CaptureBar stop", () => {
  it("aborts the save on „Stopp“, keeps the text, and reports nothing", async () => {
    const saves = stubWaitingSave();
    const textarea = renderBar();
    fireEvent.change(textarea, { target: { value: "morgen Zahnarzt" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    fireEvent.click(await screen.findByLabelText("Speichern stoppen"));

    await screen.findByLabelText("Eintrag speichern");
    expect(saves).toHaveLength(1);
    expect(saves[0]!.aborted).toBe(true);
    expect(textarea.value).toBe("morgen Zahnarzt");
    expect(reported.writes).toEqual([]);
  });

  it("aborts the save on Escape", async () => {
    const saves = stubWaitingSave();
    const textarea = renderBar();
    fireEvent.change(textarea, { target: { value: "morgen Zahnarzt" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await screen.findByLabelText("Speichern stoppen");

    fireEvent.keyDown(textarea, { key: "Escape" });

    await waitFor(() => expect(saves[0]?.aborted).toBe(true));
    await screen.findByLabelText("Eintrag speichern");
    expect(textarea.value).toBe("morgen Zahnarzt");
  });

  it("sends no second save while one runs", async () => {
    const saves = stubWaitingSave();
    const textarea = renderBar();
    fireEvent.change(textarea, { target: { value: "morgen Zahnarzt" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await screen.findByLabelText("Speichern stoppen");

    fireEvent.keyDown(textarea, { key: "Enter" });

    expect(saves).toHaveLength(1);
  });
});
