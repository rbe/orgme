// id: ADR-2027-01-01-n4s ADR-2026-12-19-pr2
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InvoiceSeller } from "../../../../shared/src/invoices/invoiceTypes.ts";
import { chooseLanguage } from "../../core/lib/language.ts";
import { InvoiceSellerSettings } from "./InvoiceSellerSettings.tsx";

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

beforeEach(() => chooseLanguage("de"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Shows the card and gives the senders that it writes. */
async function show() {
  const writes: InvoiceSeller[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return Response.json({ sellers: [SELLER] });
      const seller = { ...SELLER, ...JSON.parse(String(init.body)) };
      writes.push(seller);
      return Response.json(seller);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <InvoiceSellerSettings />
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Ort");
  return writes;
}

const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });

it("stores a change of a sender without a button", async () => {
  const writes = await show();
  type("Ort", "Hamburg");
  fireEvent.blur(field("Ort"));
  expect(await screen.findByText("Gespeichert.")).toBeTruthy();
  expect(writes.map((s) => s.city)).toEqual(["Hamburg"]);
});

it("names the empty field, and keeps the tenant until the field is filled", async () => {
  const writes = await show();
  type("Ort", "");
  expect(
    screen.getByText("Noch nicht gespeichert: Das Feld „Ort“ ist leer."),
  ).toBeTruthy();
  const tenant = screen.getByRole("combobox") as HTMLSelectElement;
  fireEvent.change(tenant, { target: { value: "2" } });
  await new Promise((r) => setTimeout(r, 20));
  expect(tenant.value).toBe("1");

  type("Ort", "Bremen");
  fireEvent.change(tenant, { target: { value: "2" } });
  await waitFor(() => expect(tenant.value).toBe("2"));
  expect(writes.map((s) => s.city)).toEqual(["Bremen"]);
});

it("creates a new sender with a button, and stores its changes after that", async () => {
  const writes = await show();
  const tenant = screen.getByRole("combobox");
  fireEvent.change(tenant, { target: { value: "2" } });
  const create = await screen.findByRole("button", {
    name: "Absender anlegen",
  });
  type("Ort", "Kiel");
  fireEvent.blur(field("Ort"));
  expect(writes).toEqual([]);

  fireEvent.click(create);
  await waitFor(() => expect(writes).toHaveLength(1));
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Absender anlegen" }),
    ).toBeNull(),
  );
  expect(document.activeElement).toBe(tenant);
  expect(field("Ort").value).toBe("Kiel");
});

it("says that the template waits for the sender, and does not upload it", async () => {
  await show();
  const fetched = vi.fn(async () =>
    Response.json({ error: "kaputt" }, { status: 500 }),
  );
  vi.stubGlobal("fetch", fetched);
  type("Ort", "Hamburg");
  const file = new File(["x"], "rechnung.ott");
  const input = document.querySelector('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [file] } });
  expect(
    await screen.findByText(/Die Vorlage wurde nicht hochgeladen/),
  ).toBeTruthy();
  expect(screen.queryByText(/in Odisee gespeichert/)).toBeNull();
  expect(fetched).toHaveBeenCalledOnce();
});
