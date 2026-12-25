import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Flow, Sentence } from "../components/chain";
import { EventRows } from "../components/EventList";
import { Account, ErrorState, Fact, Facts, Loading, Page, Reference, useContractNames, useStatus } from "../components/ui";
import { api } from "../lib/api";
import { formatAgo, formatDate, formatEth, formatGwei, formatNumber, shortHex } from "../lib/format";
import { useI18n, useTitle } from "../lib/i18n";

export function TransactionPage(): JSX.Element {
  const { hash = "" } = useParams();
  const { t, lang } = useI18n();
  useTitle(`${t.event.see} ${shortHex(hash)}`);
  const names = useContractNames();
  const status = useStatus();
  const query = useQuery({ queryKey: ["transaction", hash], queryFn: () => api.transaction(hash), enabled: hash !== "" });
  const tx = query.data;
  const block = useQuery({
    queryKey: ["block", String(tx?.blockNumber)],
    queryFn: () => api.block(tx?.blockNumber ?? 0),
    enabled: tx !== undefined,
  });

  if (tx === undefined) {
    return (
      <Page band={<h1>{t.event.see}</h1>}>{query.isError ? <ErrorState error={query.error} /> : <Loading />}</Page>
    );
  }

  const settledUpTo = status.data?.lastFinalizedNumber ?? null;
  const settled = settledUpTo !== null && tx.blockNumber <= settledUpTo;
  const depth = tx.confirmations;

  return (
    <Page
      overlap
      band={
        <>
          <h1 className="max-w-4xl" data-testid="tx-sentence">
            <Sentence tx={tx} names={names} />
          </h1>
          {block.data !== undefined ? <p className="mt-3 text-pale">{formatAgo(block.data.timestamp, lang)}</p> : null}
        </>
      }
    >
      <section className="card mb-10 max-w-3xl">
        <Flow tx={tx} names={names} />
      </section>
      <div className="space-y-12">
      <div>
        <Facts>
          <Fact label={t.tx.status} testId="tx-status">
            {tx.status === "success" ? t.tx.ok : t.tx.failed}
          </Fact>
          <Fact label={t.tx.when}>
            {block.data !== undefined ? `${formatDate(block.data.timestamp, lang)}, ` : ""}
            <Link to={`/block/${tx.blockNumber}`} className="link">
              {t.block.title(formatNumber(tx.blockNumber, lang)).toLowerCase()}
            </Link>
          </Fact>
          <Fact label={t.tx.amount}>{formatEth(tx.valueWei, lang)}</Fact>
          <Fact label={t.tx.fee} testId="tx-fee">
            {formatEth(tx.feeWei, lang)}
          </Fact>
          <Fact label={t.tx.confirmations} testId="tx-confirmations">
            {depth === null ? t.tx.depthUnknown : settled ? t.tx.settled(depth) : t.tx.unsettled(depth)}
          </Fact>
          <Fact label={t.tx.from}>
            <Account address={tx.from} names={names} />
          </Fact>
          {tx.to !== null ? (
            <Fact label={t.tx.to}>
              <Account address={tx.to} names={names} />
            </Fact>
          ) : null}
        </Facts>
      </div>

      <section data-testid="tx-events">
        <h2 className="mb-4">{t.tx.events}</h2>
        {tx.logs.length === 0 ? <p className="text-quiet">{t.tx.noEvents}</p> : <EventRows logs={tx.logs} showTx={false} />}
      </section>

      <details>
        <summary className="mb-4 cursor-pointer py-2 text-xl font-bold">{t.tech.title}</summary>
        <Facts>
          <Fact label={t.tech.hash}>
            <Reference value={tx.hash} testId="tx-hash" />
          </Fact>
          <Fact label={t.tx.from}>
            <Reference value={tx.from} />
          </Fact>
          {tx.to !== null ? (
            <Fact label={t.tx.to}>
              <Reference value={tx.to} />
            </Fact>
          ) : tx.contractAddress !== null ? (
            <Fact label={t.tx.newContract}>
              <Reference value={tx.contractAddress} />
            </Fact>
          ) : null}
          <Fact label={t.tx.position}>{tx.txIndex}</Fact>
          <Fact label={t.tech.gas}>
            {formatNumber(tx.gasUsed, lang)} / {formatNumber(tx.gasLimit, lang)}
          </Fact>
          <Fact label={t.tech.gasPrice}>{formatGwei(tx.effectiveGasPriceWei, lang)}</Fact>
          <Fact label={t.tech.nonce}>{tx.nonce}</Fact>
          {tx.type !== null ? <Fact label={t.tech.type}>{tx.type}</Fact> : null}
          <Fact label={t.tech.input}>
            <div className="mono max-h-40 overflow-auto break-all">{tx.input}</div>
          </Fact>
          {tx.logs.map((log) => (
            <Fact key={log.logIndex} label={`${t.event.title} ${log.logIndex}`}>
              <div className="mono break-all">
                {log.topics.map((topic, i) => (
                  <div key={i}>{topic}</div>
                ))}
                <div>{log.data}</div>
              </div>
            </Fact>
          ))}
        </Facts>
      </details>
      </div>
    </Page>
  );
}
