import { useInfiniteQuery } from "@tanstack/react-query";
import { Legend, TxList } from "../components/chain";
import { ErrorState, Loading, MoreButton, useContractNames } from "../components/ui";
import { api } from "../lib/api";
import { useI18n, useTitle } from "../lib/i18n";
import { loadMore } from "../lib/pagination";

export function TransactionsPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.tx.title);
  const names = useContractNames();
  const query = useInfiniteQuery({
    queryKey: ["transactions", "infinite"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.transactions({ cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor,
  });
  return (
    <>
      <h1 className="mb-4">{t.tx.title}</h1>
      <div className="mb-6">
        <Legend />
      </div>
      {query.isLoading ? <Loading /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
      {query.data !== undefined ? <TxList transactions={query.data.pages.flatMap((page) => page.items)} names={names} /> : null}
      {query.hasNextPage ? <MoreButton onClick={() => void loadMore(query)} loading={query.isFetchingNextPage} /> : null}
    </>
  );
}
