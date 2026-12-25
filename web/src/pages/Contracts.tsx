import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Empty, ErrorState, Loading, Page } from "../components/ui";
import { eventNames } from "../lib/abi";
import { api } from "../lib/api";
import { useI18n, useTitle } from "../lib/i18n";

export function ContractsPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.contract.title);
  const query = useQuery({ queryKey: ["contracts"], queryFn: api.contracts });
  return (
    <Page
      band={
        <>
          <h1>{t.contract.title}</h1>
          <p className="mt-3 max-w-2xl text-pale">{t.contract.intro}</p>
        </>
      }
    >
      {query.isLoading ? <Loading /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
      {query.data?.length === 0 ? <Empty label={t.contract.none} /> : null}
      {query.data !== undefined && query.data.length > 0 ? (
        <ul className="divide-y divide-line border-y border-line" data-testid="contract-list">
          {query.data.map((contract) => (
            <li key={contract.address} className="py-4">
              <Link to={`/contracts/${contract.address}`} className="link text-xl font-bold">
                {contract.name ?? t.contract.unnamed}
              </Link>
              <p>
                <span className="text-quiet">{t.contract.canRead}:</span> {eventNames(contract.abi).join(", ") || "0"}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </Page>
  );
}
