import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Btn, Card, ErrorState } from "@rbe/orgme-ui";
import type { LinkedBuyer } from "../../../../shared/src/invoices/invoiceTypes.ts";
import { api, type Entity } from "../../core/lib/api.ts";
import { useTexts } from "../../core/lib/language.ts";
import { entityPath } from "../../entities/lib/entityPath.ts";
import { BUYERS_QUERY_KEY, invoiceApi } from "../lib/invoiceApi.ts";
import { INVOICE_TEXTS } from "../lib/invoiceTexts.ts";

const nameKey = (name: string) => name.trim().toLocaleLowerCase("de");

/** The person that the row offers before the owner picks one: the link, or the only person with the same name. */
function offeredPerson(buyer: LinkedBuyer, persons: readonly Entity[]): string {
  if (buyer.person) return buyer.person;
  const key = nameKey(buyer.name);
  const same = persons.filter(({ name }) => nameKey(name) === key);
  return same.length === 1 ? same[0].id : "";
}

/** Stores or removes the link of one buyer. Only a click of the owner calls it. */
function useBuyerLink(buyer: LinkedBuyer, onStored: () => void) {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorHandledLocally: true },
    mutationFn: (person: string) =>
      person
        ? invoiceApi.linkBuyer(buyer, person)
        : invoiceApi.unlinkBuyer(buyer),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: BUYERS_QUERY_KEY });
      await qc.invalidateQueries({ queryKey: ["subsystem-persons"] });
      onStored();
    },
  });
}

function PersonOptions({
  linked,
  persons,
}: {
  linked?: string;
  persons: readonly Entity[];
}) {
  const t = useTexts(INVOICE_TEXTS);
  const isDeleted = linked && !persons.some(({ id }) => id === linked);
  return (
    <>
      <option value="">{t("nobody")}</option>
      {isDeleted && <option value={linked}>{t("deletedPerson")}</option>}
      {persons.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </>
  );
}

function BuyerRow({
  buyer,
  persons,
}: {
  buyer: LinkedBuyer;
  persons: readonly Entity[];
}) {
  const t = useTexts(INVOICE_TEXTS);
  const hintId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const store = useBuyerLink(buyer, () => setPicked(null));
  const value = picked ?? offeredPerson(buyer, persons);
  const isStored = value === (buyer.person ?? "");
  const isSuggested = picked === null && !isStored;
  const target = persons.find(({ id }) => id === buyer.person);
  const action = value === "" && buyer.person ? "unlink" : "link";
  return (
    <tr>
      <td>{buyer.name}</td>
      <td className="invoices-number">{buyer.buyer}</td>
      <td className="invoices-number">{buyer.tenant}</td>
      <td>
        <div className="design-view-actions">
          <select
            aria-label={t("personOf", { name: buyer.name })}
            aria-describedby={isSuggested ? hintId : undefined}
            value={value}
            disabled={store.isPending}
            onChange={(e) => setPicked(e.target.value)}
          >
            <PersonOptions linked={buyer.person} persons={persons} />
          </select>
          <Btn
            variant="secondary"
            size="sm"
            aria-label={t(`${action}Named`, { name: buyer.name })}
            disabled={isStored || store.isPending}
            onClick={() => store.mutate(value)}
          >
            {t(action)}
          </Btn>
          {isSuggested && <span id={hintId}>{t("sameName")}</span>}
          {isStored && target && (
            <Link
              className="ui-btn ui-btn--secondary ui-btn--sm"
              to={entityPath(target.id)}
            >
              {t("openPerson", { name: target.name })}
            </Link>
          )}
        </div>
        {store.isError && (
          <p className="ui-error" role="alert">
            {t("linkFailed", { detail: store.error.message })}
          </p>
        )}
      </td>
    </tr>
  );
}

/** Which person of OrgMe each buyer is. An equal name is only offered: the owner makes the link. */
export function BuyerPersons() {
  const t = useTexts(INVOICE_TEXTS);
  const buyers = useQuery({
    queryKey: BUYERS_QUERY_KEY,
    queryFn: invoiceApi.buyers,
    meta: { errorHandledLocally: true },
    retry: false,
  });
  const persons = useQuery({
    queryKey: ["entities", "person"],
    queryFn: () => api.entities.list({ type: "person" }),
    meta: { errorHandledLocally: true },
  });
  const failed = [buyers, persons].filter((q) => q.isError && !q.data);
  if (failed.length > 0)
    return (
      <ErrorState
        retryLabel={t("reload")}
        onRetry={() => failed.forEach((q) => void q.refetch())}
      >
        {t("buyersFailed")}
      </ErrorState>
    );
  if (!buyers.data || !persons.data || buyers.data.buyers.length === 0)
    return null;
  return (
    <Card>
      <h2 className="ui-section-title">{t("buyerPersons")}</h2>
      <p>{t("buyerPersonsIntro")}</p>
      <div className="ui-scroll">
        <table className="invoices-table">
          <thead>
            <tr>
              <th>{t("buyer")}</th>
              <th>{t("buyerId")}</th>
              <th>{t("tenant")}</th>
              <th>{t("person")}</th>
            </tr>
          </thead>
          <tbody>
            {buyers.data.buyers.map((buyer) => (
              <BuyerRow
                key={`${buyer.tenant}:${buyer.buyer}`}
                buyer={buyer}
                persons={persons.data}
              />
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
