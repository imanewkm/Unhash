import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { EventList } from "../components/EventList";
import { CopyButton, ErrorState, Page } from "../components/ui";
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
    <Page
      band={
        <>
          <h1>{contracts.isLoading ? t.contract.one : title}</h1>
          <p className="mt-3 flex flex-wrap items-baseline gap-x-6 text-pale">
            {contract?.fromBlock != null ? (
              <span>
                {t.contract.since} {contract.fromBlock}
              </span>
            ) : null}
            <Link to={`/address/${address}`} className="text-white underline underline-offset-3">
              {t.contract.transactions}
            </Link>
            <CopyButton value={address} label={t.address.copy} />
          </p>
        </>
      }
    >
      {contracts.isError ? <ErrorState error={contracts.error} /> : null}
      <h2 className="mb-4">{t.event.ofContract}</h2>
      <EventList address={address} />
    </Page>
  );
}
