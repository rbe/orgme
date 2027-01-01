// id: ADR-2026-12-19-pr2 ADR-0026 ADR-2027-01-01-n4s
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { chooseLanguage } from "../../core/lib/language.ts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { earlierBuyers } from "../lib/earlierBuyers.ts";
import { Invoices } from "./Invoices.tsx";
import type {
  InvoiceJson,
  InvoiceList,
  InvoiceSeller,
  LinkedBuyer,
} from "../../../../shared/src/invoices/invoiceTypes.ts";

// The page "Rechnungen" of ADR-2026-12-19-pr2: a list with draft and sent
// state, a form that offers earlier buyers, and the problem text of the
// server with a button to render again (decisions 5 to 7).

const SELLER: InvoiceSeller = {
  tenant: 1,
  name: "Muster GmbH",
  address: "Hauptstrasse 1",
  zip: "10115",
  city: "Berlin",
  country: "DE",
  contact: "",
  taxId: "12/345/67890",
  vatId: "DE136695976",
  iban: "DE89370400440532013000",
  bic: "COBADEFFXXX",
  smallBusiness: false,
  template: "rechnung",
};

const BUYER = {
  id: "K-1",
  name: "Kunde GmbH",
  address: "Nebenweg 2",
  zip: "20095",
  city: "Hamburg",
  country: "DE",
  contactName: "",
  email: "",
};

function invoice(number: string): InvoiceJson {
  const { tenant: _t, template: _p, ...seller } = SELLER;
  return {
    invoiceNumber: number,
    issueDate: "2026-12-19",
    deliveryPeriodStart: "2026-12-01",
    deliveryPeriodEnd: "2026-12-15",
    dueDate: "2027-01-02",
    currency: "EUR",
    seller,
    buyer: BUYER,
    lines: [
      {
        quantity: 1,
        name: "Beratung",
        description: "",
        unitPrice: 100,
        vatPercent: 19,
      },
    ],
    totals: { net: 100, tax: 19, gross: 119 },
  };
}

const LIST: InvoiceList = {
  invoices: [
    {
      number: "1010002",
      state: "draft",
      invoice: invoice("1010002"),
      hasPdf: false,
    },
    {
      number: "1010001",
      state: "sent",
      invoice: invoice("1010001"),
      hasPdf: true,
    },
  ],
};

