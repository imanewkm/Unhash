import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Chain, Legend, TxList } from "../components/chain";
import { ErrorState, Fact, Facts, Loading, SearchBar, useContractNames, useStatus } from "../components/ui";
import { api } from "../lib/api";
import { formatAgo, formatDate, formatNumber } from "../lib/format";
import { useI18n, useTitle } from "../lib/i18n";
import { SAMPLE_NETWORK } from "../lib/story";

export function DashboardPage(): JSX.Element {
  const { t, lang } = useI18n();
  useTitle("");
  const names = useContractNames();
  const status = useStatus();
  const blocks = useQuery({ queryKey: ["blocks", { limit: 12 }], queryFn: () => api.blocks({ limit: 12 }) });
  const transactions = useQuery({ queryKey: ["transactions", { limit: 72 }], queryFn: () => api.transactions({ limit: 72 }) });
  const error = blocks.error ?? transactions.error ?? status.error;
  const blockLink = (n: number | null) =>
    n === null ? "…" : <Link to={`/block/${n}`} className="link tabular-nums">{t.block.title(formatNumber(n, lang))}</Link>;

  return (
    <div className="space-y-14">
      <section>
        <h1 className="sm:!text-5xl">{t.home.title}</h1>
        <p className="mb-6 mt-4 max-w-2xl text-lg">{t.home.intro}</p>
        <SearchBar />
      </section>

      {error !== null ? <ErrorState error={error} /> : null}

      <section aria-label={t.home.latestBlocks}>
        {blocks.data !== undefined && transactions.data !== undefined ? (
          <>
            <Chain blocks={blocks.data.items} transactions={transactions.data.items} names={names} />
            <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <Legend />
              <Link to="/blocks" className="link">
                {t.home.allBlocks}
              </Link>
            </div>
          </>
        ) : error === null ? (
          <Loading />
        ) : null}
      </section>

      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[1fr_21rem]">
        <section>
          <h2 className="mb-4">{t.home.justHappened}</h2>
          {transactions.data !== undefined ? (
            <>
              <TxList transactions={transactions.data.items.slice(0, 8)} names={names} />
              <p className="mt-4">
                <Link to="/transactions" className="link">
                  {t.home.allTransactions}
                </Link>
              </p>
            </>
          ) : null}
        </section>
        {status.data !== undefined ? (
          <section data-testid="network" className="[&_dl>div]:block">
            <h2 className="mb-4">{t.home.network}</h2>
            <Facts>
              <Fact label={t.home.name}>{status.data.chain.networkName === SAMPLE_NETWORK ? t.state.sample : status.data.chain.networkName}</Fact>
              <Fact label={t.home.latest}>{blockLink(status.data.indexedHead)}</Fact>
              <Fact label={t.home.settled} help={t.home.settledHelp}>
                {blockLink(status.data.lastFinalizedNumber)}
              </Fact>
              {status.data.lastSyncAt !== null ? (
                <Fact label={t.home.checked}>
                  <span title={formatDate(status.data.lastSyncAt, lang)}>{formatAgo(status.data.lastSyncAt, lang)}</span>
                </Fact>
              ) : null}
              <Fact label={t.home.chainId}>{status.data.chain.chainId}</Fact>
            </Facts>
          </section>
        ) : null}
      </div>
    </div>
  );
}
