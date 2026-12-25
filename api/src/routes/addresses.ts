import type { FastifyInstance } from "fastify";
import type { Address, Hex, Page, TxSummary } from "@unhash/shared";
import type { Config } from "../config.js";
import type { Queryable } from "../db.js";
import { requireChainState } from "../db.js";
import { cursorInt, resolveCursor } from "../cursor.js";
import { pageOf, parseLimit, txSummary } from "../mappers.js";
import { parseAddress, singleQuery } from "../validate.js";

export function registerAddressRoutes(
  app: FastifyInstance,
  deps: { db: Queryable; config: Config },
): void {
  const { db, config } = deps;

  app.get("/api/addresses/:address/transactions", async (req): Promise<Page<TxSummary>> => {
    const params = req.params as { address: string };
    const query = req.query as Record<string, unknown>;
    const address: Address = parseAddress(params.address);
    const limit = parseLimit(query.limit, config);
    const state = await requireChainState(db);
    const anchor: Hex | null = state.tipHash;
    const cursorRaw = singleQuery(query.cursor, "cursor");
    let before: { block: number; index: number } | null = null;
    if (cursorRaw !== undefined && cursorRaw !== "") {
      const cursor = await resolveCursor(db, cursorRaw);
      before = { block: cursorInt(cursor, "b"), index: cursorInt(cursor, "i") };
    }

    const columns = `hash, block_number, block_hash, tx_index, from_address, to_address,
                     value_wei, status, contract_address`;
    const result =
      before === null
        ? await db.query(
            `SELECT ${columns}
               FROM transactions
              WHERE from_address = $1 OR to_address = $1
              ORDER BY block_number DESC, tx_index DESC
              LIMIT $2`,
            [address, limit + 1],
          )
        : await db.query(
            `SELECT ${columns}
               FROM transactions
              WHERE (from_address = $1 OR to_address = $1)
                AND (block_number, tx_index) < ($2, $3)
              ORDER BY block_number DESC, tx_index DESC
              LIMIT $4`,
            [address, before.block, before.index, limit + 1],
          );
    const items = result.rows.map((row) => txSummary(row));
    return pageOf(items, limit, anchor, (last) => ({ b: last.blockNumber, i: last.txIndex }));
  });
}
