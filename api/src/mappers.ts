import {
  DEFAULT_PAGE_SIZE,
  type BlockSummary,
  type ChainInfo,
  type ContractInfo,
  type Coverage,
  type Hex,
  type LogPage,
  type Page,
  type RawLog,
  type StatusResponse,
  type TxDetail,
  type TxStatus,
  type TxSummary,
} from "@unhash/shared";
import { ApiError } from "./errors.js";
import type { Config } from "./config.js";

export interface ChainState {
  chain: ChainInfo;
  coverage: Coverage;
  indexedHead: number | null;
  observedHead: number | null;
  tipHash: Hex | null;
  finalizedNumber: number | null;
  lastSyncAt: string | null;
  genesisHash: Hex;
  anchorHash: Hex | null;
}

export function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function blockSummary(row: Record<string, unknown>): BlockSummary {
  return {
    number: Number(row.number),
    hash: row.hash as Hex,
    parentHash: row.parent_hash as Hex,
    timestamp: toIso(row.timestamp as Date | string),
    miner: (row.miner as string | null) as BlockSummary["miner"],
    gasLimit: String(row.gas_limit),
    gasUsed: String(row.gas_used),
    baseFeePerGas: row.base_fee_per_gas === null ? null : String(row.base_fee_per_gas),
    transactionCount: Number(row.transaction_count),
  };
}

export function txSummary(row: Record<string, unknown>): TxSummary {
  return {
    hash: row.hash as Hex,
    blockNumber: Number(row.block_number),
    blockHash: row.block_hash as Hex,
    txIndex: Number(row.tx_index),
    from: row.from_address as Hex,
    to: (row.to_address as string | null) as TxSummary["to"],
    valueWei: String(row.value_wei),
    status: row.status as TxStatus,
    contractAddress: (row.contract_address as string | null) as TxSummary["contractAddress"],
  };
}

export function rawLog(row: Record<string, unknown>): RawLog {
  return {
    blockNumber: Number(row.block_number),
    blockHash: row.block_hash as Hex,
    logIndex: Number(row.log_index),
    txHash: row.tx_hash as Hex,
    txIndex: Number(row.tx_index),
    address: row.address as Hex,
    topics: row.topics as Hex[],
    data: row.data as Hex,
  };
}

export function txDetail(row: Record<string, unknown>, logs: RawLog[], observedHead: number | null): TxDetail {
  const blockNumber = Number(row.block_number);
  const blobGasUsed = row.blob_gas_used === null ? null : String(row.blob_gas_used);
  const blobGasPrice = row.blob_gas_price === null ? null : String(row.blob_gas_price);
  const blobFee =
    row.blob_fee_wei !== null && row.blob_fee_wei !== undefined ? String(row.blob_fee_wei) : null;
  return {
    ...txSummary(row),
    nonce: String(row.nonce),
    type: row.type === null ? null : Number(row.type),
    gasLimit: String(row.gas_limit),
    gasUsed: String(row.gas_used),
    effectiveGasPriceWei: String(row.effective_gas_price),
    feeWei: String(row.fee_wei),
    blobGasUsed,
    blobGasPriceWei: blobGasPrice,
    blobFeeWei: blobFee,
    input: row.input as Hex,
    confirmations: observedHead === null ? null : observedHead - blockNumber + 1,
    logs,
  };
}

export function contractInfo(row: Record<string, unknown>): ContractInfo {
  const abi = row.abi;
  return {
    address: row.address as Hex,
    name: (row.name as string | null) ?? null,
    abi: Array.isArray(abi) ? abi : [],
    fromBlock: row.from_block === null ? null : Number(row.from_block),
    toBlock: row.to_block === null ? null : Number(row.to_block),
    updatedAt: toIso(row.updated_at as Date | string),
  };
}

export function statusResponse(state: ChainState): StatusResponse {
  const lag =
    state.observedHead !== null && state.indexedHead !== null
      ? state.observedHead - state.indexedHead
      : null;
  return {
    chain: state.chain,
    coverage: state.coverage,
    indexedHead: state.indexedHead,
    observedHead: state.observedHead,
    lag,
    lastSyncAt: state.lastSyncAt,
    lastFinalizedNumber: state.finalizedNumber,
  };
}

export function pageOf<T>(
  items: T[],
  limit: number,
  anchor: Hex | null,
  cursorFor: (last: T) => Record<string, unknown>,
): Page<T> {
  const hasMore = items.length > limit;
  const visible = hasMore ? items.slice(0, limit) : items;
  const last = visible[visible.length - 1];
  return {
    items: visible,
    nextCursor: hasMore && last !== undefined ? encodeCursorSafe(anchor, cursorFor(last)) : null,
    chainAnchor: anchor,
  };
}

function encodeCursorSafe(anchor: Hex | null, keys: Record<string, unknown>): string {
  const envelope = { v: 1 as const, a: anchor, ...keys };
  return Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
}

export function logPage(
  items: RawLog[],
  limit: number,
  anchor: Hex | null,
): LogPage {
  return pageOf(items, limit, anchor, (last) => ({ b: last.blockNumber, l: last.logIndex }));
}

export function parseLimit(raw: unknown, cfg: Config): number {
  if (raw === undefined || raw === "") return Math.min(DEFAULT_PAGE_SIZE, cfg.pageSizeMax);
  if (typeof raw !== "string" || !/^[1-9][0-9]*$/.test(raw)) {
    throw new ApiError("INVALID_INPUT", "limit must be a positive whole number");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > cfg.pageSizeMax) {
    throw new ApiError("INVALID_INPUT", `limit must be between 1 and ${cfg.pageSizeMax}`);
  }
  return value;
}
