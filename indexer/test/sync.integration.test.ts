import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createViemChainSource } from "../src/chain.js";
import { loadConfig, type IndexerConfig } from "../src/config.js";
import { createPostgresPool, PostgresStore } from "../src/db.js";
import { SyncService } from "../src/sync.js";

const RUN =
  process.env.INDEXER_INTEGRATION_TEST === "1" &&
  Boolean(process.env.DATABASE_URL) &&
  Boolean(process.env.RPC_URL);

interface RawBlock {
  number?: string | null;
  hash?: string | null;
  timestamp?: string | null;
  parentHash?: string | null;
}

interface RpcBlock {
  number: bigint;
  hash: string;
  timestamp: bigint;
}

let rpcRequestId = 0;

async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
  const rpcUrl = process.env.RPC_URL ?? "";
  rpcRequestId += 1;
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcRequestId, method, params }),
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  const payload = (await response.json()) as {
    result?: T;
    error?: { code: number; message: string };
  };
  if (payload.error) throw new Error(`${method}: ${payload.error.code} ${payload.error.message}`);
  return payload.result as T;
}

function quantity(value: bigint): string {
  return `0x${value.toString(16)}`;
}

async function getBlock(blockNumber: bigint): Promise<RpcBlock> {
  const raw = await rpc<RawBlock | null>("eth_getBlockByNumber", [quantity(blockNumber), false]);
  if (!raw?.number || !raw.hash || !raw.timestamp) {
    throw new Error(`bloc ${blockNumber} introuvable sur Anvil`);
  }
  return {
    number: BigInt(raw.number),
    hash: raw.hash,
    timestamp: BigInt(raw.timestamp),
  };
}

async function mineAt(timestamp: bigint): Promise<RpcBlock> {
  await rpc<unknown>("evm_setNextBlockTimestamp", [quantity(timestamp)]);
  await rpc<unknown>("evm_mine");
  const head = BigInt(await rpc<string>("eth_blockNumber"));
  return getBlock(head);
}

function buildEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    RPC_URL: process.env.RPC_URL ?? "",
    DATABASE_URL: process.env.DATABASE_URL ?? "",
    CHAIN_ID: "31337",
    NETWORK_NAME: "Anvil intégration",
    START_BLOCK: "0",
    CONFIRMATIONS: "3",
    POLL_INTERVAL_MS: "100",
    RPC_TIMEOUT_MS: "5000",
    RPC_MAX_RETRIES: "2",
    INDEXER_LOCK_ID: "33001",
    ...overrides,
  };
}

function makeService(pool: Pool, config: IndexerConfig): SyncService {
  return new SyncService({
    chain: createViemChainSource(config),
    store: new PostgresStore(pool),
    config,
  });
}

async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query("DELETE FROM blocks");
  await pool.query("DELETE FROM chain_state");
}

async function countBlocks(pool: Pool): Promise<number> {
  const result = await pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM blocks",
  );
  return result.rows[0]?.count ?? -1;
}

async function expectStoredRange(
  pool: Pool,
  hashes: ReadonlyMap<bigint, string>,
  from: bigint,
  to: bigint,
): Promise<void> {
  const rows = await pool.query<{ number: string; hash: string }>(
    `SELECT number::text AS number, hash
       FROM blocks
      WHERE number BETWEEN $1::bigint AND $2::bigint
      ORDER BY number`,
    [from.toString(), to.toString()],
  );
  expect(rows.rows).toHaveLength(Number(to - from + 1n));
  for (const row of rows.rows) {
    const number = BigInt(row.number);
    expect(row.hash).toBe(hashes.get(number));
  }
}

describe.runIf(RUN)("indexeur contre Anvil et PostgreSQL (intégration)", () => {
  let pool: Pool;

  beforeAll(() => {
    pool = createPostgresPool(process.env.DATABASE_URL ?? "");
  });

  afterAll(async () => {
    if (pool) {
      await resetDatabase(pool);
      await pool.end();
    }
  });

  it(
    "indexe, reprend au redémarrage, suit un reorg et reconstruit depuis START_BLOCK",
    async () => {
      await resetDatabase(pool);

      const chainId = BigInt(await rpc<string>("eth_chainId"));
      expect(chainId).toBe(31337n);

      const genesis = await getBlock(0n);
      const hashes = new Map<bigint, string>([[0n, genesis.hash]]);
      const baseTimestamp = genesis.timestamp + 10_000n;

      const block1 = await mineAt(baseTimestamp + 1n);
      hashes.set(1n, block1.hash);
      const snapshotAfterBlock1 = await rpc<string>("evm_snapshot");
      for (let number = 2n; number <= 5n; number += 1n) {
        const block = await mineAt(baseTimestamp + number);
        hashes.set(number, block.hash);
      }

      const config = loadConfig(buildEnv());
      const firstSync = await makeService(pool, config).syncOnce();
      expect(firstSync).toMatchObject({
        status: "synced",
        observedHead: 5n,
        indexedHead: 5n,
        finalizedNumber: 2n,
        appliedBlocks: 6,
        reorg: "none",
      });
      expect(await countBlocks(pool)).toBe(6);
      await expectStoredRange(pool, hashes, 0n, 5n);
      expect(await new PostgresStore(pool).getState()).toMatchObject({
        chainId: 31337n,
        coverageFrom: 0n,
        genesisHash: genesis.hash,
        lastIndexedNumber: 5n,
        lastIndexedHash: hashes.get(5n),
        lastFinalizedNumber: 2n,
        observedHead: 5n,
      });

      await pool.end();
      pool = createPostgresPool(process.env.DATABASE_URL ?? "");
      const replay = await makeService(pool, config).syncOnce();
      expect(replay).toMatchObject({
        status: "synced",
        observedHead: 5n,
        indexedHead: 5n,
        finalizedNumber: 2n,
        appliedBlocks: 0,
        reorg: "none",
      });
      expect(await countBlocks(pool)).toBe(6);

      const reverted = await rpc<boolean>("evm_revert", [snapshotAfterBlock1]);
      expect(reverted).toBe(true);
      expect((await getBlock(1n)).hash).toBe(block1.hash);
      for (let number = 2n; number <= 6n; number += 1n) {
        const block = await mineAt(baseTimestamp + 1000n + number);
        if (number === 2n) expect(block.hash).not.toBe(hashes.get(2n));
        hashes.set(number, block.hash);
      }

      const afterReorg = await makeService(pool, config).syncOnce();
      expect(afterReorg).toMatchObject({
        status: "synced",
        observedHead: 6n,
        indexedHead: 6n,
        finalizedNumber: 3n,
        appliedBlocks: 5,
        reorg: "rollback",
        forkNumber: 1n,
      });
      expect(await countBlocks(pool)).toBe(7);
      await expectStoredRange(pool, hashes, 0n, 6n);

      await resetDatabase(pool);
      const backfillConfig = loadConfig(buildEnv({ START_BLOCK: "3" }));
      const backfill = await makeService(pool, backfillConfig).syncOnce();
      expect(backfill).toMatchObject({
        status: "synced",
        observedHead: 6n,
        indexedHead: 6n,
        finalizedNumber: 3n,
        appliedBlocks: 4,
        reorg: "none",
      });
      expect(await countBlocks(pool)).toBe(4);
      await expectStoredRange(pool, hashes, 3n, 6n);
      expect(await new PostgresStore(pool).getState()).toMatchObject({
        coverageFrom: 3n,
        anchorHash: hashes.get(2n),
        lastIndexedNumber: 6n,
        lastIndexedHash: hashes.get(6n),
        lastFinalizedNumber: 3n,
      });
    },
    60_000,
  );
});
