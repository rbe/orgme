import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, Card } from "@rbe/orgme-ui";
import type { InvoiceSeller } from "../../../../shared/src/invoices/invoiceTypes.ts";
import { useTexts } from "../../core/lib/language.ts";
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

/** The senders of the invoices, one for each tenant digit (ADR-2026-12-19-pr2 decisions 1 and 2). */
export function InvoiceSellerSettings() {
  const t = useTexts(INVOICE_TEXTS);
  const qc = useQueryClient();
  const { data, isError, refetch } = useQuery({
    queryKey: SELLERS_QUERY_KEY,
    queryFn: invoiceApi.sellers,
  });
  const [tenant, setTenant] = useState(1);
  const [form, setForm] = useState<InvoiceSeller | null>(null);
  const [message, setMessage] = useState("");
  const stored = data?.sellers.find((s) => s.tenant === tenant);
  const shown =
    form?.tenant === tenant ? form : (stored ?? emptySeller(tenant));

  const onError = (e: Error) => setMessage(e.message);
  const save = useMutation({
    mutationFn: invoiceApi.saveSeller,
    onSuccess: () => {
      setMessage(t("sellerSaved", { tenant }));
      setForm(null);
      void qc.invalidateQueries({ queryKey: SELLERS_QUERY_KEY });
    },
    onError,
  });
  const upload = useMutation({
    mutationFn: (file: File) => invoiceApi.uploadTemplate(tenant, file),
    onSuccess: () => setMessage(t("templateSaved", { tenant })),
    onError,
  });

  const set = (key: keyof InvoiceSeller, value: string | boolean) =>
    setForm({ ...shown, [key]: value });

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
                value={tenant}
                onChange={(e) => {
                  setTenant(Number(e.target.value));
                  setMessage("");
                }}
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
            {TEXT_FIELDS.map(([key, label]) => (
              <label key={key} className="design-view-field">
                {t(label)}
                <input
                  value={String(shown[key])}
                  onChange={(e) => set(key, e.target.value)}
                />
              </label>
            ))}
          </div>
          <label className="invoices-check">
            <input
              type="checkbox"
              checked={shown.smallBusiness}
              onChange={(e) => set("smallBusiness", e.target.checked)}
            />
            {t("smallBusiness")}
          </label>
          <div className="design-view-actions">
            <Btn disabled={save.isPending} onClick={() => save.mutate(shown)}>
              {t("saveSeller")}
            </Btn>
            <TemplateUpload
              disabled={!stored || upload.isPending}
              onPick={(file) => upload.mutate(file)}
            />
          </div>
          {!stored && <p className="ui-sub">{t("saveFirst")}</p>}
          <p className="ui-sub" role="status">
            {message}
          </p>
        </>
      )}
    </Card>
  );
}
