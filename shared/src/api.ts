/**
 * What the API and the website agree on.
 *
 * Every chain quantity (wei, gas, nonce) travels as decimal text, never as a
 * JS number, which would lose digits.
 */

export type Hex = `0x${string}`;
export type Address = Hex;

/** Any uint256, nonce or gas amount, as decimal text. */
export type Decimal = string;

export interface ChainInfo {
  chainId: Decimal;
  networkName: string;
}

export interface Coverage {
  from: number;
  /** `null` until a block is indexed. */
  to: number | null;
}

export interface StatusResponse {
  chain: ChainInfo;
  coverage: Coverage;
  indexedHead: number | null;
  observedHead: number | null;
  /** `observedHead - indexedHead`, `null` if either is unknown. */
  lag: number | null;
  lastSyncAt: string | null;
  lastFinalizedNumber: number | null;
}

export type TxStatus = "success" | "reverted";

export interface BlockSummary {
  number: number;
  hash: Hex;
  parentHash: Hex;
  timestamp: string;
  miner: Address | null;
  gasLimit: Decimal;
  gasUsed: Decimal;
  baseFeePerGas: Decimal | null;
  transactionCount: number;
}

export interface BlockDetail extends BlockSummary {}

export interface TxSummary {
  hash: Hex;
  blockNumber: number;
  blockHash: Hex;
  txIndex: number;
  from: Address;
  to: Address | null;
  valueWei: Decimal;
  status: TxStatus;
  contractAddress: Address | null;
}

export interface RawLog {
  blockNumber: number;
  blockHash: Hex;
  logIndex: number;
  txHash: Hex;
  txIndex: number;
  address: Address;
  topics: Hex[];
  data: Hex;
}

export interface TxDetail extends TxSummary {
  nonce: Decimal;
  type: number | null;
  gasLimit: Decimal;
  gasUsed: Decimal;
  effectiveGasPriceWei: Decimal;
  /** `gasUsed × effectiveGasPriceWei`, computed by the API. */
  feeWei: Decimal;
  blobGasUsed: Decimal | null;
  blobGasPriceWei: Decimal | null;
  blobFeeWei: Decimal | null;
  input: Hex;
  /** `observedHead - blockNumber + 1`, `null` if the latest block is unknown. */
  confirmations: number | null;
  logs: RawLog[];
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  /** Hash of the latest indexed block when this was answered. */
  chainAnchor: Hex | null;
}

export interface LogPage extends Page<RawLog> {}

export interface ContractInfo {
  address: Address;
  name: string | null;
  abi: unknown[];
  fromBlock: number | null;
  toBlock: number | null;
  updatedAt: string;
}

export type SearchKind = "block" | "transaction" | "address";

export interface SearchResponse {
  kind: SearchKind;
  target: string;
}

/** Error: the website relies on `code`, never on `message`. */
export interface ErrorBody {
  code: ErrorCode;
  message: string;
  /** Helps to find the cause; never a secret. */
  detail?: Record<string, unknown>;
}

export type ErrorCode =
  | "INVALID_INPUT"
  | "INVALID_NUMBER"
  | "INVALID_HASH"
  | "INVALID_ADDRESS"
  | "INVALID_CURSOR"
  | "INVALID_RANGE"
  | "NOT_FOUND"
  | "OUTSIDE_COVERAGE"
  | "REFRESH_REQUIRED"
  | "RATE_LIMITED"
  | "PROVIDER_UNAVAILABLE"
  | "INTERNAL";

export const HTTP_STATUS_BY_ERROR: Record<ErrorCode, number> = {
  INVALID_INPUT: 400,
  INVALID_NUMBER: 400,
  INVALID_HASH: 400,
  INVALID_ADDRESS: 400,
  INVALID_CURSOR: 400,
  INVALID_RANGE: 400,
  NOT_FOUND: 404,
  OUTSIDE_COVERAGE: 416,
  REFRESH_REQUIRED: 409,
  RATE_LIMITED: 429,
  PROVIDER_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export interface Routes {
  status: "/api/status";
  search: "/api/search";
  blocks: "/api/blocks";
  block: (n: number | string) => `/api/blocks/${string}`;
  blockTransactions: (n: number | string) => `/api/blocks/${string}/transactions`;
  transactions: "/api/transactions";
  transaction: (hash: string) => `/api/transactions/${string}`;
  addressTransactions: (a: string) => `/api/addresses/${string}/transactions`;
  events: "/api/events";
  contracts: "/api/contracts";
}

/** Messages the API sends on its `/ws` WebSocket. */
export type WsMessage =
  | { type: "hello"; chainAnchor: Hex | null; indexedHead: number | null }
  | { type: "newBlock"; block: BlockSummary }
  | { type: "newTx"; transaction: TxSummary }
  | { type: "newEvent"; log: RawLog }
  | { type: "reorg"; chainAnchor: Hex | null; indexedHead: number | null };

export const API_PREFIX = "/api";
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
