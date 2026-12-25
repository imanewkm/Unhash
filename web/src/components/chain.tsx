import { useRef } from "react";
import { Link } from "react-router-dom";
import type { BlockSummary, TxSummary } from "@unhash/shared";
import { formatAgo, formatDate, formatEth, gasPercent, roundEth, shortHex } from "../lib/format";
import { fill, useI18n } from "../lib/i18n";
import { kindOf, sentenceFor, type ContractNames, type Kind } from "../lib/story";
import { Empty, Who } from "./ui";

export function Brick({ kind, wide = false }: { kind: Kind | "unknown"; wide?: boolean }): JSX.Element {
  const { t } = useI18n();
  return <span role="img" aria-label={t.kinds[kind]} className={`brick brick-${kind} ${wide ? "h-6 w-full" : "h-4 w-8"}`} />;
}

export function Legend(): JSX.Element {
  const { t } = useI18n();
  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {(["move", "use", "create", "fail"] as const).map((kind) => (
        <li key={kind} className="flex items-center gap-2">
          <span className={`brick brick-${kind} h-4 w-8`} aria-hidden="true" />
          {t.kinds[kind]}
        </li>
      ))}
    </ul>
  );
}

const MAX_BRICKS = 6;

/** The end of the chain, oldest to newest: one stack per block, one brick per transaction. */
export function Chain({ blocks, transactions, names }: { blocks: BlockSummary[]; transactions: TxSummary[]; names: ContractNames }): JSX.Element {
  const { t, lang } = useI18n();
  const firstSeen = useRef<number | null>(null);
  if (firstSeen.current === null && blocks[0] !== undefined) firstSeen.current = blocks[0].number;
  const stacks = [...blocks].reverse();
  return (
    <ol className="flex items-end" data-testid="chain">
      {stacks.map((block, i) => {
        const known = transactions.filter((tx) => tx.blockHash === block.hash).sort((a, b) => a.txIndex - b.txIndex);
        const shown = Math.min(block.transactionCount, MAX_BRICKS);
        const hidden = block.transactionCount - shown;
        const phoneHidden = i < stacks.length - 6 ? "max-sm:hidden" : "";
        return (
          <li key={block.hash} className={`min-w-0 flex-1 ${phoneHidden}`}>
            <Link
              to={`/block/${block.number}`}
              title={formatDate(block.timestamp, lang)}
              aria-label={`${t.block.title(String(block.number))}, ${t.tx.count(block.transactionCount)}`}
              className="group block"
            >
              <span className={`flex min-h-24 flex-col-reverse items-center px-1.5 ${block.number > (firstSeen.current ?? 0) ? "stack-new" : ""}`}>
                {Array.from({ length: shown }, (_, k) => {
                  const tx = known[k];
                  return (
                    <span key={k} className="-mt-[1.5px] flex w-full transition-transform group-hover:-translate-y-1">
                      <Brick wide kind={tx === undefined ? "unknown" : kindOf(tx, names)} />
                    </span>
                  );
                })}
                {hidden > 0 ? <span className="text-sm">+{hidden}</span> : null}
              </span>
              <span className="block border-t-3 border-ink pt-1.5 text-center text-sm font-semibold tabular-nums group-hover:underline">{block.number}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** A transaction as a sentence. */
export function Sentence({ tx, names }: { tx: TxSummary; names: ContractNames }): JSX.Element {
  const { t, lang } = useI18n();
  return (
    <>
      {fill(t.tell[sentenceFor(tx, names)], {
        from: <Who address={tx.from} names={names} />,
        value: (
          <strong className="whitespace-nowrap font-bold" title={formatEth(tx.valueWei, lang)}>
            {roundEth(tx.valueWei, lang)}
          </strong>
        ),
        to:
          tx.to !== null ? (
            <Who address={tx.to} names={names} />
          ) : tx.contractAddress !== null ? (
            <Who address={tx.contractAddress} names={names} />
          ) : (
            t.tell.aContract
          ),
      })}
    </>
  );
}

export function TxList({ transactions, names, showBlock = true }: { transactions: TxSummary[]; names: ContractNames; showBlock?: boolean }): JSX.Element {
  const { t } = useI18n();
  if (transactions.length === 0) return <Empty label={t.tx.none} />;
  return (
    <ol className="divide-y divide-line border-y border-line" data-testid="tx-list">
      {transactions.map((tx) => (
        <li key={tx.hash} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
          <span className="self-center">
            <Brick kind={kindOf(tx, names)} />
          </span>
          <span className="min-w-0 flex-1 basis-56">
            <Sentence tx={tx} names={names} />
          </span>
          <span className="flex gap-4 text-sm max-sm:pl-12">
            {showBlock ? (
              <Link to={`/block/${tx.blockNumber}`} className="link tabular-nums">
                {t.block.title(String(tx.blockNumber))}
              </Link>
            ) : null}
            <Link to={`/tx/${tx.hash}`} className="link" aria-label={`${t.tx.details} ${shortHex(tx.hash)}`}>
              {t.tx.details}
            </Link>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function BlockList({ blocks }: { blocks: BlockSummary[] }): JSX.Element {
  const { t, lang } = useI18n();
  if (blocks.length === 0) return <Empty label={t.block.none} />;
  return (
    <table className="w-full max-w-4xl text-left" data-testid="block-table">
      <thead className="border-b-3 border-ink">
        <tr>
          <th className="py-2 pr-4">{t.block.of}</th>
          <th className="py-2 pr-4">{t.block.when}</th>
          <th className="py-2 pr-4">{t.block.holds}</th>
          <th className="py-2 text-right max-sm:hidden">{t.block.full}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {blocks.map((block) => (
          <tr key={block.hash}>
            <td className="py-3 pr-4">
              <Link to={`/block/${block.number}`} className="link font-bold tabular-nums">
                {block.number}
              </Link>
            </td>
            <td className="py-3 pr-4" title={formatDate(block.timestamp, lang)}>
              {formatAgo(block.timestamp, lang)}
            </td>
            <td className="py-3 pr-4">{t.tx.count(block.transactionCount)}</td>
            <td className="py-3 text-right tabular-nums max-sm:hidden">{gasPercent(block.gasUsed, block.gasLimit, lang)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
