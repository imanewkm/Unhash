import type { FastifyInstance } from "fastify";
import type { Hex, LogPage } from "@unhash/shared";
import type { Config } from "../config.js";
import type { Queryable } from "../db.js";
import { requireChainState } from "../db.js";
import { ApiError } from "../errors.js";
import { cursorInt, resolveCursor } from "../cursor.js";
import { logPage, parseLimit, rawLog } from "../mappers.js";
import { optionalAddress, optionalBlockNumber, singleQuery } from "../validate.js";

export function registerEventRoutes(
  app: FastifyInstance,
  deps: { db: Queryable; config: Config },
): void {
  const { db, config } = deps;

  app.get("/api/events", async (req): Promise<LogPage> => {
    const query = req.query as Record<string, unknown>;
    const limit = parseLimit(query.limit, config);
    const address = optionalAddress(query.address ?? query.contract);
    const fromBlock = optionalBlockNumber(query.fromBlock, "fromBlock");
    const toBlock = optionalBlockNumber(query.toBlock, "toBlock");
    if (fromBlock !== null && toBlock !== null && fromBlock > toBlock) {
      throw new ApiError("INVALID_RANGE", "fromBlock must not be greater than toBlock");
    }
    const state = await requireChainState(db);
    const anchor: Hex | null = state.tipHash;
    const cursorRaw = singleQuery(query.cursor, "cursor");
    let before: { block: number; logIndex: number } | null = null;
    if (cursorRaw !== undefined && cursorRaw !== "") {
      const cursor = await resolveCursor(db, cursorRaw);
      before = { block: cursorInt(cursor, "b"), logIndex: cursorInt(cursor, "l") };
    }

    const conditions: string[] = [];
    const values: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      values.push(value);
      conditions.push(sql.replace("$?", `$${values.length}`));
    };
    if (address !== null) add("address = $?", address);
    if (fromBlock !== null) add("block_number >= $?", fromBlock);
    if (toBlock !== null) add("block_number <= $?", toBlock);
    if (before !== null) {
      values.push(before.block, before.logIndex);
      conditions.push(`(block_number, log_index) < ($${values.length - 1}, $${values.length})`);
    }
    values.push(limit + 1);
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await db.query(
      `SELECT block_number, block_hash, log_index, tx_hash, tx_index, address, topics, data
         FROM logs
         ${where}
        ORDER BY block_number DESC, log_index DESC
        LIMIT $${values.length}`,
      values,
    );
    return logPage(result.rows.map((row) => rawLog(row)), limit, anchor);
  });
}
