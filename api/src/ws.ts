import type { FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import type { WebSocket } from "ws";
import type { BlockSummary, Hex, RawLog, TxSummary, WsMessage } from "@unhash/shared";
import type { Config } from "./config.js";
import type { Queryable } from "./db.js";
import { requireChainState } from "./db.js";
import { blockSummary, rawLog, txSummary } from "./mappers.js";

/**
 * At most this many blocks announced one by one. Each message already makes the
 * website reload its lists, so after a long catch-up the latest are enough.
 */
const MAX_LIVE_BLOCKS = 20;

interface Tip {
  number: number;
  hash: string;
}

/**
 * Sends news by checking the database often: the indexer doesn't need to know
 * about the API. Each visitor gets a `hello`, then the blocks, transactions and
 * events that come after it.
 */
export function registerWs(
  app: FastifyInstance,
  deps: { db: Queryable; config: Config },
): { close: () => void } {
  const { db, config } = deps;
  const clients = new Set<WebSocket>();
  let lastTip: Tip | null = null;
  let timer: NodeJS.Timeout | undefined;
  let polling = false;

  function send(socket: WebSocket, message: WsMessage): void {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }

  function broadcast(message: WsMessage): void {
    const payload = JSON.stringify(message);
    for (const socket of clients) {
      if (socket.readyState === socket.OPEN) socket.send(payload);
    }
  }

  async function currentTip(): Promise<Tip | null> {
    const state = await requireChainState(db);
    if (state.indexedHead === null || state.tipHash === null) return null;
    return { number: state.indexedHead, hash: state.tipHash };
  }

  async function poll(): Promise<void> {
    if (polling || clients.size === 0) return;
    polling = true;
    try {
      const tip = await currentTip();
      if (tip === null) return;
      if (lastTip === null) {
        lastTip = tip;
        return;
      }
      if (tip.number === lastTip.number && tip.hash === lastTip.hash) return;

      const previous = lastTip;
      lastTip = tip;

      if (tip.number < previous.number || (tip.number === previous.number && tip.hash !== previous.hash)) {
        broadcast({ type: "reorg", chainAnchor: tip.hash as Hex, indexedHead: tip.number });
        return;
      }

      // Check that the previous latest block is still an ancestor of the new one.
      const parent = await db.query(
        `WITH RECURSIVE chain(number, hash, parent_hash) AS (
           SELECT number, hash, parent_hash FROM blocks WHERE number = $1
           UNION ALL
           SELECT b.number, b.hash, b.parent_hash
             FROM blocks b JOIN chain c ON b.number = c.number - 1
            WHERE c.number > $2
         )
         SELECT 1 FROM chain WHERE number = $2 AND hash = $3`,
        [tip.number, previous.number, previous.hash],
      );
      if (parent.rows[0] === undefined) {
        broadcast({ type: "reorg", chainAnchor: tip.hash as Hex, indexedHead: tip.number });
        return;
      }

      const blocks = await db.query(
        `SELECT number, hash, parent_hash, timestamp, miner, gas_limit, gas_used,
                base_fee_per_gas, transaction_count
           FROM blocks WHERE number > $1 ORDER BY number ASC`,
        [Math.max(previous.number, tip.number - MAX_LIVE_BLOCKS)],
      );
      for (const row of blocks.rows) {
        const block: BlockSummary = blockSummary(row);
        broadcast({ type: "newBlock", block });
        const txs = await db.query(
          `SELECT hash, block_number, block_hash, tx_index, from_address, to_address,
                  value_wei, status, contract_address
             FROM transactions WHERE block_number = $1 ORDER BY tx_index ASC`,
          [block.number],
        );
        for (const txRow of txs.rows) {
          const transaction: TxSummary = txSummary(txRow);
          broadcast({ type: "newTx", transaction });
        }
        const logs = await db.query(
          `SELECT block_number, block_hash, log_index, tx_hash, tx_index, address, topics, data
             FROM logs WHERE block_number = $1 ORDER BY log_index ASC`,
          [block.number],
        );
        for (const logRow of logs.rows) {
          const log: RawLog = rawLog(logRow);
          broadcast({ type: "newEvent", log });
        }
      }
    } catch (error) {
      app.log.warn({ err: error }, "ws poll failed");
    } finally {
      polling = false;
    }
  }

  function ensureTimer(): void {
    if (timer !== undefined) return;
    timer = setInterval(() => {
      void poll();
    }, config.wsPollMs);
    timer.unref();
  }

  void app.register(websocket).after(() => {
    app.get("/ws", { websocket: true }, (socket) => {
      // Nobody was connected, so nothing was followed: start again from now.
      if (clients.size === 0) lastTip = null;
      clients.add(socket);
      ensureTimer();
      void (async () => {
        try {
          const tip = await currentTip();
          if (lastTip === null) lastTip = tip;
          send(socket, {
            type: "hello",
            chainAnchor: (tip?.hash ?? null) as Hex | null,
            indexedHead: tip?.number ?? null,
          });
        } catch {
          send(socket, { type: "hello", chainAnchor: null, indexedHead: null });
        }
      })();
      socket.on("close", () => {
        clients.delete(socket);
      });
      socket.on("error", () => {
        clients.delete(socket);
      });
    });
  });

  return {
    close: () => {
      clearInterval(timer);
      for (const socket of clients) socket.close();
      clients.clear();
    },
  };
}
