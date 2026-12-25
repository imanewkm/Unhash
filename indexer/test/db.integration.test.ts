import type { Hex } from "@unhash/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostgresPool, PostgresStore } from "../src/db.js";
import { BlockConflictError, StoreStateError } from "../src/errors.js";
import { normalizeBlock } from "../src/rows.js";
import type { NormalizedBlock } from "../src/types.js";

const RUN = process.env.INDEXER_INTEGRATION_TEST === "1" && Boolean(process.env.DATABASE_URL);

const hashOf = (char: string): Hex => `0x${char.repeat(64)}` as Hex;
const addressOf = (char: string): Hex => `0x${char.repeat(40)}` as Hex;

const GENESIS_HASH = hashOf("1");
const BLOCK_HASH = hashOf("2");
const PARENT_HASH = hashOf("3");
const TX_HASH = hashOf("4");
const TOPIC = hashOf("5");
const FROM = addressOf("a");
const TO = addressOf("b");

function sampleBlock(): NormalizedBlock {
  return normalizeBlock(
    {
      number: 5n,
      hash: BLOCK_HASH,
      parentHash: PARENT_HASH,
      timestamp: 1_710_223_360n,
      miner: FROM,
      gasLimit: 30_000_000n,
      gasUsed: 50_000n,
      baseFeePerGas: 1_000_000_000n,
      transactions: [
        {
          hash: TX_HASH,
          from: FROM,
          to: TO,
          value: 123n,
          nonce: 0,
          gas: 50_000n,
          type: "eip1559",
          typeHex: "0x2",
          maxFeePerGas: 2_000_000_000n,
          maxPriorityFeePerGas: 1_000_000_000n,
          input: "0x",
          transactionIndex: 0,
        },
      ],
    },
    [
      {
        transactionHash: TX_HASH,
        transactionIndex: 0,
        status: "success",
        gasUsed: 50_000n,
        effectiveGasPrice: 1_000_000_000n,
        contractAddress: null,
        logs: [
          {
            address: TO,
            blockNumber: 5n,
            blockHash: BLOCK_HASH,
            logIndex: 0,
            transactionHash: TX_HASH,
            transactionIndex: 0,
            topics: [TOPIC],
            data: "0x1234" as Hex,
          },
        ],
      },
    ],
  );
}

