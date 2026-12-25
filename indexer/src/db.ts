import { normalizeHash } from "@unhash/shared";
import type { Hex } from "@unhash/shared";
import { Pool } from "pg";
import type { PoolClient } from "pg";
import { BlockConflictError, StoreStateError } from "./errors.js";
import type {
  ApplyBlockInput,
  ChainState,
  ContractAbiRecord,
  IndexerStore,
  InitialState,
  StoredBlock,
} from "./types.js";

interface StateRow {
  chain_id: string;
  network_name: string;
  genesis_hash: string;
  coverage_from: string;
  anchor_hash: string | null;
  last_indexed_number: string | null;
  last_indexed_hash: string | null;
  last_finalized_number: string | null;
  observed_head: string | null;
  last_sync_at: Date | null;
}

interface BlockHeaderRow {
  number: string;
  hash: string;
  parent_hash: string;
}

const STATE_COLUMNS = `
  chain_id::text,
  network_name,
  genesis_hash,
  coverage_from::text,
  anchor_hash,
  last_indexed_number::text,
  last_indexed_hash,
  last_finalized_number::text,
  observed_head::text,
  last_sync_at
`;

function nullableBigInt(value: string | null): bigint | null {
  return value === null ? null : BigInt(value);
}

function hash(value: string, field: string): Hex {
  const normalized = normalizeHash(value);
  if (!normalized) throw new StoreStateError(`${field} is invalid in the database`);
  return normalized;
}

function parseState(row: StateRow): ChainState {
  return {
    chainId: BigInt(row.chain_id),
    networkName: row.network_name,
    genesisHash: hash(row.genesis_hash, "genesis_hash"),
    coverageFrom: BigInt(row.coverage_from),
    anchorHash: row.anchor_hash === null ? null : hash(row.anchor_hash, "anchor_hash"),
    lastIndexedNumber: nullableBigInt(row.last_indexed_number),
    lastIndexedHash:
      row.last_indexed_hash === null ? null : hash(row.last_indexed_hash, "last_indexed_hash"),
    lastFinalizedNumber: nullableBigInt(row.last_finalized_number),
    observedHead: nullableBigInt(row.observed_head),
    lastSyncAt: row.last_sync_at,
  };
}

function parseStoredBlock(row: BlockHeaderRow): StoredBlock {
  return {
    number: BigInt(row.number),
    hash: hash(row.hash, "blocks.hash"),
    parentHash: hash(row.parent_hash, "blocks.parent_hash"),
  };
}

/** Implémentation PostgreSQL : une transaction par bloc pour rester atomique. */
export class PostgresStore implements IndexerStore {
  constructor(private readonly pool: Pool) {}

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // La connexion sera libérée avec l'erreur d'origine.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async ensureState(initial: InitialState): Promise<{ state: ChainState; created: boolean }> {
    const inserted = await this.pool.query<StateRow>(
      `INSERT INTO chain_state (
         id, chain_id, network_name, genesis_hash, coverage_from, anchor_hash
       )
       VALUES (1, $1::numeric, $2, $3, $4::bigint, $5)
       ON CONFLICT (id) DO NOTHING
       RETURNING ${STATE_COLUMNS}`,
      [
        initial.chainId.toString(),
        initial.networkName,
        initial.genesisHash,
        initial.coverageFrom.toString(),
        initial.anchorHash,
      ],
    );
    const insertedRow = inserted.rows[0];
    if (insertedRow) return { state: parseState(insertedRow), created: true };

