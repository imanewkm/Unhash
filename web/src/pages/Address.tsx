import { useInfiniteQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { TxList } from "../components/chain";
import { ErrorState, Loading, MoreButton, Reference, useContractNames, Who } from "../components/ui";
import { api } from "../lib/api";
import { shortHex } from "../lib/format";
import { useI18n, useTitle } from "../lib/i18n";
import { loadMore } from "../lib/pagination";

export function AddressPage(): JSX.Element {
  const { address = "" } = useParams();
  const { t } = useI18n();
  useTitle(`${t.address.title} ${shortHex(address)}`);
  const names = useContractNames();
  const txs = useInfiniteQuery({
    queryKey: ["address", address, "transactions"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.addressTransactions(address, { cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor,
    enabled: address !== "",
  });
  return (
    <>
      <h1 className="mb-3">{t.address.title}</h1>
      <Reference value={address} testId="address-value" />
      <p className="mb-10 mt-2 text-quiet">
        {names.has(address.toLowerCase()) ? (
          <>
            {t.address.known} <Who address={address} names={names} />.
          </>
        ) : (
          t.address.unknown
        )}
      </p>
      <h2 className="mb-4">{t.address.history}</h2>
      {txs.isLoading ? <Loading /> : null}
      {txs.isError ? <ErrorState error={txs.error} /> : null}
      {txs.data !== undefined ? <TxList transactions={txs.data.pages.flatMap((page) => page.items)} names={names} /> : null}
      {txs.hasNextPage ? <MoreButton onClick={() => void loadMore(txs)} loading={txs.isFetchingNextPage} /> : null}
    </>
  );
}
