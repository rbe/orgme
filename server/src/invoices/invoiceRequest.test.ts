// id: ADR-2026-12-19-pr2
import { describe, expect, it } from "vitest";
import { completeRequest } from "./invoiceRequest.ts";
import type {
  InvoiceJson,
  InvoiceSeller,
} from "../../../shared/src/invoices/invoiceTypes.ts";

/** Decision 8: OrgMe completes the request, and never guesses the seller or the buyer. */

const seller = (tenant: number, name: string, smallBusiness = false) =>
  ({ tenant, name, smallBusiness }) as InvoiceSeller;

const REQUEST = {
  deliveryPeriodStart: "2026-12-01",
  deliveryPeriodEnd: "2026-12-31",
  buyer: {
    id: "K-1",
    name: "Kunde GmbH",
    address: "Nebenweg 2",
    zip: "20095",
    city: "Hamburg",
  },
  lines: [{ name: "Beratung", unitPrice: 100 }],
};

const PERIOD = {
  deliveryPeriodStart: REQUEST.deliveryPeriodStart,
  deliveryPeriodEnd: REQUEST.deliveryPeriodEnd,
  lines: REQUEST.lines,
};

const earlier = (invoiceNumber: string, issueDate: string, buyer: object) =>
  ({
    invoiceNumber,
    issueDate,
    buyer: { ...REQUEST.buyer, country: "DE", ...buyer },
  }) as InvoiceJson;

const known = (...invoices: InvoiceJson[]) => ({
  sellers: [seller(1, "Muster GmbH")],
  invoices,
  today: "2026-12-31",
});

describe("completeRequest", () => {
  it("takes the address and the number range of the newest invoice date of this seller", () => {
    const invoices = known(
      earlier("2050001", "2026-12-30", { city: "Kiel" }),
      earlier("1020001", "2026-01-10", { city: "Bonn" }),
      earlier("1030001", "2026-12-01", { city: "Bremen" }),
      earlier("1010009", "2026-06-01", { city: "Ulm" }),
    );
    for (const buyer of [{ name: "KUNDE GmbH" }, { id: "K-1" }])
      expect(completeRequest({ ...PERIOD, buyer }, invoices)).toMatchObject({
        draft: { range: 3, buyer: { name: "Kunde GmbH", city: "Bremen" } },
      });
  });

  it("asks when a customer number belongs to another name, or a name to two customers", () => {
    const invoices = known(
      earlier("1010001", "2026-12-01", {}),
      earlier("1010002", "2026-12-02", { id: "K-7", city: "Kiel" }),
    );
    expect(
      completeRequest(
        { ...PERIOD, buyer: { id: "K-1", name: "Andere AG" } },
        invoices,
      ),
    ).toEqual({
      missing: ["the right customer number: K-1 belongs to Kunde GmbH"],
    });
    expect(
      completeRequest({ ...PERIOD, buyer: { name: "Kunde GmbH" } }, invoices),
    ).toEqual({ missing: ["which Kunde GmbH: K-7 in Kiel, K-1 in Hamburg"] });
  });

  it("asks which seller when there are several, and for one when there is none", () => {
    expect(
      completeRequest(REQUEST, {
        ...known(),
        sellers: [seller(1, "Muster GmbH"), seller(2, "Verein")],
      }),
    ).toEqual({ missing: ["the seller: 1 Muster GmbH, 2 Verein"] });
    expect(completeRequest(REQUEST, { ...known(), sellers: [] })).toEqual({
      missing: ["a seller: the user adds it in Einstellungen"],
    });
  });

  it("uses no VAT for a small business and the first number range without an earlier invoice", () => {
    expect(
      completeRequest(
        {
          ...REQUEST,
          tenant: 2,
          lines: [{ name: "Kurs", unitPrice: 60, vatPercent: 19 }],
        },
        {
          sellers: [seller(1, "Muster GmbH"), seller(2, "Verein", true)],
          invoices: [],
          today: "2026-12-31",
        },
      ),
    ).toMatchObject({
      draft: {
        tenant: 2,
        range: 1,
        issueDate: "2026-12-31",
        dueDate: "2027-01-14",
        buyer: { country: "DE" },
        lines: [{ quantity: 1, vatPercent: 0 }],
      },
    });
  });
});