    const state = await this.getState();
    if (!state) throw new StoreStateError("chain_state missing after setup");
    return { state, created: false };
  }

  async getState(): Promise<ChainState | null> {
    const result = await this.pool.query<StateRow>(
      `SELECT ${STATE_COLUMNS} FROM chain_state WHERE id = 1`,
    );
    const row = result.rows[0];
    return row ? parseState(row) : null;
  }

  async getBlockHeader(blockNumber: bigint): Promise<StoredBlock | null> {
    const result = await this.pool.query<BlockHeaderRow>(
      `SELECT number::text, hash, parent_hash
         FROM blocks
        WHERE number = $1::bigint`,
      [blockNumber.toString()],
    );
    const row = result.rows[0];
    return row ? parseStoredBlock(row) : null;
  }

  async applyBlock(input: ApplyBlockInput): Promise<void> {
    const { block, observedHead, finalizedNumber } = input;
    await this.transaction(async (client) => {
      const number = block.number.toString();
      const upserted = await client.query<{ number: string }>(
        `INSERT INTO blocks (
           number, hash, parent_hash, timestamp, miner,
           gas_limit, gas_used, base_fee_per_gas, transaction_count
         )
         VALUES ($1::bigint, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::numeric, $9)
         ON CONFLICT (number) DO UPDATE SET
           hash = EXCLUDED.hash,
           parent_hash = EXCLUDED.parent_hash,
           timestamp = EXCLUDED.timestamp,
           miner = EXCLUDED.miner,
           gas_limit = EXCLUDED.gas_limit,
           gas_used = EXCLUDED.gas_used,
           base_fee_per_gas = EXCLUDED.base_fee_per_gas,
           transaction_count = EXCLUDED.transaction_count,
           indexed_at = now()
         WHERE blocks.hash = EXCLUDED.hash
         RETURNING number::text`,
        [
          number,
          block.hash,
          block.parentHash,
          block.timestamp,
          block.miner,
          block.gasLimit,
          block.gasUsed,
          block.baseFeePerGas,
          block.transactionCount,
        ],
      );
      if (!upserted.rows[0]) throw new BlockConflictError(block.number);

      await client.query("DELETE FROM logs WHERE block_number = $1::bigint", [number]);
      await client.query("DELETE FROM transactions WHERE block_number = $1::bigint", [number]);

      for (const tx of block.transactions) {
        await client.query(
          `INSERT INTO transactions (
             hash, block_number, block_hash, tx_index, from_address, to_address,
             value_wei, nonce, type, gas_limit, max_fee_per_gas,
             max_priority_fee_per_gas, gas_used, effective_gas_price,
             blob_gas_used, blob_gas_price, status, contract_address, input
           )
           VALUES (
             $1, $2::bigint, $3, $4, $5, $6, $7::numeric, $8::numeric, $9::smallint,
             $10::numeric, $11::numeric, $12::numeric, $13::numeric, $14::numeric,
             $15::numeric, $16::numeric, $17, $18, $19
           )`,
          [
            tx.hash,
            number,
            tx.blockHash,
            tx.txIndex,
            tx.from,
            tx.to,
            tx.valueWei,
            tx.nonce,
            tx.type,
            tx.gasLimit,
            tx.maxFeePerGas,
            tx.maxPriorityFeePerGas,
            tx.gasUsed,
            tx.effectiveGasPrice,
            tx.blobGasUsed,
            tx.blobGasPrice,
            tx.status,
            tx.contractAddress,
            tx.input,
          ],
        );
      }

      for (const log of block.logs) {
        await client.query(
          `INSERT INTO logs (
             block_number, block_hash, log_index, tx_hash, tx_index,
             address, topics, data
           )
           VALUES ($1::bigint, $2, $3, $4, $5, $6, $7::text[], $8)`,
          [
            number,
            log.blockHash,
            log.logIndex,
            log.txHash,
            log.txIndex,
            log.address,
            log.topics,
            log.data,
          ],
        );
      }

      const updated = await client.query(
        `UPDATE chain_state
            SET last_indexed_number = $1::bigint,
                last_indexed_hash = $2,
                last_finalized_number = $3::bigint,
                observed_head = $4::bigint,
                last_sync_at = now(),
                updated_at = now()
          WHERE id = 1`,
        [number, block.hash, finalizedNumber === null ? null : finalizedNumber.toString(), observedHead.toString()],
      );
      if (updated.rowCount !== 1) throw new StoreStateError("chain_state is missing");
    });
  }

  async updateHead(observedHead: bigint, finalizedNumber: bigint | null): Promise<void> {
    const result = await this.pool.query(
      `UPDATE chain_state
          SET observed_head = $1::bigint,
              last_finalized_number = $2::bigint,
              last_sync_at = now(),
              updated_at = now()
        WHERE id = 1`,
      [observedHead.toString(), finalizedNumber === null ? null : finalizedNumber.toString()],
    );
    if (result.rowCount !== 1) throw new StoreStateError("chain_state is missing");
  }

  async upsertContractAbi(record: ContractAbiRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO contract_abis (address, name, abi, from_block, updated_at)
       VALUES ($1, $2, $3::jsonb, $4::bigint, now())
       ON CONFLICT (address) DO UPDATE SET
         name = EXCLUDED.name,
         abi = EXCLUDED.abi,
         from_block = COALESCE(EXCLUDED.from_block, contract_abis.from_block),
         updated_at = now()`,
      [
        record.address,
        record.name,
        JSON.stringify(record.abi),
        record.fromBlock === null ? null : record.fromBlock.toString(),
      ],
    );
  }

  async rollbackAfter(fork: StoredBlock): Promise<void> {
    await this.transaction(async (client) => {
      const forkNumber = fork.number.toString();
      const exists = await client.query(
        `SELECT 1 FROM blocks WHERE number = $1::bigint AND hash = $2`,
        [forkNumber, fork.hash],
      );
      if (!exists.rows[0]) throw new StoreStateError("fork block missing from the database");

      await client.query("DELETE FROM blocks WHERE number > $1::bigint", [forkNumber]);
      const updated = await client.query(
        `UPDATE chain_state
            SET last_indexed_number = $1::bigint,
                last_indexed_hash = $2,
                last_finalized_number = CASE
                  WHEN last_finalized_number IS NULL THEN NULL
                  WHEN last_finalized_number > $1::bigint THEN $1::bigint
                  ELSE last_finalized_number
                END,
                updated_at = now()
          WHERE id = 1`,
        [forkNumber, fork.hash],
      );
      if (updated.rowCount !== 1) throw new StoreStateError("chain_state is missing");
    });
  }

  async resetCoverage(anchorHash: Hex | null, observedHead: bigint | null): Promise<void> {
    await this.transaction(async (client) => {
      await client.query("DELETE FROM blocks");
      const updated = await client.query(
        `UPDATE chain_state
            SET last_indexed_number = NULL,
                last_indexed_hash = NULL,
                last_finalized_number = NULL,
                anchor_hash = $1,
                observed_head = $2::bigint,
                last_sync_at = now(),
                updated_at = now()
          WHERE id = 1`,
        [anchorHash, observedHead === null ? null : observedHead.toString()],
      );
      if (updated.rowCount !== 1) throw new StoreStateError("chain_state is missing");
    });
  }
}

export function createPostgresPool(databaseUrl: string): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

