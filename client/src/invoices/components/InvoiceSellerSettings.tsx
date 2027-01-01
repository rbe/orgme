import { useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, Card, mayLeave, useAutosave, type Autosave } from "@rbe/orgme-ui";
import type {
  InvoiceSeller,
  InvoiceSellerList,
} from "../../../../shared/src/invoices/invoiceTypes.ts";
import { SaveLine } from "../../core/components/SaveLine.tsx";
import { useTexts } from "../../core/lib/language.ts";
import { useStoreWrite } from "../../core/lib/useStoreWrite.ts";
import { SELLERS_QUERY_KEY, invoiceApi } from "../lib/invoiceApi.ts";
import { INVOICE_TEXTS, type InvoiceText } from "../lib/invoiceTexts.ts";

const TENANTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const TEXT_FIELDS: readonly [keyof InvoiceSeller, InvoiceText][] = [
  ["name", "name"],
  ["address", "address"],
  ["zip", "zip"],
  ["city", "city"],
  ["country", "country"],
  ["contact", "contact"],
  ["taxId", "taxId"],
  ["vatId", "vatId"],
  ["iban", "iban"],
  ["bic", "bic"],
  ["template", "template"],
];

function emptySeller(tenant: number): InvoiceSeller {
  return {
    tenant,
    name: "",
    address: "",
    zip: "",
    city: "",
    country: "DE",
    contact: "",
    taxId: "",
    vatId: "",
    iban: "",
    bic: "",
    smallBusiness: false,
    template: "rechnung",
  };
}

