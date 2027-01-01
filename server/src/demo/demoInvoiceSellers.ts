/**
 * The senders of the invented invoices. rbe/erechnung writes the invoices of
 * the same senders in its demo data, and rbe/odisee26 the templates, so the
 * fields and the template names must stay equal there.
 */

import type { InvoiceSeller } from "../../../shared/src/invoices/invoiceTypes.ts";
import { DEMO_IBAN } from "./demoWorld.ts";

const ALEX_MUSTER = {
  address: "Lindenhof 12",
  zip: "12345",
  city: "Musterstadt",
  country: "DE",
  contact: "Alex Muster",
  iban: DEMO_IBAN,
  bic: "MUSTDEFFXXX",
};

export const DEMO_SELLERS: InvoiceSeller[] = [
  {
    ...ALEX_MUSTER,
    tenant: 1,
    name: "Alex Muster Fotografie",
    taxId: "11/111/11111",
    vatId: "DE999999999",
    smallBusiness: false,
    template: "demo-rechnung",
  },
  {
    ...ALEX_MUSTER,
    tenant: 2,
    name: "Alex Muster Fotokurse",
    taxId: "11/111/22222",
    vatId: "",
    smallBusiness: true,
    template: "demo-kleinunternehmer",
  },
];
