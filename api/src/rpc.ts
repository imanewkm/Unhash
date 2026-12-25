import { createPublicClient, http, type PublicClient } from "viem";
import { ApiError } from "./errors.js";

/**
 * Read-only access to the chain, for what isn't in the database.
 * Any failure becomes `PROVIDER_UNAVAILABLE` (503); the rest of the API keeps working.
 */
export interface Rpc {
  chainId(): Promise<string>;
  blockNumber(): Promise<number>;
  balanceWei(address: `0x${string}`): Promise<string>;
}

export function createRpc(rpcUrl: string, timeoutMs = 5_000): Rpc {
  const client: PublicClient = createPublicClient({
    transport: http(rpcUrl, { timeout: timeoutMs, retryCount: 0 }),
  });

  async function guard<T>(label: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch {
      throw new ApiError("PROVIDER_UNAVAILABLE", `RPC indisponible (${label})`);
    }
  }

  return {
    chainId: () => guard("chainId", async () => String(await client.getChainId())),
    blockNumber: () => guard("blockNumber", async () => Number(await client.getBlockNumber())),
    balanceWei: (address) =>
      guard("balance", async () => String(await client.getBalance({ address }))),
  };
}
