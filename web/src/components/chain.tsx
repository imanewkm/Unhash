import { useRef } from "react";
import { Link } from "react-router-dom";
import type { BlockSummary, TxSummary } from "@unhash/shared";
import { formatAgo, formatDate, formatEth, gasPercent, roundEth, shortHex } from "../lib/format";
import { fill, useI18n } from "../lib/i18n";
import { nickname } from "../lib/nickname";
import { kindOf, sentenceFor, type ContractNames, type Kind } from "../lib/story";
import { Avatar, Empty, nameOf, Who } from "./ui";

const ICONS: Record<Kind, { look: string; path: string }> = {
  move: { look: "bg-[#dfe9ff] text-move", path: "M5 12h14M13 6l6 6-6 6" },
  use: { look: "bg-[#fff0cc] text-[#7a4f00]", path: "M8 7l-5 5 5 5M16 7l5 5-5 5" },
  create: { look: "bg-[#ffe1ee] text-[#a3245f]", path: "M12 5v14M5 12h14" },
  fail: { look: "bg-[#ffe0dc] text-fail", path: "M6 6l12 12M18 6L6 18" },
};

export function KindIcon({ kind }: { kind: Kind }): JSX.Element {
  const { t } = useI18n();
  const { look, path } = ICONS[kind];
  return (
    <span role="img" aria-label={t.kinds[kind]} title={t.kinds[kind]} className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ${look}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

const MAX_MARKS = 6;

/** The latest blocks, oldest first, with one mark per transaction. */
export function Chain({ blocks, transactions, names }: { blocks: BlockSummary[]; transactions: TxSummary[]; names: ContractNames }): JSX.Element {
  const { t, lang } = useI18n();
  const firstSeen = useRef<number | null>(null);
  if (firstSeen.current === null && blocks[0] !== undefined) firstSeen.current = blocks[0].number;
  return (
    <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="chain">
      {[...blocks].reverse().map((block, i) => {
        const known = transactions.filter((tx) => tx.blockHash === block.hash).sort((a, b) => a.txIndex - b.txIndex);
        const shown = Math.min(block.transactionCount, MAX_MARKS);
        const hidden = block.transactionCount - shown;
        return (
          <li key={block.hash} className={block.number > (firstSeen.current ?? 0) ? "tile-new" : ""}>
            <Link
              to={`/block/${block.number}`}
              title={formatDate(block.timestamp, lang)}
              className={`block h-full rounded-xl border px-4 py-3.5 hover:border-link ${i === blocks.length - 1 ? "border-link" : "border-line"}`}
            >
              <span className="block text-lg font-bold tabular-nums">{t.block.title(String(block.number))}</span>
              <span className="block text-sm text-quiet">{t.tx.count(block.transactionCount)}</span>
              <span className="mt-2.5 flex h-2 items-center gap-1" aria-hidden="true">
                {Array.from({ length: shown }, (_, k) => {
                  const tx = known[k];
                  return <span key={k} className={`h-2 max-w-6 flex-1 rounded-full kind-${tx === undefined ? "unknown" : kindOf(tx, names)}`} />;
                })}
                {hidden > 0 ? <span className="text-sm leading-none text-quiet">+{hidden}</span> : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** How many transactions of each kind. Its labels also explain the colours used in the blocks. */
export function Counts({ transactions, names }: { transactions: TxSummary[]; names: ContractNames }): JSX.Element {
  const { t } = useI18n();
  const rows = (["move", "use", "create", "fail"] as const).map((kind) => ({
    kind,
    count: transactions.filter((tx) => kindOf(tx, names) === kind).length,
  }));
  const most = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul data-testid="counts">
      {rows.map(({ kind, count }) => (
        <li key={kind} className="py-2">
          <span className="flex justify-between gap-3">
            {t.counts[kind]} <strong className="tabular-nums">{count}</strong>
          </span>
          <span aria-hidden="true" className="mt-1 block h-2 rounded-full bg-wash">
            <span className={`block h-2 rounded-full kind-${kind}`} style={{ width: `${(100 * count) / most}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The other side of a transaction: who received it, or the contract used or created. */
const target = (tx: TxSummary) => tx.to ?? tx.contractAddress;

/** Two accounts of one transaction can share a nickname: the end of the address then tells them apart. */
function sameNickname(tx: TxSummary, names: ContractNames): boolean {
  const to = tx.to;
  return to !== null && to.toLowerCase() !== tx.from.toLowerCase() && !names.has(to.toLowerCase()) && nickname(to) === nickname(tx.from);
}

/** A transaction as a picture: who, what, and to whom. */
export function Flow({ tx, names }: { tx: TxSummary; names: ContractNames }): JSX.Element {
  const { t, lang } = useI18n();
  const failed = tx.status === "reverted";
  const to = target(tx);
  const sentence = sentenceFor({ ...tx, status: "success" }, names);
  const paid = BigInt(tx.valueWei) > 0n;
  const middle = paid ? roundEth(tx.valueWei, lang) : sentence === "create" ? t.flow.created : sentence === "use" ? t.flow.used : t.flow.called;
  const isContract = to !== null && (tx.to === null || names.has(to.toLowerCase()));
  const exact = sameNickname(tx, names);
  const side = (address: string, contract: boolean, name: string, role: string) => (
    <div className="flex w-25 shrink-0 flex-col items-center gap-2 text-center sm:w-32">
      {contract ? (
        <span aria-hidden="true" className="grid h-18 w-18 place-items-center rounded-2xl bg-[#fff0cc] text-[#7a4f00]">
          <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICONS.use.path} />
          </svg>
        </span>
      ) : (
        <Avatar address={address} large />
      )}
      <span className="w-full">
        <span className="block break-words font-bold leading-tight">
          {name}
          {exact ? ` (…${address.slice(-4)})` : ""}
        </span>
        <span className="text-sm text-quiet">{role}</span>
      </span>
    </div>
  );
  return (
    <div className="flex items-start justify-between gap-2" data-testid="flow">
      {side(tx.from, false, nickname(tx.from), t.flow.sender)}
      <div className={`min-w-0 flex-1 pt-2 text-center ${failed ? "text-fail" : "text-link"} ${failed && !paid ? "sm:pt-6" : ""}`}>
        {failed && !paid ? null : <strong className="block text-lg leading-tight text-ink sm:text-2xl">{middle}</strong>}
        <span aria-hidden="true" className="mt-1.5 flex items-center">
          <span className={`flex-1 border-t-3 ${failed ? "border-dashed" : ""}`} />
          <svg viewBox="0 0 12 16" className="-ml-2.5 h-4 w-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d={failed ? "M3 4l7 8M10 4l-7 8" : "M3 2l7 6-7 6"} />
          </svg>
        </span>
        {failed ? <strong className="mt-1 block">{t.flow.failed}</strong> : null}
      </div>
      {to === null ? (
        <span className="w-25 pt-6 text-center text-quiet sm:w-32">{t.flow.newContract}</span>
      ) : (
        side(
          to,
          isContract,
          tx.to === null && !names.has(to.toLowerCase()) ? t.contract.unnamed : nameOf(to, names, t.contract.unnamed),
          tx.to === null ? t.flow.newContract : isContract ? t.flow.contract : paid ? t.flow.receiver : t.flow.account,
        )
      )}
    </div>
  );
}

/** A transaction as a sentence. */
export function Sentence({ tx, names }: { tx: TxSummary; names: ContractNames }): JSX.Element {
  const { t, lang } = useI18n();
  const exact = sameNickname(tx, names);
  const created = tx.contractAddress;
  return (
    <>
      {fill(t.tell[sentenceFor(tx, names)], {
        from: <Who address={tx.from} names={names} exact={exact} />,
        value: (
          <strong className="whitespace-nowrap font-bold" title={formatEth(tx.valueWei, lang)}>
            {roundEth(tx.valueWei, lang)}
          </strong>
        ),
        to:
          tx.to !== null ? (
            <Who address={tx.to} names={names} exact={exact} />
          ) : created !== null && names.has(created.toLowerCase()) ? (
            <Who address={created} names={names} />
          ) : created !== null ? (
            <Link to={`/address/${created}`} className="font-semibold hover:underline">
              {t.tell.aContract}
            </Link>
          ) : (
            t.tell.aContract
          ),
      })}
    </>
  );
}

/** `times`: when each block was written, by hash, where the page knows it. */
export function TxList({
  transactions,
  names,
  showBlock = true,
  times,
}: {
  transactions: TxSummary[];
  names: ContractNames;
  showBlock?: boolean;
  times?: ReadonlyMap<string, string>;
}): JSX.Element {
  const { t, lang } = useI18n();
  if (transactions.length === 0) return <Empty label={t.tx.none} />;
  return (
    <ol className="divide-y divide-line border-y border-line" data-testid="tx-list">
      {transactions.map((tx) => {
        const time = times?.get(tx.blockHash);
        return (
          <li key={tx.hash} className="flex items-center gap-4 py-3">
            <KindIcon kind={kindOf(tx, names)} />
            <div className="min-w-0 flex-1">
              <p>
                <Sentence tx={tx} names={names} />
              </p>
              <p className="flex flex-wrap gap-x-4 text-sm text-quiet">
                {time !== undefined ? <span title={formatDate(time, lang)}>{formatAgo(time, lang)}</span> : null}
                {showBlock ? (
                  <Link to={`/block/${tx.blockNumber}`} className="underline underline-offset-3 hover:text-link">
                    {t.block.title(String(tx.blockNumber))}
                  </Link>
                ) : null}
                <Link to={`/tx/${tx.hash}`} className="underline underline-offset-3 hover:text-link" aria-label={`${t.tx.details} ${shortHex(tx.hash)}`}>
                  {t.tx.details}
                </Link>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function BlockList({ blocks }: { blocks: BlockSummary[] }): JSX.Element {
  const { t, lang } = useI18n();
  if (blocks.length === 0) return <Empty label={t.block.none} />;
  return (
    <table className="w-full max-w-4xl text-left" data-testid="block-table">
      <thead className="border-b-2 border-ink">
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
