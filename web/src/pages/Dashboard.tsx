import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Chain, Counts, Flow, TxList } from "../components/chain";
import { ErrorState, Loading, Page, SearchBar, useContractNames, useStatus } from "../components/ui";
import { api } from "../lib/api";
import { formatAgo, formatDate, formatNumber } from "../lib/format";
import { useI18n, useTitle } from "../lib/i18n";
import { SAMPLE_NETWORK, sentenceFor } from "../lib/story";

const BLOCKS = 6;

export function DashboardPage(): JSX.Element {
  const { t, lang } = useI18n();
  useTitle("");
  const names = useContractNames();
  const status = useStatus();
  const blocks = useQuery({ queryKey: ["blocks", { limit: 25 }], queryFn: () => api.blocks({ limit: 25 }) });
  const transactions = useQuery({ queryKey: ["transactions", { limit: 72 }], queryFn: () => api.transactions({ limit: 72 }) });
  const error = blocks.error ?? transactions.error ?? status.error;
  const times = useMemo(() => new Map(blocks.data?.items.map((block) => [block.hash as string, block.timestamp])), [blocks.data]);

  const latest = blocks.data?.items.slice(0, BLOCKS) ?? [];
  const all = transactions.data?.items ?? [];
  const inside = all.filter((tx) => latest.some((block) => block.hash === tx.blockHash));
  // Very full blocks hold more transactions than this page loads: better no counts than wrong ones.
  const complete = latest.length > 0 && inside.length === latest.reduce((sum, block) => sum + block.transactionCount, 0);
  const payment = all.find((tx) => sentenceFor(tx, names) === "move");
  const paidAt = payment !== undefined ? times.get(payment.blockHash) : undefined;

  return (
    <Page
      band={
        <div className="grid items-center gap-x-14 gap-y-8 lg:grid-cols-[1fr_30rem]">
          <div>
            <h1 className="sm:!text-5xl">{t.home.title}</h1>
            <p className="mb-6 mt-4 text-lg text-pale">{t.home.intro}</p>
            <SearchBar />
          </div>
          {payment !== undefined ? (
            <section className="card" data-testid="latest-payment">
              <h2 className="mb-5 !text-lg">{t.home.latestPayment}</h2>
              <Flow tx={payment} names={names} />
              <p className="mt-5 flex flex-wrap gap-x-4 border-t border-line pt-3.5 text-sm text-quiet">
                {paidAt !== undefined ? <span title={formatDate(paidAt, lang)}>{formatAgo(paidAt, lang)}</span> : null}
                <Link to={`/tx/${payment.hash}`} className="link font-semibold">
                  {t.home.seePayment}
                </Link>
              </p>
            </section>
          ) : null}
        </div>
      }
    >
      {error !== null ? <ErrorState error={error} /> : null}
      {error === null && (blocks.data === undefined || transactions.data === undefined) ? <Loading /> : null}

      {blocks.data !== undefined && transactions.data !== undefined ? (
        <div className="space-y-12">
          <section>
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6">
              <h2>{t.home.latestBlocks}</h2>
              <Link to="/blocks" className="link">
                {t.home.allBlocks}
              </Link>
            </div>
            <Chain blocks={latest} transactions={all} names={names} />
          </section>

          <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[1fr_19rem]">
            <section>
              <h2 className="mb-4">{t.home.justHappened}</h2>
              <TxList transactions={all.slice(0, 8)} names={names} times={times} />
              <p className="mt-4">
                <Link to="/transactions" className="link">
                  {t.home.allTransactions}
                </Link>
              </p>
            </section>
            <div className="space-y-10">
              {complete ? (
                <section>
                  <h2 className="mb-2">{t.home.lastBlocks(latest.length)}</h2>
                  <Counts transactions={inside} names={names} />
                </section>
              ) : null}
              {status.data !== undefined ? (
                <section data-testid="network" className="space-y-1.5">
                  <h2>{t.home.network}</h2>
                  <p>{status.data.chain.networkName === SAMPLE_NETWORK ? t.state.sample : status.data.chain.networkName}</p>
                  {status.data.lastSyncAt !== null ? (
                    <p title={formatDate(status.data.lastSyncAt, lang)}>{t.home.checked(formatAgo(status.data.lastSyncAt, lang))}</p>
                  ) : null}
                  {status.data.lastFinalizedNumber !== null ? <p>{t.home.settled(formatNumber(status.data.lastFinalizedNumber, lang))}</p> : null}
                </section>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </Page>
  );
}
