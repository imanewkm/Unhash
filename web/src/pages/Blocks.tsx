import { useInfiniteQuery } from "@tanstack/react-query";
import { BlockList } from "../components/chain";
import { ErrorState, Loading, MoreButton } from "../components/ui";
import { api } from "../lib/api";
import { useI18n, useTitle } from "../lib/i18n";
import { loadMore } from "../lib/pagination";

export function BlocksPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.nav.blocks);
  const query = useInfiniteQuery({
    queryKey: ["blocks", "infinite"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.blocks({ cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor,
  });
  return (
    <>
      <h1 className="mb-6">{t.nav.blocks}</h1>
      {query.isLoading ? <Loading /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
      {query.data !== undefined ? <BlockList blocks={query.data.pages.flatMap((page) => page.items)} /> : null}
      {query.hasNextPage ? <MoreButton onClick={() => void loadMore(query)} loading={query.isFetchingNextPage} /> : null}
    </>
  );
}