function TemplateUpload({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (file: File) => void;
}) {
  const t = useTexts(INVOICE_TEXTS);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Btn
        variant="secondary"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {t("upload")}
      </Btn>
      <input
        ref={input}
        type="file"
        accept=".ott,application/vnd.oasis.opendocument.text-template"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** What an invoice needs of its sender, as the server checks it. */
function firstMissing(seller: InvoiceSeller): InvoiceText | null {
  const optional = seller.smallBusiness ? ["contact", "vatId"] : ["contact"];
  const missing = TEXT_FIELDS.find(
    ([key]) => !optional.includes(key) && String(seller[key]).trim() === "",
  );
  return missing?.[1] ?? null;
}

function SellerFields({
  seller,
  onChange,
}: {
  seller: InvoiceSeller;
  onChange: (seller: InvoiceSeller) => void;
}) {
  const t = useTexts(INVOICE_TEXTS);
  return (
    <>
      <div className="design-view-fields">
        {TEXT_FIELDS.map(([key, label]) => (
          <label key={key} className="design-view-field">
            {t(label)}
            <input
              value={String(seller[key])}
              onChange={(e) => onChange({ ...seller, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <label className="invoices-check">
        <input
          type="checkbox"
          checked={seller.smallBusiness}
          onChange={(e) =>
            onChange({ ...seller, smallBusiness: e.target.checked })
          }
        />
        {t("smallBusiness")}
      </label>
    </>
  );
}

/** Puts a stored sender into the list, without another read. */
function useSellerWrite() {
  const qc = useQueryClient();
  return async (seller: InvoiceSeller) => {
    const stored = await invoiceApi.saveSeller(seller);
    qc.setQueryData<InvoiceSellerList>(SELLERS_QUERY_KEY, (now) => {
      const others = (now?.sellers ?? []).filter(
        (s) => s.tenant !== stored.tenant,
      );
      const sellers = [...others, stored].sort((a, b) => a.tenant - b.tenant);
      return { sellers };
    });
  };
}

function NewSeller({
  tenant,
  onCreated,
}: {
  tenant: number;
  onCreated: () => void;
}) {
  const t = useTexts(INVOICE_TEXTS);
  const [seller, setSeller] = useState(() => emptySeller(tenant));
  const write = useSellerWrite();
  const create = useMutation({
    mutationFn: write,
    meta: { errorHandledLocally: true },
    onSuccess: onCreated,
  });
  return (
    <>
      <SellerFields seller={seller} onChange={setSeller} />
      <div className="design-view-actions">
        <Btn disabled={create.isPending} onClick={() => create.mutate(seller)}>
          {t("createSeller")}
        </Btn>
      </div>
      <p className="ui-sub">{t("saveFirst")}</p>
      {create.error && (
        <p className="ui-error" role="alert">
          {create.error.message}
        </p>
      )}
    </>
  );
}

/** The fields of a stored sender. Each change is stored at once. */
function StoredSeller({
  stored,
  saveRef,
}: {
  stored: InvoiceSeller;
  saveRef: RefObject<Autosave | null>;
}) {
  const t = useTexts(INVOICE_TEXTS);
  const { tenant } = stored;
  const [seller, setSeller] = useState(stored);
  const missing = firstMissing(seller);
  const write = useStoreWrite(useSellerWrite());
  const save = useAutosave(missing ? null : seller, write, {
    leave: invoiceApi.saveSeller,
    typed: seller,
    ref: saveRef,
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      // The server stores the template under the name of the stored sender.
      if (!(await save.flush())) throw new Error(t("templateNotSent"));
      await invoiceApi.uploadTemplate(tenant, file);
    },
    meta: { errorHandledLocally: true },
  });
  return (
    <div onBlur={save.onBlur}>
      <SellerFields seller={seller} onChange={setSeller} />
      <SaveLine
        save={save}
        invalid={missing ? t("fieldMissing", { field: t(missing) }) : ""}
      />
      <div className="design-view-actions">
        <TemplateUpload
          disabled={save.stuck || upload.isPending}
          onPick={(file) => upload.mutate(file)}
        />
      </div>
      <p className="ui-sub" role="status">
        {upload.isSuccess ? t("templateSaved", { tenant }) : ""}
      </p>
      {upload.error && (
        <p className="ui-error" role="alert">
          {upload.error.message}
        </p>
      )}
    </div>
  );
}

/** The senders of the invoices, one for each tenant digit (ADR-2026-12-19-pr2 decisions 1 and 2). */
export function InvoiceSellerSettings() {
  const t = useTexts(INVOICE_TEXTS);
  const { data, isError, refetch } = useQuery({
    queryKey: SELLERS_QUERY_KEY,
    queryFn: invoiceApi.sellers,
  });
  const [tenant, setTenant] = useState(1);
  const openForm = useRef<Autosave | null>(null);
  const tenantSelect = useRef<HTMLSelectElement>(null);
  const stored = data?.sellers.find((s) => s.tenant === tenant);

  async function choose(next: number) {
    if (await mayLeave(openForm)) setTenant(next);
  }

  return (
    <Card title={t("title")}>
      <p className="ui-sub">{t("sellerIntro")}</p>
      {isError && !data ? (
        // Without the stored senders, an empty form could overwrite one.
        <div className="ui-error" role="alert">
          <span>{t("sellersFailed")}</span>
          <Btn variant="secondary" size="sm" onClick={() => void refetch()}>
            {t("reload")}
          </Btn>
        </div>
      ) : !data ? (
        <p role="status">{t("sellersLoading")}</p>
      ) : (
        <>
          <div className="design-view-fields">
            <label className="design-view-field">
              {t("tenant")}
              <select
                ref={tenantSelect}
                value={tenant}
                onChange={(e) => void choose(Number(e.target.value))}
              >
                {TENANTS.map((n) => (
                  <option key={n} value={n}>
                    {data.sellers.some((s) => s.tenant === n)
                      ? t("stored", { tenant: n })
                      : n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {stored ? (
            <StoredSeller key={tenant} stored={stored} saveRef={openForm} />
          ) : (
            <NewSeller
              key={tenant}
              tenant={tenant}
              // The button goes, so the focus gets a place that stays.
              onCreated={() => tenantSelect.current?.focus()}
            />
          )}
        </>
      )}
    </Card>
  );
}
