// id: ADR-0004
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionState } from "../../../shared/src/access/accessTypes.ts";
import { createAppQueryClient } from "../core/lib/queryClient.ts";
import { loginAddress, SESSION_KEY } from "./session.ts";
import { SignInGate } from "./SignInGate.tsx";
import { SignOutLink } from "./SignOutLink.tsx";

const ADDRESS = "https://localhost:8453";

let state: SessionState;

const setState = (signedIn: boolean, answers = true) => {
  state = { signedIn, login: { address: ADDRESS, answers } };
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(state))),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function openPage() {
  const client = createAppQueryClient();
  render(
    <QueryClientProvider client={client}>
      <SignInGate>
        <input aria-label="Notiz" />
        <SignOutLink collapsed={false} />
      </SignInGate>
    </QueryClientProvider>,
  );
  return client;
}

describe("OrgMe with a login service", () => {
  it("names the page that opens again after the sign-in", () => {
    window.history.replaceState(null, "", "/notes?q=a&b=c");
    expect(loginAddress()).toBe("/login?to=%2Fnotes%3Fq%3Da%26b%3Dc");
  });

  it("goes to the sign-in at once when OrgMe is not open yet", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { pathname: "/", search: "", hash: "", replace });
    setState(false);
    openPage();
    await vi.waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/login?to=%2F"),
    );
  });

  it("links to the page of the service for the sign-out", async () => {
    setState(true);
    openPage();
    const link = await screen.findByRole("link", { name: "Abmelden" });
    expect(link.getAttribute("href")).toBe(ADDRESS);
  });

  it("keeps a text when the sign-in ends, and signs in in another tab", async () => {
    setState(true);
    const client = openPage();
    const note = await screen.findByLabelText<HTMLInputElement>("Notiz");
    fireEvent.change(note, { target: { value: "Entwurf" } });

    setState(false);
    await client.invalidateQueries({ queryKey: SESSION_KEY });
    const link = await screen.findByRole("link", { name: "Anmelden" });
    expect(link.getAttribute("href")).toBe("/login");
    expect(link.getAttribute("target")).toBe("_blank");

    setState(true);
    fireEvent.click(screen.getByRole("button", { name: "Erneut prüfen" }));
    await vi.waitFor(() =>
      expect(screen.queryByRole("link", { name: "Anmelden" })).toBeNull(),
    );
    expect(note.isConnected && note.value).toBe("Entwurf");
  });

  it("says that the service does not answer", async () => {
    setState(false, false);
    openPage();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Anmeldedienst antwortet nicht");
    expect(screen.queryByLabelText("Notiz")).toBeNull();
  });
});
