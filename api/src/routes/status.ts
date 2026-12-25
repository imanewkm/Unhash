import type { FastifyInstance } from "fastify";
import type { StatusResponse } from "@unhash/shared";
import type { Queryable } from "../db.js";
import { requireChainState } from "../db.js";
import type { Rpc } from "../rpc.js";
import { statusResponse } from "../mappers.js";

export function registerStatusRoute(
  app: FastifyInstance,
  deps: { db: Queryable; rpc: Rpc },
): void {
  const { db, rpc } = deps;

  app.get("/api/status", async (): Promise<StatusResponse> => {
    const state = await requireChainState(db);
    // Ask the chain for its latest block; if it doesn't answer, use the last one
    // the indexer saw.
    let observedHead = state.observedHead;
    try {
      observedHead = await rpc.blockNumber();
    } catch {
      // keep observed_head from the database
    }
    return statusResponse({ ...state, observedHead });
  });
}
