import { classify } from "@unhash/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { SearchResponse } from "@unhash/shared";
import type { Config } from "../config.js";
import type { Queryable } from "../db.js";
import { ApiError } from "../errors.js";
import { parseBlockNumber, singleQuery } from "../validate.js";

/**
 * Sliding window per address, in memory: a restart resets the counts. Only
 * `/api/search` is limited.
 */
function createRateLimiter(perMinute: number) {
  const hits = new Map<string, number[]>();
  let lastSweep = Date.now();
  return (key: string): boolean => {
    if (perMinute <= 0) return true;
    const now = Date.now();
    const windowStart = now - 60_000;
    if (lastSweep < windowStart) {
      // Forget addresses that left, or the list would only grow.
      lastSweep = now;
      for (const [ip, times] of hits) {
        if ((times.at(-1) ?? 0) <= windowStart) hits.delete(ip);
      }
    }
    const recent = (hits.get(key) ?? []).filter((t) => t > windowStart);
    if (recent.length >= perMinute) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

export function registerSearchRoute(
  app: FastifyInstance,
  deps: { db: Queryable; config: Config },
): void {
  const { db, config } = deps;
  const allow = createRateLimiter(config.searchRateLimitPerMin);

  app.get(
    "/api/search",
    async (req: FastifyRequest, reply: FastifyReply): Promise<SearchResponse> => {
      if (!allow(req.ip)) {
        throw new ApiError("RATE_LIMITED", "too many searches, try again in a minute");
      }
      const query = req.query as Record<string, unknown>;
      const raw = singleQuery(query.q, "q");
      if (raw === undefined) throw new ApiError("INVALID_INPUT", "missing parameter q");
      const classification = classify(raw);
      if (!classification.ok) {
        throw new ApiError("INVALID_INPUT", "not a block number, a hash or an address", { reason: classification.reason });
      }
      const value = classification.value;

      if (value.kind === "transaction") {
        const tx = await db.query("SELECT 1 FROM transactions WHERE hash = $1", [value.target]);
        if (tx.rows[0] !== undefined) return value;
        const block = await db.query("SELECT 1 FROM blocks WHERE hash = $1", [value.target]);
        if (block.rows[0] !== undefined) {
          return { kind: "block", target: value.target };
        }
        throw new ApiError("NOT_FOUND", "aucun bloc ni transaction pour ce hash");
      }

      if (value.kind === "block") {
        const blockNumber = parseBlockNumber(value.target);
        const block = await db.query("SELECT 1 FROM blocks WHERE number = $1", [blockNumber]);
        if (block.rows[0] !== undefined) return value;
        const state = await db.query(
          "SELECT coverage_from, last_indexed_number FROM chain_state WHERE id = 1",
        );
        const row = state.rows[0];
        if (row !== undefined) {
          const from = Number(row.coverage_from);
          const to = row.last_indexed_number === null ? null : Number(row.last_indexed_number);
          if (blockNumber < from || (to !== null && blockNumber > to)) {
            throw new ApiError("OUTSIDE_COVERAGE", "this block is outside the indexed range", { from, to });
          }
        }
        throw new ApiError("NOT_FOUND", "block not found");
      }

      return value;
    },
  );
}