describe.runIf(RUN)("PostgresStore (intégration PostgreSQL)", () => {
  let pool: Pool;
  let store: PostgresStore;

  beforeAll(async () => {
    pool = createPostgresPool(process.env.DATABASE_URL ?? "");
    store = new PostgresStore(pool);
    await pool.query("DELETE FROM blocks");
    await pool.query("DELETE FROM chain_state");
    await pool.query("DELETE FROM contract_abis");
  });

  afterAll(async () => {
    await pool.query("DELETE FROM blocks");
    await pool.query("DELETE FROM chain_state");
    await pool.query("DELETE FROM contract_abis");
    await pool.end();
  });

  it("initialise l'état, applique un bloc, reste idempotent et détecte un conflit", async () => {
    const initial = {
      chainId: 31337n,
      networkName: "Anvil 31337",
      genesisHash: GENESIS_HASH,
      coverageFrom: 0n,
      anchorHash: null,
    };
    const first = await store.ensureState(initial);
    expect(first.created).toBe(true);
    expect(first.state).toMatchObject({
      chainId: 31337n,
      networkName: "Anvil 31337",
      genesisHash: GENESIS_HASH,
      coverageFrom: 0n,
      anchorHash: null,
      lastIndexedNumber: null,
      lastIndexedHash: null,
      lastFinalizedNumber: null,
      observedHead: null,
      lastSyncAt: null,
    });

    const second = await store.ensureState({ ...initial, networkName: "ignoré" });
    expect(second.created).toBe(false);
    expect(second.state.networkName).toBe("Anvil 31337");

    const block = sampleBlock();
    await store.applyBlock({ block, observedHead: 20n, finalizedNumber: 5n });

    expect(await store.getBlockHeader(5n)).toEqual({
      number: 5n,
      hash: BLOCK_HASH,
      parentHash: PARENT_HASH,
    });
    expect(await store.getState()).toMatchObject({
      lastIndexedNumber: 5n,
      lastIndexedHash: BLOCK_HASH,
      lastFinalizedNumber: 5n,
      observedHead: 20n,
    });
    const state = await store.getState();
    expect(state?.lastSyncAt).toBeInstanceOf(Date);

    const counts = await pool.query<{ blocks: string; txs: string; logs: string }>(
      `SELECT (SELECT count(*)::text FROM blocks) AS blocks,
              (SELECT count(*)::text FROM transactions) AS txs,
              (SELECT count(*)::text FROM logs) AS logs`,
    );
    expect(counts.rows[0]).toEqual({ blocks: "1", txs: "1", logs: "1" });

    const tx = await pool.query(
      `SELECT hash, block_number::text, block_hash, tx_index, from_address, to_address,
              value_wei::text, nonce::text, type, gas_limit::text, max_fee_per_gas::text,
              max_priority_fee_per_gas::text, gas_used::text, effective_gas_price::text,
              blob_gas_used, blob_gas_price, status, contract_address, input
         FROM transactions WHERE hash = $1`,
      [TX_HASH],
    );
    expect(tx.rows[0]).toEqual({
      hash: TX_HASH,
      block_number: "5",
      block_hash: BLOCK_HASH,
      tx_index: 0,
      from_address: FROM,
      to_address: TO,
      value_wei: "123",
      nonce: "0",
      type: 2,
      gas_limit: "50000",
      max_fee_per_gas: "2000000000",
      max_priority_fee_per_gas: "1000000000",
      gas_used: "50000",
      effective_gas_price: "1000000000",
      blob_gas_used: null,
      blob_gas_price: null,
      status: "success",
      contract_address: null,
      input: "0x",
    });

    const log = await pool.query(
      `SELECT block_number::text, block_hash, log_index, tx_hash, tx_index, address, topics, data
         FROM logs`,
    );
    expect(log.rows[0]).toEqual({
      block_number: "5",
      block_hash: BLOCK_HASH,
      log_index: 0,
      tx_hash: TX_HASH,
      tx_index: 0,
      address: TO,
      topics: [TOPIC],
      data: "0x1234",
    });

    await store.applyBlock({ block, observedHead: 21n, finalizedNumber: 5n });
    const countsAfterRetry = await pool.query<{ blocks: string; txs: string; logs: string }>(
      `SELECT (SELECT count(*)::text FROM blocks) AS blocks,
              (SELECT count(*)::text FROM transactions) AS txs,
              (SELECT count(*)::text FROM logs) AS logs`,
    );
    expect(countsAfterRetry.rows[0]).toEqual({ blocks: "1", txs: "1", logs: "1" });
    expect((await store.getState())?.observedHead).toBe(21n);

    await expect(
      store.applyBlock({
        block: { ...block, hash: hashOf("9"), transactionCount: block.transactionCount },
        observedHead: 21n,
        finalizedNumber: 5n,
      }),
    ).rejects.toBeInstanceOf(BlockConflictError);
    expect((await store.getBlockHeader(5n))?.hash).toBe(BLOCK_HASH);
  });

  it("importe et met à jour une ABI de contrat sans effacer to_block", async () => {
    await store.upsertContractAbi({
      address: TO,
      name: "ExplorerDemo",
      abi: [{ type: "event", name: "NoteAdded" }],
      fromBlock: 4n,
    });
    const selectAbi = () =>
      pool.query(
        `SELECT address, name, abi, from_block::text, to_block::text
           FROM contract_abis WHERE address = $1`,
        [TO],
      );
    expect((await selectAbi()).rows[0]).toEqual({
      address: TO,
      name: "ExplorerDemo",
      abi: [{ type: "event", name: "NoteAdded" }],
      from_block: "4",
      to_block: null,
    });

    await pool.query("UPDATE contract_abis SET to_block = 50 WHERE address = $1", [TO]);
    await store.upsertContractAbi({
      address: TO,
      name: "ExplorerDemo",
      abi: [{ type: "event", name: "ItemCreated" }],
      fromBlock: 7n,
    });
    expect((await selectAbi()).rows[0]).toEqual({
      address: TO,
      name: "ExplorerDemo",
      abi: [{ type: "event", name: "ItemCreated" }],
      from_block: "7",
      to_block: "50",
    });
  });

  it("met à jour la tête et effectue rollback et reset de couverture", async () => {
    await store.updateHead(30n, 5n);
    expect(await store.getState()).toMatchObject({ observedHead: 30n, lastFinalizedNumber: 5n });

    const fork = { number: 5n, hash: BLOCK_HASH, parentHash: PARENT_HASH };
    await store.rollbackAfter(fork);
    expect((await store.getState())?.lastIndexedNumber).toBe(5n);

    await expect(
      store.rollbackAfter({ number: 6n, hash: BLOCK_HASH, parentHash: PARENT_HASH }),
    ).rejects.toBeInstanceOf(StoreStateError);

    await store.resetCoverage(null, 30n);
    expect(await store.getState()).toMatchObject({
      lastIndexedNumber: null,
      lastIndexedHash: null,
      lastFinalizedNumber: null,
      anchorHash: null,
      observedHead: 30n,
    });
    expect((await pool.query("SELECT count(*)::int AS count FROM blocks")).rows[0]).toEqual({
      count: 0,
    });
    expect((await pool.query("SELECT count(*)::int AS count FROM transactions")).rows[0]).toEqual({
      count: 0,
    });
    expect((await pool.query("SELECT count(*)::int AS count FROM logs")).rows[0]).toEqual({
      count: 0,
    });
  });
});
