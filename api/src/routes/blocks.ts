import type { FastifyInstance } from "fastify";
import { isHash, normalizeHash, type BlockSummary, type Hex, type Page, type TxSummary } from "@unhash/shared";
import type { Config } from "../config.js";
import type { Queryable } from "../db.js";
import { requireChainState } from "../db.js";
import { ApiError } from "../errors.js";
import { cursorInt, resolveCursor } from "../cursor.js";
import { blockSummary, parseLimit, txSummary, pageOf } from "../mappers.js";
import { parseBlockNumber, singleQuery } from "../validate.js";

/**
 * `:number` is a block number or a block hash (64 hex characters), which is
 * what `/api/search` returns for a block hash.
 */
async function resolveBlockNumber(db: Queryable, raw: string): Promise<number> {
  if (isHash(raw)) {
    const hash = normalizeHash(raw);
    if (hash !== null) {
      const found = await db.query("SELECT number FROM blocks WHERE hash = $1", [hash]);
      const row = found.rows[0];
      if (row === undefined) throw new ApiError("NOT_FOUND", "block not found");
      return Number(row.number);
    }
  }
  return parseBlockNumber(raw);
}

export function registerBlockRoutes(
  app: FastifyInstance,
  deps: { db: Queryable; config: Config },
): void {
  const { db, config } = deps;

  app.get("/api/blocks", async (req): Promise<Page<BlockSummary>> => {
    const query = req.query as Record<string, unknown>;
    const limit = parseLimit(query.limit, config);
    const state = await requireChainState(db);
    const anchor: Hex | null = state.tipHash;
    const cursorRaw = singleQuery(query.cursor, "cursor");
    let before: number | null = null;
    if (cursorRaw !== undefined && cursorRaw !== "") {
      const cursor = await resolveCursor(db, cursorRaw);
      before = cursorInt(cursor, "n");
    }

    const result =
      before === null
        ? await db.query(
            `SELECT number, hash, parent_hash, timestamp, miner, gas_limit, gas_used,
                    base_fee_per_gas, transaction_count
               FROM blocks
              ORDER BY number DESC
              LIMIT $1`,
            [limit + 1],
          )
        : await db.query(
            `SELECT number, hash, parent_hash, timestamp, miner, gas_limit, gas_used,
                    base_fee_per_gas, transaction_count
               FROM blocks
              WHERE number < $2
              ORDER BY number DESC
              LIMIT $1`,
            [limit + 1, before],
          );
    const items = result.rows.map((row) => blockSummary(row));
    return pageOf(items, limit, anchor, (last) => ({ n: last.number }));
  });

  app.get("/api/blocks/:number", async (req) => {
    const params = req.params as { number: string };
    const number = await resolveBlockNumber(db, params.number);
    const state = await requireChainState(db);
    if (number < state.coverage.from || (state.indexedHead !== null && number > state.indexedHead)) {
      throw new ApiError("OUTSIDE_COVERAGE", "this block is outside the indexed range", {
        from: state.coverage.from,
        to: state.indexedHead,
      });
    }
    const result = await db.query(
      `SELECT number, hash, parent_hash, timestamp, miner, gas_limit, gas_used,
              base_fee_per_gas, transaction_count
         FROM blocks WHERE number = $1`,
      [number],
    );
    const row = result.rows[0];
    if (row === undefined) throw new ApiError("NOT_FOUND", "block not found");
    return blockSummary(row);
  });

  app.get("/api/blocks/:number/transactions", async (req): Promise<Page<TxSummary>> => {
    const params = req.params as { number: string };
    const query = req.query as Record<string, unknown>;
    const state = await requireChainState(db);
    const number = await resolveBlockNumber(db, params.number);
    const limit = parseLimit(query.limit, config);
    const blockResult = await db.query("SELECT number FROM blocks WHERE number = $1", [number]);
    if (blockResult.rows[0] === undefined) {
      if (number < state.coverage.from || (state.indexedHead !== null && number > state.indexedHead)) {
        throw new ApiError("OUTSIDE_COVERAGE", "this block is outside the indexed range");
      }
      throw new ApiError("NOT_FOUND", "block not found");
    }
    const anchor = state.tipHash;
    const cursorRaw = singleQuery(query.cursor, "cursor");
    let after: number | null = null;
    if (cursorRaw !== undefined && cursorRaw !== "") {
      const cursor = await resolveCursor(db, cursorRaw);
      after = cursorInt(cursor, "i");
    }
    const result =
      after === null
        ? await db.query(
            `SELECT hash, block_number, block_hash, tx_index, from_address, to_address,
                    value_wei, status, contract_address
               FROM transactions WHERE block_number = $1
              ORDER BY tx_index ASC LIMIT $2`,
            [number, limit + 1],
          )
        : await db.query(
            `SELECT hash, block_number, block_hash, tx_index, from_address, to_address,
                    value_wei, status, contract_address
               FROM transactions WHERE block_number = $1 AND tx_index > $2
              ORDER BY tx_index ASC LIMIT $3`,
            [number, after, limit + 1],
          );
    const items = result.rows.map((row) => txSummary(row));
    return pageOf(items, limit, anchor, (last) => ({ i: last.txIndex }));
  });
}
