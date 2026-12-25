import { Pool, type PoolClient, type QueryResultRow } from "pg";
import type { Hex } from "@unhash/shared";
import type { ChainState } from "./mappers.js";
import { toIso } from "./mappers.js";

export type Queryable = Pool | PoolClient;

export function createPool(databaseUrl: string): Pool {
  return new Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 10_000 });
}

export async function loadChainState(db: Queryable): Promise<ChainState | null> {
  const result = await db.query<QueryResultRow>(
    `SELECT chain_id, network_name, genesis_hash, coverage_from, anchor_hash,
            last_indexed_number, last_indexed_hash, last_finalized_number,
            observed_head, last_sync_at
       FROM chain_state
      WHERE id = 1`,
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return {
    chain: { chainId: String(row.chain_id), networkName: String(row.network_name) },
    coverage: {
      from: Number(row.coverage_from),
      to: row.last_indexed_number === null ? null : Number(row.last_indexed_number),
    },
    indexedHead: row.last_indexed_number === null ? null : Number(row.last_indexed_number),
    observedHead: row.observed_head === null ? null : Number(row.observed_head),
    tipHash: (row.last_indexed_hash as string | null) as Hex | null,
    finalizedNumber: row.last_finalized_number === null ? null : Number(row.last_finalized_number),
    lastSyncAt: row.last_sync_at === null ? null : toIso(row.last_sync_at as Date | string),
    genesisHash: row.genesis_hash as Hex,
    anchorHash: (row.anchor_hash as string | null) as Hex | null,
  };
}

export async function requireChainState(db: Queryable): Promise<ChainState> {
  const state = await loadChainState(db);
  if (state === null) {
    throw new Error("chain_state is missing: run the migrations and load some data");
  }
  return state;
}
