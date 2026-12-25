import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Empty, ErrorState, Loading } from "../components/ui";
import { eventNames } from "../lib/abi";
import { api } from "../lib/api";
import { shortHex } from "../lib/format";
import { useI18n, useTitle } from "../lib/i18n";

export function ContractsPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.contract.title);
  const query = useQuery({ queryKey: ["contracts"], queryFn: api.contracts });
  return (
    <>
      <h1>{t.contract.title}</h1>
      <p className="mb-6 mt-3 max-w-2xl">{t.contract.intro}</p>
      {query.isLoading ? <Loading /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
      {query.data?.length === 0 ? <Empty label={t.contract.none} /> : null}
      {query.data !== undefined && query.data.length > 0 ? (
        <ul className="divide-y divide-line border-y border-line" data-testid="contract-list">
          {query.data.map((contract) => (
            <li key={contract.address} className="py-4">
              <Link to={`/contracts/${contract.address}`} className="link text-xl font-bold">
                {contract.name ?? t.contract.unnamed}
              </Link>{" "}
              <span className="mono text-quiet">{shortHex(contract.address)}</span>
              <p>
                <span className="text-quiet">{t.contract.canRead}:</span> {eventNames(contract.abi).join(", ") || "0"}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
