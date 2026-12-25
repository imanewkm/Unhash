import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { ContractInfo, RawLog } from "@unhash/shared";
import { buildAbiIndex, decodeLog, eventValues } from "../lib/abi";
import { api, type EventFilters } from "../lib/api";
import { humanName, shortHex } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { loadMore } from "../lib/pagination";
import { Empty, ErrorState, Loading, MoreButton, useContractNames, Who } from "./ui";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function EventRows({ logs, showTx = true, showContract = true }: { logs: RawLog[]; showTx?: boolean; showContract?: boolean }): JSX.Element {
  const { t } = useI18n();
  const names = useContractNames();
  const contracts = useQuery<ContractInfo[]>({ queryKey: ["contracts"], queryFn: api.contracts });
  const abis = useMemo(() => buildAbiIndex(contracts.data ?? []), [contracts.data]);
  return (
    <ol className="divide-y divide-line border-y border-line" data-testid="event-list">
      {logs.map((log) => {
        const decoded = decodeLog(log, abis);
        return (
          <li
            key={`${log.blockHash}:${log.logIndex}`}
            data-testid="event-row"
            data-block={log.blockNumber}
            className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-3"
          >
            <div className="min-w-0 flex-1 basis-72">
              <p>
                <strong title={decoded?.name ?? t.event.unreadableHelp}>
                  {decoded === null ? t.event.unreadable : humanName(decoded.name)}
                </strong>{" "}
                {showContract ? (
                  <span className="text-quiet">
                    (<Who address={log.address} names={names} />)
                  </span>
                ) : null}
              </p>
              {decoded !== null ? (
                <dl className="flex flex-wrap gap-x-5">
                  {eventValues(decoded).map(({ name, value }) => (
                    <div key={name} className="flex min-w-0 gap-1.5">
                      <dt className="text-quiet">{humanName(name)}:</dt>
                      <dd className="min-w-0 break-words">{ADDRESS.test(value) ? <Who address={value.toLowerCase()} names={names} /> : value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
            {showTx ? (
              <span className="flex gap-4 text-sm">
                <Link to={`/block/${log.blockNumber}`} className="link tabular-nums">
                  {t.block.title(String(log.blockNumber))}
                </Link>
                <Link to={`/tx/${log.txHash}`} className="link" aria-label={`${t.event.see} ${shortHex(log.txHash)}`}>
                  {t.event.see}
                </Link>
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function EventList({ address }: { address?: string }): JSX.Element {
  const { t } = useI18n();
  const [range, setRange] = useState({ from: "", to: "" });
  const [applied, setApplied] = useState(range);
  const filters: EventFilters = {
    address,
    fromBlock: applied.from.trim() || undefined,
    toBlock: applied.to.trim() || undefined,
  };
  const query = useInfiniteQuery({
    queryKey: ["events", filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api.events({ ...filters, cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor,
  });
  const logs = query.data?.pages.flatMap((page) => page.items) ?? [];

  const field = (key: "from" | "to", label: string, placeholder: string) => (
    <label className="text-sm font-semibold">
      {label}
      <input
        name={`${key}Block`}
        value={range[key]}
        onChange={(event) => setRange({ ...range, [key]: event.target.value })}
        inputMode="numeric"
        placeholder={placeholder}
        className="field mt-1 block w-28 text-base font-normal"
      />
    </label>
  );

  return (
    <>
      <form
        className="mb-5 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied(range);
        }}
      >
        {field("from", t.event.from, t.event.first)}
        {field("to", t.event.to, t.event.last)}
        <button type="submit" className="btn">
          {t.event.filter}
        </button>
        {applied.from !== "" || applied.to !== "" ? (
          <button
            type="button"
            className="link cursor-pointer py-2"
            onClick={() => {
              setRange({ from: "", to: "" });
              setApplied({ from: "", to: "" });
            }}
          >
            {t.event.reset}
          </button>
        ) : null}
      </form>
      {query.isLoading ? <Loading /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
      {query.isSuccess && logs.length === 0 ? <Empty label={t.event.none} /> : null}
      {logs.length > 0 ? <EventRows logs={logs} showContract={address === undefined} /> : null}
      {query.hasNextPage ? <MoreButton onClick={() => void loadMore(query)} loading={query.isFetchingNextPage} /> : null}
    </>
  );
}
