import { useInfiniteQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { TxList } from "../components/chain";
import { Avatar, ErrorState, Loading, MoreButton, nameOf, Page, Reference, useContractNames, Who } from "../components/ui";
import { api } from "../lib/api";
import { useI18n, useTitle } from "../lib/i18n";
import { loadMore } from "../lib/pagination";

export function AddressPage(): JSX.Element {
  const { address = "" } = useParams();
  const { t } = useI18n();
  const names = useContractNames();
  const isContract = names.has(address.toLowerCase());
  const title = nameOf(address, names, t.contract.unnamed);
  useTitle(title);
  const txs = useInfiniteQuery({
    queryKey: ["address", address, "transactions"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.addressTransactions(address, { cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor,
    enabled: address !== "",
  });
  return (
    <Page
      band={
        <>
          <div className="mb-3 flex items-center gap-4">
            {isContract ? null : <Avatar address={address} large />}
            <h1>{title}</h1>
          </div>
          <Reference value={address} testId="address-value" />
          <p className="mt-2 max-w-3xl text-pale">
            {isContract ? (
              <>
                {t.address.known} <Who address={address} names={names} />.
              </>
            ) : (
              t.address.unknown
            )}
          </p>
        </>
      }
    >
      <h2 className="mb-4">{t.address.history}</h2>
      {txs.isLoading ? <Loading /> : null}
      {txs.isError ? <ErrorState error={txs.error} /> : null}
      {txs.data !== undefined ? <TxList transactions={txs.data.pages.flatMap((page) => page.items)} names={names} /> : null}
      {txs.hasNextPage ? <MoreButton onClick={() => void loadMore(txs)} loading={txs.isFetchingNextPage} /> : null}
    </Page>
  );
}
