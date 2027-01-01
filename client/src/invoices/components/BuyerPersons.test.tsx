// id: ADR-2026-12-19-pr2
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { LinkedBuyer } from "../../../../shared/src/invoices/invoiceTypes.ts";
import { BuyerPersons } from "./BuyerPersons.tsx";

// Decision 9: the owner links a buyer of rbe/erechnung to a person of OrgMe.
// An equal name is only offered.

const BUYERS = "/api/subsystems/erechnung/buyers";
const KIM: LinkedBuyer = {
  tenant: 1,
  buyer: "K-1",
  name: "kim beispiel ",
  invoices: 1,
};
const PERSONS = [
  { id: "p1", type: "person", name: "Kim Beispiel" },
  { id: "p2", type: "person", name: "Mia Muster" },
];

/** A small erechnung: it stores the link of its one buyer. */
function stubApi(buyer: LinkedBuyer, failing = "", persons = PERSONS) {
  const writes: { url: string; body: unknown }[] = [];
  let stored = buyer;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (failing && url.startsWith(failing))
        return json(502, { error: "nicht gestartet" });
      if (url.startsWith("/api/entities")) return json(200, persons);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        writes.push({ url, body });
        stored = { ...KIM, person: body.person };
        return json(200, stored);
      }
      return json(200, { buyers: [stored] });
    }),
  );
  return writes;
}

function show() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <BuyerPersons />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const choice = async () =>
  (await screen.findByRole("combobox")) as HTMLSelectElement;
const button = () => screen.getByRole("button") as HTMLButtonElement;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("BuyerPersons", () => {
  it("offers a person with the same name and links it only after a click", async () => {
    const writes = stubApi(KIM);
    show();

    expect((await choice()).value).toBe("p1");
    expect(screen.getByText("Gleicher Name")).toBeTruthy();
    expect(writes).toEqual([]);

    fireEvent.click(button());
    const person = await screen.findByRole("link", {
      name: "Kim Beispiel öffnen",
    });
    expect(person.getAttribute("href")).toBe("/entity/p1");
    expect(writes).toEqual([
      {
        url: `${BUYERS}/link`,
        body: { tenant: 1, buyer: "K-1", person: "p1" },
      },
    ]);
    expect(button().disabled).toBe(true);
  });

  it("offers nobody when two persons have the name of the buyer", async () => {
    stubApi(KIM, "", [...PERSONS, { ...PERSONS[0], id: "p3" }]);
    show();
    expect((await choice()).value).toBe("");
    expect(button().disabled).toBe(true);
  });

  it("changes a link to another person in one step", async () => {
    const writes = stubApi({ ...KIM, person: "p1" });
    show();
    fireEvent.change(await choice(), { target: { value: "p2" } });
    fireEvent.click(button());

    await screen.findByRole("link", { name: "Mia Muster öffnen" });
    expect(writes.map(({ url }) => url)).toEqual([`${BUYERS}/link`]);
  });

  it("removes a link, also to a person that is deleted in OrgMe", async () => {
    const writes = stubApi({ ...KIM, name: "Firma", person: "gone" });
    show();
    expect((await choice()).selectedOptions[0].textContent).toBe(
      "In OrgMe gelöscht",
    );
    fireEvent.change(await choice(), { target: { value: "" } });
    expect(button().textContent).toBe("Link entfernen");
    fireEvent.click(button());

    await waitFor(() =>
      expect(writes).toEqual([
        { url: `${BUYERS}/unlink`, body: { tenant: 1, buyer: "K-1" } },
      ]),
    );
  });

  it("says when a link was not stored and when the lists did not load", async () => {
    stubApi(KIM, `${BUYERS}/link`);
    show();
    await choice();
    fireEvent.click(button());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Der Link wurde nicht gespeichert: nicht gestartet",
    );
    cleanup();

    stubApi(KIM, BUYERS);
    show();
    expect(
      await screen.findByText(
        "Die Empfänger und Personen konnten nicht geladen werden.",
      ),
    ).toBeTruthy();
  });
});
