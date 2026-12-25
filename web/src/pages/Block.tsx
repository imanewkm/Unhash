import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { TxList } from "../components/chain";
import { ErrorState, Fact, Facts, Loading, MoreButton, Page, Reference, useContractNames, useStatus, Who } from "../components/ui";
import { api } from "../lib/api";
import { formatDate, formatGwei, formatNumber, gasPercent } from "../lib/format";
import { useI18n, useTitle } from "../lib/i18n";
import { loadMore } from "../lib/pagination";

export function BlockPage(): JSX.Element {
  const { number = "" } = useParams();
  const { t, lang } = useI18n();
  const names = useContractNames();
  const status = useStatus();
  const query = useQuery({ queryKey: ["block", number], queryFn: () => api.block(number), enabled: number !== "" });
  const block = query.data;
  const title = block !== undefined ? t.block.title(formatNumber(block.number, lang)) : /^\d{1,15}$/.test(number) ? t.block.title(number) : t.block.of;
  useTitle(title);
  const txs = useInfiniteQuery({
    queryKey: ["block", block?.number, "transactions"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.blockTransactions(block?.number ?? 0, { cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor,
    enabled: block !== undefined,
  });
  const head = status.data?.indexedHead ?? null;

  return (
    <Page
      band={
        <>
          <h1>{title}</h1>
          {block !== undefined ? (
          <nav className="mt-3 flex gap-6" aria-label={t.block.of}>
            {block.number > (status.data?.coverage.from ?? 0) ? (
              <Link to={`/block/${block.number - 1}`} className="underline underline-offset-3">
                {t.block.previous}
              </Link>
            ) : null}
            {head !== null && block.number < head ? (
              <Link to={`/block/${block.number + 1}`} className="underline underline-offset-3">
                {t.block.next}
              </Link>
            ) : null}
          </nav>
          ) : null}
        </>
      }
    >
      {query.isLoading ? <Loading /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
      {block !== undefined ? (
        <div className="space-y-12">
          <div>
            <Facts>
              <Fact label={t.block.when}>{formatDate(block.timestamp, lang)}</Fact>
              <Fact label={t.block.holds}>{t.tx.count(block.transactionCount)}</Fact>
              <Fact label={t.block.full} help={t.block.fullHelp}>
                {gasPercent(block.gasUsed, block.gasLimit, lang)}
              </Fact>
              {block.miner !== null ? (
                <Fact label={t.block.who}>
                  <Who address={block.miner} names={names} />
                </Fact>
              ) : null}
            </Facts>
          </div>

          <section>
            <h2 className="mb-4">{t.block.inside}</h2>
            {txs.isLoading ? <Loading /> : null}
            {txs.isError ? <ErrorState error={txs.error} /> : null}
            {txs.data !== undefined ? <TxList transactions={txs.data.pages.flatMap((page) => page.items)} names={names} showBlock={false} /> : null}
            {txs.hasNextPage ? <MoreButton onClick={() => void loadMore(txs)} loading={txs.isFetchingNextPage} /> : null}
          </section>

          <details>
            <summary className="mb-4 cursor-pointer py-2 text-xl font-bold">{t.tech.title}</summary>
            <Facts>
              <Fact label={t.tech.hash}>
                <Reference value={block.hash} testId="block-hash" />
              </Fact>
              <Fact label={t.block.parent}>
                <Reference value={block.parentHash} />
              </Fact>
              <Fact label={t.tech.gas}>
                {formatNumber(block.gasUsed, lang)} / {formatNumber(block.gasLimit, lang)}
              </Fact>
              {block.baseFeePerGas !== null ? <Fact label={t.block.baseFee}>{formatGwei(block.baseFeePerGas, lang)}</Fact> : null}
            </Facts>
          </details>
        </div>
      ) : null}
    </Page>
  );
}
