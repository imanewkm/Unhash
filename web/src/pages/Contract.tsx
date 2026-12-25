import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { EventList } from "../components/EventList";
import { ErrorState, Reference } from "../components/ui";
import { api } from "../lib/api";
import { useI18n, useTitle } from "../lib/i18n";

export function ContractPage(): JSX.Element {
  const { address = "" } = useParams();
  const { t } = useI18n();
  const contracts = useQuery({ queryKey: ["contracts"], queryFn: api.contracts });
  const contract = contracts.data?.find((c) => c.address.toLowerCase() === address.toLowerCase());
  const title = contract?.name ?? t.contract.unnamed;
  useTitle(contracts.isLoading ? t.contract.one : title);
  return (
    <>
      <h1 className="mb-3">{contracts.isLoading ? t.contract.one : title}</h1>
      <Reference value={address} />
      <p className="mb-10 mt-2">
        {contract?.fromBlock != null ? (
          <span className="mr-6 text-quiet">
            {t.contract.since} {contract.fromBlock}
          </span>
        ) : null}
        <Link to={`/address/${address}`} className="link">
          {t.contract.transactions}
        </Link>
      </p>
      {contracts.isError ? <ErrorState error={contracts.error} /> : null}
      <h2 className="mb-4">{t.event.ofContract}</h2>
      <EventList address={address} />
    </>
  );
}