function answer(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stubApi(
  routes: Record<string, () => Response>,
  buyers: LinkedBuyer[] = [],
) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        method,
        url,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      if (url.startsWith("/api/subsystems/erechnung/buyers"))
        return answer(200, { buyers });
      if (url.startsWith("/api/entities")) return answer(200, []);
      const route = routes[`${method} ${url}`];
      return route
        ? route()
        : answer(404, { error: `no route ${method} ${url}` });
    }),
  );
  return calls;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Invoices />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Invoices", () => {
  it("lists drafts with their buttons and sent invoices with the PDF only", async () => {
    stubApi({
      "GET /api/invoices": () => answer(200, LIST),
      "GET /api/invoices/sellers": () => answer(200, { sellers: [SELLER] }),
    });
    renderPage();

    const rows = await screen.findAllByRole("row");
    const draft = within(rows[1]);
    const sent = within(rows[2]);
    expect(draft.getByText("Entwurf")).toBeTruthy();
    expect(draft.getByRole("button", { name: "PDF erzeugen" })).toBeTruthy();
    expect(draft.getByRole("button", { name: "Löschen" })).toBeTruthy();
    expect(draft.queryByRole("link", { name: "PDF öffnen" })).toBeNull();
    expect(sent.getByText("Versendet")).toBeTruthy();
    expect(sent.getByText("119,00")).toBeTruthy();
    expect(
      sent.getByRole("link", { name: "PDF öffnen" }).getAttribute("href"),
    ).toBe("/api/invoices/1010001/pdf");
    expect(sent.queryByRole("button")).toBeNull();
  });

  it("lists the buyers with their person below the invoices", async () => {
    stubApi({ "GET /api/invoices": () => answer(200, LIST) }, [
      { tenant: 1, buyer: "K-1", name: "Kunde GmbH", invoices: 2 },
    ]);
    renderPage();
    expect(
      await screen.findByRole("combobox", {
        name: "Person in OrgMe für Kunde GmbH",
      }),
    ).toBeTruthy();
  });

  it("says that there is no invoice yet", async () => {
    stubApi({
      "GET /api/invoices": () => answer(200, { invoices: [] }),
      "GET /api/invoices/sellers": () => answer(200, { sellers: [SELLER] }),
    });
    renderPage();
    expect(await screen.findByText("Noch keine Rechnung.")).toBeTruthy();
  });

  it("names the program that is not started", async () => {
    stubApi({
      "GET /api/invoices": () =>
        answer(409, { error: "erechnung ist nicht gestartet." }),
      "GET /api/invoices/sellers": () => answer(200, { sellers: [] }),
    });
    renderPage();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "erechnung ist nicht gestartet.",
    );
  });

  it("fills an earlier buyer, sends the form, and offers to render again after a problem", async () => {
    const calls = stubApi({
      "GET /api/invoices": () => answer(200, LIST),
      "GET /api/invoices/sellers": () => answer(200, { sellers: [SELLER] }),
      "POST /api/invoices": () =>
        answer(201, {
          number: "1010003",
          problem: "PDF erzeugen bei odisee ist fehlgeschlagen (Status 503).",
        }),
      "POST /api/invoices/1010003/render": () =>
        answer(200, { number: "1010003", problem: null }),
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole("button", { name: "Neue Rechnung" }),
    );
    const form = within(await screen.findByRole("form", { name: "Rechnung" }));
    fireEvent.change(form.getByLabelText("Name"), {
      target: { value: "Kunde GmbH" },
    });
    expect((form.getByLabelText("Ort") as HTMLInputElement).value).toBe(
      "Hamburg",
    );
    fireEvent.change(form.getByLabelText("Bezeichnung"), {
      target: { value: "Beratung" },
    });
    fireEvent.change(form.getByLabelText("Einzelpreis"), {
      target: { value: "33,33" },
    });
    fireEvent.change(form.getByLabelText("Menge"), { target: { value: "3" } });
    expect(form.getByLabelText("Summen").textContent).toContain(
      "Brutto 118,99",
    );
    fireEvent.click(form.getByRole("button", { name: "Rechnung erzeugen" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("odisee ist fehlgeschlagen");
    const sent = calls.find(
      (c) => c.method === "POST" && c.url === "/api/invoices",
    );
    expect(sent?.body).toMatchObject({
      tenant: 1,
      range: 1,
      buyer: { name: "Kunde GmbH", city: "Hamburg" },
      lines: [
        { quantity: 3, name: "Beratung", unitPrice: 33.33, vatPercent: 19 },
      ],
    });

    fireEvent.click(
      within(alert).getByRole("button", { name: "PDF erneut erzeugen" }),
    );
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(calls.some((c) => c.url === "/api/invoices/1010003/render")).toBe(
      true,
    );
  });

  it("shows the table and the amounts in English", async () => {
    stubApi({ "GET /api/invoices": () => answer(200, LIST) });
    renderPage();
    act(() => chooseLanguage("en"));
    expect(
      (await screen.findAllByRole("columnheader")).map((h) => h.textContent),
    ).toEqual(["Number", "Recipient", "Date", "Gross", "State", "Actions"]);
    expect(screen.getAllByText("119.00")).toHaveLength(2);
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("does not show senders that did not load as missing senders", async () => {
    let calls = 0;
    stubApi({
      "GET /api/invoices": () => answer(200, LIST),
      "GET /api/invoices/sellers": () => {
        calls += 1;
        return calls === 1
          ? answer(500, { error: "kaputt" })
          : answer(200, { sellers: [] });
      },
    });
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "Neue Rechnung" }),
    );
    expect(
      await screen.findByText("Die Absender konnten nicht geladen werden."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Neu laden" }));
    expect(
      await screen.findByText(/^Es ist noch kein Absender gespeichert/),
    ).toBeTruthy();
  });

  it("says what is missing, and gives the focus back to the button", async () => {
    stubApi({
      "GET /api/invoices": () => answer(200, LIST),
      "GET /api/invoices/sellers": () => answer(200, { sellers: [SELLER] }),
    });
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "Neue Rechnung" }),
    );
    const form = within(await screen.findByRole("form", { name: "Rechnung" }));
    expect(document.activeElement).toBe(
      form.getByRole("heading", { name: "Neue Rechnung" }),
    );
    expect(form.getByRole("status").textContent).toBe(
      "Es fehlt noch der Name des Empfängers.",
    );
    fireEvent.change(form.getByLabelText("Name"), {
      target: { value: "Kunde GmbH" },
    });
    expect(form.getByRole("status").textContent).toMatch(/^Position 1 braucht/);
    fireEvent.click(form.getByRole("button", { name: "Abbrechen" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Neue Rechnung" }),
    );

    const change = screen.getByRole("button", { name: "Ändern" });
    change.focus();
    fireEvent.click(change);
    fireEvent.click(await screen.findByRole("button", { name: "Fertig" }));
    await waitFor(() => expect(document.activeElement).toBe(change));
  });

  it("stores each change of a draft, and makes the PDF only on its button", async () => {
    const calls = stubApi({
      "GET /api/invoices": () => answer(200, LIST),
      "GET /api/invoices/sellers": () => answer(200, { sellers: [SELLER] }),
      "PUT /api/invoices/1010002?render=false": () =>
        answer(200, { number: "1010002", problem: null }),
      "POST /api/invoices/1010002/render": () =>
        answer(200, { number: "1010002", problem: null }),
    });
    const writes = () =>
      calls
        .filter((c) => c.method !== "GET")
        .map((c) => `${c.method} ${c.url}`);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Ändern" }));
    const form = within(await screen.findByRole("form", { name: "Rechnung" }));

    fireEvent.change(form.getByLabelText("Ort"), { target: { value: "" } });
    expect(form.getByText(/Beim Empfänger fehlt das Feld „Ort“/)).toBeTruthy();
    fireEvent.change(form.getByLabelText("Ort"), { target: { value: "Kiel" } });
    fireEvent.change(form.getByLabelText("Rechnungsdatum"), {
      target: { value: "0202-12-19" },
    });
    expect(form.getByText(/„Rechnungsdatum“ braucht ein Datum/)).toBeTruthy();
    fireEvent.change(form.getByLabelText("Rechnungsdatum"), {
      target: { value: "2026-12-19" },
    });
    fireEvent.change(form.getByLabelText("Einzelpreis"), {
      target: { value: "" },
    });
    expect(form.getByText(/^Noch nicht gespeichert: Position 1/)).toBeTruthy();
    fireEvent.change(form.getByLabelText("Einzelpreis"), {
      target: { value: "200" },
    });
    fireEvent.blur(form.getByLabelText("Einzelpreis"));
    expect(await form.findByText("Gespeichert.")).toBeTruthy();
    expect(writes()).toEqual(["PUT /api/invoices/1010002?render=false"]);
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
      lines: [{ unitPrice: 200 }],
    });

    fireEvent.click(form.getByRole("button", { name: "PDF erzeugen" }));
    await waitFor(() =>
      expect(writes()).toEqual([
        "PUT /api/invoices/1010002?render=false",
        "POST /api/invoices/1010002/render",
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
  });

  it("opens a draft again with the change that it just stored", async () => {
    let isListSlow = false;
    stubApi({
      "GET /api/invoices": () => {
        if (isListSlow) throw new TypeError("offline");
        return answer(200, LIST);
      },
      "GET /api/invoices/sellers": () => answer(200, { sellers: [SELLER] }),
      "PUT /api/invoices/1010002?render=false": () =>
        answer(200, { number: "1010002", problem: null }),
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Ändern" }));
    isListSlow = true;
    fireEvent.change(await screen.findByLabelText("Ort"), {
      target: { value: "Kiel" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Ändern" }));
    const city = (await screen.findByLabelText("Ort")) as HTMLInputElement;
    expect(city.value).toBe("Kiel");
  });

  it("offers each earlier buyer once", () => {
    expect(earlierBuyers(LIST.invoices).map((b) => b.name)).toEqual([
      "Kunde GmbH",
    ]);
  });
});
