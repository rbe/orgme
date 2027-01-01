// id: ADR-0004
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppQueryClient } from "../core/lib/queryClient.ts";
import { SESSION_KEY } from "./session.ts";
import { SignInGate } from "./SignInGate.tsx";

/** The server as the page sees it: `GET` tells the state, `POST` takes `good`. */
let signedIn: boolean;
let sentCodes: string[];

function answer(status: number, body: object): Response {
  return new Response(JSON.stringify(body), { status });
}

function fakeServer(_url: string, init?: RequestInit): Promise<Response> {
  if (init?.method !== "POST")
    return Promise.resolve(answer(200, { signedIn }));
  const { code } = JSON.parse(String(init.body)) as { code: string };
  sentCodes.push(code);
  if (code !== "good") return Promise.resolve(answer(401, { error: "alt" }));
  signedIn = true;
  return Promise.resolve(answer(201, { signedIn }));
}

beforeEach(() => {
  signedIn = false;
  sentCodes = [];
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function openPage(address: string) {
  window.history.replaceState(null, "", address);
  const client = createAppQueryClient();
  render(
    <QueryClientProvider client={client}>
      <SignInGate>
        <input aria-label="Notiz" />
      </SignInGate>
    </QueryClientProvider>,
  );
  return client;
}

describe("SignInGate", () => {
  it("shows how to sign in, and nothing of OrgMe", async () => {
    openPage("/today");
    expect(await screen.findByText("make sign-in")).toBeTruthy();
    expect(screen.queryByLabelText("Notiz")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("signs in with the link and takes the code out of the address", async () => {
    openPage("/#sign-in=good");
    expect(await screen.findByLabelText("Notiz")).toBeTruthy();
    expect(sentCodes).toEqual(["good"]);
    expect(window.location.hash).toBe("");
  });

  it("says that a link has expired", async () => {
    openPage("/#sign-in=old");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "abgelaufen",
    );
  });

  it("opens OrgMe for an old link when the browser is signed in", async () => {
    signedIn = true;
    openPage("/#sign-in=old");
    expect(await screen.findByLabelText("Notiz")).toBeTruthy();
  });

  it("keeps a text that is not saved when the sign-in ends", async () => {
    signedIn = true;
    const client = openPage("/today");
    const note = await screen.findByLabelText<HTMLInputElement>("Notiz");
    fireEvent.change(note, { target: { value: "Entwurf" } });

    signedIn = false;
    await client
      .fetchQuery({
        queryKey: ["entries"],
        queryFn: () => Promise.reject(new Error("401")),
        retry: false,
      })
      .catch(() => {});
    expect(await screen.findByText("make sign-in")).toBeTruthy();

    window.location.hash = "#sign-in=good";
    await vi.waitFor(() =>
      expect(screen.queryByText("make sign-in")).toBeNull(),
    );
    expect(note.isConnected && note.value).toBe("Entwurf");
  });

  it("takes the focus and the keys from OrgMe, and gives them back", async () => {
    signedIn = true;
    const client = openPage("/today");
    const note = await screen.findByLabelText("Notiz");
    note.focus();
    const shortcut = vi.fn();
    document.addEventListener("keydown", shortcut);

    signedIn = false;
    await client.invalidateQueries({ queryKey: SESSION_KEY });
    const page = await screen.findByRole("main");
    expect(document.activeElement).toBe(page);
    fireEvent.keyDown(page, { key: "Escape" });
    expect(shortcut).not.toHaveBeenCalled();

    signedIn = true;
    await client.invalidateQueries({ queryKey: SESSION_KEY });
    await vi.waitFor(() => expect(document.activeElement).toBe(note));
    fireEvent.keyDown(note, { key: "Escape" });
    expect(shortcut).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", shortcut);
  });

  it("loads the data again after a new sign-in", async () => {
    signedIn = true;
    const client = openPage("/today");
    await screen.findByLabelText("Notiz");
    client.setQueryData(["entries"], []);

    signedIn = false;
    await client.invalidateQueries({ queryKey: SESSION_KEY });
    await screen.findByText("make sign-in");
    expect(client.getQueryState(["entries"])?.isInvalidated).toBe(false);

    signedIn = true;
    fireEvent.click(screen.getByText("Erneut prüfen"));
    await vi.waitFor(() =>
      expect(client.getQueryState(["entries"])?.isInvalidated).toBe(true),
    );
  });

  it("says on the sign-in page that OrgMe stopped", async () => {
    openPage("/today");
    await screen.findByText("make sign-in");
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    fireEvent.click(screen.getByText("Erneut prüfen"));
    const message = await screen.findByText(/antwortet nicht/, undefined, {
      timeout: 3000,
    });
    expect(message).toBeTruthy();
  });

  it("says that OrgMe does not answer", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    openPage("/today");
    const message = await screen.findByText(/antwortet nicht/, undefined, {
      timeout: 3000,
    });
    expect(message).toBeTruthy();
  });
});
