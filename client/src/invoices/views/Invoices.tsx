import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Btn,
  Card,
  EmptyState,
  ErrorState,
  PageHead,
  mayLeave,
  type Autosave,
} from "@rbe/orgme-ui";
import { invoiceTotals } from "../../../../shared/src/invoices/invoiceTotals.ts";
import type {
  InvoiceDraft,
  InvoiceJson,
  InvoiceList,
  InvoiceRendered,
  InvoiceRow,
} from "../../../../shared/src/invoices/invoiceTypes.ts";
import { DesignView } from "../../core/components/DesignView.tsx";
import { useTexts } from "../../core/lib/language.ts";
import { BuyerPersons } from "../components/BuyerPersons.tsx";
import {
  ChangeInvoiceForm,
  NewInvoiceForm,
  type ChangeInvoiceFormProps,
} from "../components/InvoiceForm.tsx";
import { InvoiceTable } from "../components/InvoiceTable.tsx";
import { earlierBuyers } from "../lib/earlierBuyers.ts";
import {
  INVOICES_QUERY_KEY,
  SELLERS_QUERY_KEY,
  invoiceApi,
} from "../lib/invoiceApi.ts";
import { INVOICE_TEXTS } from "../lib/invoiceTexts.ts";

type Editing =
  | { kind: "new" }
  | { kind: "change"; invoice: InvoiceJson }
  | null;

/** What went wrong last. With a number, the PDF of that invoice can be made again. */
interface Problem {
  number: string | null;
  text: string;
}

/** The list with a stored change of a draft. Its PDF is then out of date. */
function withDraft(
  list: InvoiceList | undefined,
  number: string,
  { tenant: _tenant, range: _range, ...changed }: InvoiceDraft,
): InvoiceList | undefined {
  const withChange = (row: InvoiceRow): InvoiceRow => {
    if (row.number !== number || !row.invoice) return row;
    const { smallBusiness } = row.invoice.seller;
    const totals = invoiceTotals(changed.lines, smallBusiness);
    return {
      ...row,
      invoice: { ...row.invoice, ...changed, totals },
      hasPdf: false,
    };
  };
  return list && { invoices: list.invoices.map(withChange) };
}

/** The four writes of the page, and the problem of the last one. */
function useInvoiceWrites(closeForm: () => void) {
  const qc = useQueryClient();
  const [problem, setProblem] = useState<Problem | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: INVOICES_QUERY_KEY });

  function afterRender({ number, problem: text }: InvoiceRendered) {
    setProblem(text ? { number, text } : null);
    closeForm();
    void refresh();
  }
  function afterWrite() {
    setProblem(null);
    void refresh();
  }
  function onError(e: Error, number: string | null) {
    setProblem({ number, text: e.message });
    void refresh();
  }

  const create = useMutation({
    mutationFn: invoiceApi.create,
    onSuccess: afterRender,
    onError: (e: Error) => onError(e, null),
  });
  const render = useMutation({
    mutationFn: invoiceApi.render,
    onSuccess: afterRender,
    onError,
  });
  const markSent = useMutation({
    mutationFn: invoiceApi.markSent,
    onSuccess: afterWrite,
    onError,
  });
  const remove = useMutation({
    mutationFn: invoiceApi.remove,
    onSuccess: afterWrite,
    onError,
  });
  /** One write of the open form, which says itself when it failed. */
  async function store(number: string, draft: InvoiceDraft) {
    await invoiceApi.change(number, draft);
    setProblem(null);
    // The list reads each invoice, so it loads again only when the form closes.
    qc.setQueryData<InvoiceList>(INVOICES_QUERY_KEY, (list) =>
      withDraft(list, number, draft),
    );
  }
  const busy = [create, render, markSent, remove].some((m) => m.isPending);
  return { problem, busy, refresh, create, store, render, markSent, remove };
}

interface FormOrReasonProps extends Omit<
  ChangeInvoiceFormProps,
  "sellers" | "editing"
> {
  /** The draft that the owner changes; absent for a new invoice. */
  editing?: InvoiceJson;
  onCreate: (draft: InvoiceDraft) => void;
}

