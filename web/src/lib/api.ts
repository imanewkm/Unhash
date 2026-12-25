import {
  DEFAULT_PAGE_SIZE,
  HTTP_STATUS_BY_ERROR,
  type BlockDetail,
  type BlockSummary,
  type ContractInfo,
  type ErrorBody,
  type ErrorCode,
  type LogPage,
  type Page,
  type SearchResponse,
  type StatusResponse,
  type TxDetail,
  type TxSummary,
} from "@unhash/shared";

const rawBase = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api";
export const API_BASE = rawBase.replace(/\/+$/, "");

function deriveWsUrl(apiBase: string): string {
  const root = apiBase.endsWith("/api") ? apiBase.slice(0, -4) : apiBase;
  return root.replace(/^http/, "ws") + "/ws";
}

export const WS_URL = import.meta.env.VITE_WS_URL ?? deriveWsUrl(API_BASE);

export class ApiClientError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly detail: Record<string, unknown> | undefined;

  constructor(status: number, body: ErrorBody) {
    super(body.message);
    this.name = "ApiClientError";
    this.code = body.code;
    this.status = status;
    this.detail = body.detail;
  }
}

type Query = Record<string, string | number | null | undefined>;

async function request<T>(path: string, query?: Query): Promise<T> {
  const params = new URLSearchParams();
  if (query !== undefined) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
    }
  }
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  const response = await fetch(`${API_BASE}${path}${suffix}`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    let body: ErrorBody = { code: "INTERNAL", message: `HTTP ${response.status}` };
    try {
      const parsed: unknown = await response.json();
      if (typeof parsed === "object" && parsed !== null && "code" in parsed && "message" in parsed) {
        const rawCode = String(parsed.code);
        const code = rawCode in HTTP_STATUS_BY_ERROR ? (rawCode as ErrorCode) : "INTERNAL";
        const detail =
          "detail" in parsed && typeof parsed.detail === "object" && parsed.detail !== null
            ? Object.fromEntries(Object.entries(parsed.detail))
            : undefined;
        body = detail === undefined
          ? { code, message: String(parsed.message) }
          : { code, message: String(parsed.message), detail };
      }
    } catch {
      // Not JSON: keep the generic message.
    }
    throw new ApiClientError(response.status, body);
  }
  return (await response.json()) as T;
}

export interface PageQuery {
  limit?: number;
  cursor?: string | null;
}

export interface EventFilters {
  address?: string | undefined;
  fromBlock?: string | undefined;
  toBlock?: string | undefined;
}

export const api = {
  status: (): Promise<StatusResponse> => request("/status"),
  blocks: (query: PageQuery = {}): Promise<Page<BlockSummary>> =>
    request("/blocks", { limit: query.limit ?? DEFAULT_PAGE_SIZE, cursor: query.cursor }),
  block: (number: string | number): Promise<BlockDetail> => request(`/blocks/${number}`),
  blockTransactions: (number: string | number, query: PageQuery = {}): Promise<Page<TxSummary>> =>
    request(`/blocks/${number}/transactions`, {
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      cursor: query.cursor,
    }),
  transactions: (query: PageQuery = {}): Promise<Page<TxSummary>> =>
    request("/transactions", { limit: query.limit ?? DEFAULT_PAGE_SIZE, cursor: query.cursor }),
  transaction: (hash: string): Promise<TxDetail> => request(`/transactions/${hash}`),
  addressTransactions: (address: string, query: PageQuery = {}): Promise<Page<TxSummary>> =>
    request(`/addresses/${address}/transactions`, {
      limit: query.limit ?? DEFAULT_PAGE_SIZE,
      cursor: query.cursor,
    }),
  events: (filters: EventFilters & PageQuery = {}): Promise<LogPage> =>
    request("/events", {
      address: filters.address,
      fromBlock: filters.fromBlock,
      toBlock: filters.toBlock,
      limit: filters.limit ?? DEFAULT_PAGE_SIZE,
      cursor: filters.cursor,
    }),
  contracts: (): Promise<ContractInfo[]> => request("/contracts"),
  search: (q: string): Promise<SearchResponse> => request("/search", { q }),
};
