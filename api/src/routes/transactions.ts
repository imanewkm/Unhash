import type { FastifyInstance } from "fastify";
import type { Hex, Page, TxDetail, TxSummary } from "@unhash/shared";
import type { Config } from "../config.js";
import type { Queryable } from "../db.js";
import { requireChainState } from "../db.js";
import { ApiError } from "../errors.js";
import { cursorInt, resolveCursor } from "../cursor.js";
import { pageOf, parseLimit, rawLog, txDetail, txSummary } from "../mappers.js";
import { parseHash, singleQuery } from "../validate.js";

export function registerTransactionRoutes(
  app: FastifyInstance,
  deps: { db: Queryable; config: Config },
): void {
  const { db, config } = deps;

  app.get("/api/transactions", async (req): Promise<Page<TxSummary>> => {
    const query = req.query as Record<string, unknown>;
    const limit = parseLimit(query.limit, config);
    const state = await requireChainState(db);
    const anchor: Hex | null = state.tipHash;
    const cursorRaw = singleQuery(query.cursor, "cursor");
    let before: { block: number; index: number } | null = null;
    if (cursorRaw !== undefined && cursorRaw !== "") {
      const cursor = await resolveCursor(db, cursorRaw);
      before = { block: cursorInt(cursor, "b"), index: cursorInt(cursor, "i") };
    }
    const result =
      before === null
        ? await db.query(
            `SELECT hash, block_number, block_hash, tx_index, from_address, to_address,
                    value_wei, status, contract_address
               FROM transactions
              ORDER BY block_number DESC, tx_index DESC
              LIMIT $1`,
            [limit + 1],
          )
        : await db.query(
            `SELECT hash, block_number, block_hash, tx_index, from_address, to_address,
                    value_wei, status, contract_address
               FROM transactions
              WHERE (block_number, tx_index) < ($2, $3)
              ORDER BY block_number DESC, tx_index DESC
              LIMIT $1`,
            [limit + 1, before.block, before.index],
          );
    const items = result.rows.map((row) => txSummary(row));
    return pageOf(items, limit, anchor, (last) => ({ b: last.blockNumber, i: last.txIndex }));
  });

  app.get("/api/transactions/:hash", async (req): Promise<TxDetail> => {
    const params = req.params as { hash: string };
    const hash = parseHash(params.hash);
    const state = await requireChainState(db);
    const result = await db.query(
      `SELECT hash, block_number, block_hash, tx_index, from_address, to_address, value_wei,
              nonce, type, gas_limit, max_fee_per_gas, max_priority_fee_per_gas, gas_used,
              effective_gas_price, blob_gas_used, blob_gas_price,
              (gas_used * effective_gas_price) AS fee_wei,
              CASE WHEN blob_gas_used IS NULL OR blob_gas_price IS NULL THEN NULL
                   ELSE blob_gas_used * blob_gas_price END AS blob_fee_wei,
              status, contract_address, input
         FROM transactions
        WHERE hash = $1`,
      [hash],
    );
    const row = result.rows[0];
    if (row === undefined) throw new ApiError("NOT_FOUND", "transaction not found");
    const logsResult = await db.query(
      `SELECT block_number, block_hash, log_index, tx_hash, tx_index, address, topics, data
         FROM logs WHERE tx_hash = $1 ORDER BY log_index ASC`,
      [hash],
    );
    return txDetail(row, logsResult.rows.map((log) => rawLog(log)), state.observedHead);
  });
}
