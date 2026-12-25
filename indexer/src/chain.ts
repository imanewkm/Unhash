import { normalizeHash } from "@unhash/shared";
import type { Hex } from "@unhash/shared";
import { createPublicClient, http } from "viem";
import {
  getBlock,
  getBlockNumber,
  getBlockReceipts,
  getChainId,
  watchBlocks,
} from "viem/actions";
import { isRetryableRpcError, withRetry } from "./retry.js";
import type { RetryOptions } from "./retry.js";
import type {
  ChainBlockHeader,
  ChainReader,
  FetchedBlock,
} from "./types.js";

export interface ViemChainSourceOptions {
  rpcUrl: string;
  rpcTimeoutMs: number;
  rpcMaxRetries: number;
  pollIntervalMs: number;
  retry?: Pick<RetryOptions, "baseDelayMs" | "maxDelayMs" | "sleep" | "onRetry">;
}

function isBlockNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string" &&
    error.name === "BlockNotFoundError"
  );
}

function requiredHash(value: string | null, field: string): Hex {
  const normalized = value === null ? null : normalizeHash(value);
  if (!normalized) throw new Error(`${field} missing or invalid`);
  return normalized;
}

/** Adaptateur viem : seule couche qui connaît le transport JSON-RPC. */
export class ViemChainSource implements ChainReader {
  private readonly client;
  private readonly retryOptions: RetryOptions;
  private readonly pollIntervalMs: number;

  constructor(options: ViemChainSourceOptions) {
    this.pollIntervalMs = options.pollIntervalMs;
    this.client = createPublicClient({
      transport: http(options.rpcUrl, {
        timeout: options.rpcTimeoutMs,
        retryCount: 0,
      }),
      pollingInterval: options.pollIntervalMs,
    });
    this.retryOptions = {
      maxRetries: options.rpcMaxRetries,
      isRetryable: isRetryableRpcError,
      ...options.retry,
    };
  }

  private call<T>(operation: () => Promise<T>): Promise<T> {
    return withRetry(operation, this.retryOptions);
  }

  getChainId(): Promise<bigint> {
    return this.call(async () => BigInt(await getChainId(this.client)));
  }

  getBlockNumber(): Promise<bigint> {
    return this.call(() => getBlockNumber(this.client, { cacheTime: 0 }));
  }

  async getBlockHeader(blockNumber: bigint): Promise<ChainBlockHeader | null> {
    const block = await this.call(async () => {
      try {
        return await getBlock(this.client, { blockNumber, includeTransactions: false });
      } catch (error) {
        if (isBlockNotFound(error)) return null;
        throw error;
      }
    });
    if (!block) return null;
    if (block.number === null) throw new Error("Block without a number");
    return {
      number: block.number,
      hash: requiredHash(block.hash, "block.hash"),
      parentHash: requiredHash(block.parentHash, "block.parentHash"),
    };
  }

  async getBlockWithReceipts(blockNumber: bigint): Promise<FetchedBlock | null> {
    const block = await this.call(async () => {
      try {
        return await getBlock(this.client, {
          blockNumber,
          includeTransactions: true,
        });
      } catch (error) {
        if (isBlockNotFound(error)) return null;
        throw error;
      }
    });
    if (!block) return null;

    const receipts = await this.call(async () => {
      try {
        return await getBlockReceipts(this.client, { blockNumber });
      } catch (error) {
        if (isBlockNotFound(error)) return null;
        throw error;
      }
    });
    if (!receipts) return null;

    return { block, receipts };
  }

  watchBlocks(
    onBlockNumber: (blockNumber: bigint) => void,
    onError?: (error: Error) => void,
  ): () => void {
    return watchBlocks(this.client, {
      poll: true,
      emitMissed: true,
      includeTransactions: false,
      pollingInterval: this.pollIntervalMs,
      onBlock: (block) => {
        if (block.number !== null) onBlockNumber(block.number);
      },
      onError,
    });
  }
}

export function createViemChainSource(options: ViemChainSourceOptions): ViemChainSource {
  return new ViemChainSource(options);
}