/** The form once the senders are known, or why there is no form. */
function FormOrReason({ editing, onCreate, ...props }: FormOrReasonProps) {
  const t = useTexts(INVOICE_TEXTS);
  const { data, isError, refetch } = useQuery({
    queryKey: SELLERS_QUERY_KEY,
    queryFn: invoiceApi.sellers,
  });
  if (isError && !data)
    return (
      <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
        {t("sellersFailed")}
      </ErrorState>
    );
  if (!data) return <p role="status">{t("sellersLoading")}</p>;
  const form = { sellers: data.sellers, ...props };
  if (data.sellers.length > 0)
    return editing ? (
      <ChangeInvoiceForm editing={editing} {...form} />
    ) : (
      <NewInvoiceForm onCreate={onCreate} {...form} />
    );
  return (
    <Card>
      <p>
        {t("noSeller")} <Link to="/settings">{t("toSettings")}</Link>
      </p>
      <Btn variant="secondary" onClick={props.onClose}>
        {t("close")}
      </Btn>
    </Card>
  );
}

/** Where the focus goes back to when the form closes: the button that opened it. */
function useOpener(isOpen: boolean) {
  const newInvoice = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isOpen) {
      const button = opener.current?.isConnected
        ? opener.current
        : newInvoice.current?.querySelector("button");
      if (button instanceof HTMLElement) button.focus();
    }
    wasOpen.current = isOpen;
  }, [isOpen]);
  const remember = () => {
    // Safari does not focus a clicked button; then „Neue Rechnung“ gets it.
    const active = document.activeElement;
    opener.current = active === document.body ? null : active;
  };
  return { newInvoice, remember };
}

function InvoicesPage() {
  const t = useTexts(INVOICE_TEXTS);
  const [editing, setEditing] = useState<Editing>(null);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: INVOICES_QUERY_KEY,
    queryFn: invoiceApi.list,
    retry: false,
  });
  const { problem, busy, refresh, create, store, render, markSent, remove } =
    useInvoiceWrites(() => setEditing(null));
  const openSave = useRef<Autosave | null>(null);
  const { newInvoice, remember } = useOpener(editing !== null);
  const rows = data?.invoices ?? [];

  async function openForm(next: Editing) {
    remember();
    if (await mayLeave(openSave)) setEditing(next);
  }
  function closeForm() {
    setEditing(null);
    void refresh();
  }
  /** An action of the table, which can concern the invoice of the open form. */
  const whenStored = (action: (number: string) => void) => (number: string) =>
    void mayLeave(openSave).then((isStored) => isStored && action(number));

  return (
    <div className="invoices-page">
      <PageHead title={t("title")} />

      {data && editing === null && (
        <div ref={newInvoice}>
          <Btn onClick={() => void openForm({ kind: "new" })}>
            {t("newInvoice")}
          </Btn>
        </div>
      )}

      {problem && (
        <div className="ui-error" role="alert">
          <span>{problem.text}</span>
          {problem.number && (
            <Btn
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() =>
                whenStored(render.mutate)(problem.number as string)
              }
            >
              {t("renderAgain")}
            </Btn>
          )}
        </div>
      )}

      {editing !== null && (
        <FormOrReason
          key={editing.kind === "change" ? editing.invoice.invoiceNumber : ""}
          buyers={earlierBuyers(rows)}
          editing={editing.kind === "change" ? editing.invoice : undefined}
          busy={busy}
          onCreate={create.mutate}
          onStore={store}
          onRender={render.mutate}
          onClose={closeForm}
          saveRef={openSave}
        />
      )}

      {isLoading && <p role="status">{t("loading")}</p>}
      {error && (
        <ErrorState retryLabel={t("reload")} onRetry={() => void refetch()}>
          {t("notReached", { detail: error.message })}
        </ErrorState>
      )}
      {data && rows.length === 0 && editing === null && (
        <EmptyState>{t("empty")}</EmptyState>
      )}
      {rows.length > 0 && (
        <InvoiceTable
          rows={rows}
          busy={busy}
          onChange={(invoice) => void openForm({ kind: "change", invoice })}
          onRender={whenStored(render.mutate)}
          onSent={whenStored(markSent.mutate)}
          onDelete={remove.mutate}
        />
      )}
      {rows.length > 0 && <BuyerPersons />}
    </div>
  );
}

/** „Rechnungen“ (ADR-2026-12-19-pr2 decisions 5 to 7). */
export function Invoices() {
  return (
    <DesignView>
      <InvoicesPage />
    </DesignView>
  );
}
