import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";
import WebSocket from "ws";
import type {
  BlockDetail,
  ContractInfo,
  ErrorBody,
  LogPage,
  Page,
  BlockSummary,
  RawLog,
  StatusResponse,
  TxDetail,
  TxSummary,
  WsMessage,
} from "@unhash/shared";
import { prepareTestDatabase, testDatabaseUrl } from "../../db/test-database.mjs";
import { loadConfig } from "../src/config.js";
import { buildApp } from "../src/server.js";
import type { Rpc } from "../src/rpc.js";

const ALICE = "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const BOB = "0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0";
const ITEMS_CONTRACT = "0xc1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1";
const NOTES_CONTRACT = "0xc2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2";
const REVERTED_TX = "0x9605dba576c17339809eb70ff8bd277f137702e8f461a74266a3aa55bedfb29c";
const BLOCK_1_HASH = "0x0d000a4255601179c7e5ed15fb25fb1409d771b6bb16e864852f5ec2c9a0b289";
const TIP_39 = "0xbe4b1af4131bc1d3dd0a5e3319d5a1412b40de791c1e3f6b1cbd0a3384acaebb";

let pool: Pool;
let baseUrl: string;
let close: () => Promise<void>;
let app: FastifyInstance;
let rpcHead: number | null = 39;

const rpc: Rpc = {
  chainId: async () => "31337",
  blockNumber: async () => {
    if (rpcHead === null) throw new Error("rpc down");
    return rpcHead;
  },
  balanceWei: async () => "0",
};

beforeAll(async () => {
  const databaseUrl = await prepareTestDatabase();
  pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const config = loadConfig({
    DATABASE_URL: databaseUrl,
    PAGE_SIZE_DEFAULT: "25",
    PAGE_SIZE_MAX: "100",
    SEARCH_RATE_LIMIT_PER_MIN: "1000",
    WS_POLL_MS: "150",
  });
  const built = buildApp({ db: pool, rpc, config });
  app = built.app;
  close = built.close;
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await close();
  await pool.end();
});

async function get<T>(path: string): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}${path}`);
  const body = (await response.json()) as T;
  return { status: response.status, body };
}

function nextWs(socket: WebSocket, predicate: (m: WsMessage) => boolean, timeoutMs = 3000): Promise<WsMessage> {
  const { promise, resolve, reject } = Promise.withResolvers<WsMessage>();
  const onMessage = (raw: WebSocket.RawData) => {
    const message = JSON.parse(String(raw)) as WsMessage;
    if (predicate(message)) {
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(message);
    }
  };
  const timer = setTimeout(() => {
    socket.off("message", onMessage);
    reject(new Error("timeout en attente du message WS"));
  }, timeoutMs);
  socket.on("message", onMessage);
  return promise;
}

describe("configuration", () => {
  it("autorise localhost et 127.0.0.1 par défaut, mais pas les autres origines", async () => {
    for (const origin of ["http://localhost:5173", "http://127.0.0.1:5173"]) {
      const response = await fetch(`${baseUrl}/api/status`, { headers: { origin } });
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
    }
    const other = await fetch(`${baseUrl}/api/status`, { headers: { origin: "http://evil.test" } });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("refuse une base de test non suffixée par _test", () => {
    expect(() => testDatabaseUrl({ TEST_DATABASE_URL: "postgres://u:p@localhost/explorer" })).toThrow(/_test/);
  });
});

describe("status", () => {
  it("renvoie la couverture, la tête observée et le retard", async () => {
    rpcHead = 42;
    const { status, body } = await get<StatusResponse>("/api/status");
    expect(status).toBe(200);
    expect(body.chain).toEqual({ chainId: "31337", networkName: "Sample data" });
    expect(body.coverage).toEqual({ from: 0, to: 39 });
    expect(body.indexedHead).toBe(39);
    expect(body.observedHead).toBe(42);
    expect(body.lag).toBe(3);
    expect(body.lastFinalizedNumber).toBe(27);
    expect(body.lastSyncAt).not.toBeNull();
  });

  it("retombe sur observed_head en base si le RPC est indisponible", async () => {
    rpcHead = null;
    const { status, body } = await get<StatusResponse>("/api/status");
    expect(status).toBe(200);
    expect(body.observedHead).toBe(39);
    expect(body.lag).toBe(0);
    rpcHead = 39;
  });
});

describe("blocs", () => {
  it("pagine du plus récent au plus ancien avec curseur stable", async () => {
    const first = await get<Page<BlockSummary>>("/api/blocks?limit=5");
    expect(first.status).toBe(200);
    expect(first.body.items.map((b) => b.number)).toEqual([39, 38, 37, 36, 35]);
    expect(first.body.chainAnchor).toBe(TIP_39);
    expect(first.body.nextCursor).not.toBeNull();

    const second = await get<Page<BlockSummary>>(
      `/api/blocks?limit=5&cursor=${encodeURIComponent(first.body.nextCursor ?? "")}`,
    );
    expect(second.body.items.map((b) => b.number)).toEqual([34, 33, 32, 31, 30]);
  });

  it("garde un curseur valide quand la chaîne avance, le refuse après un reorg", async () => {
    const newHash = "0x" + "ab".repeat(32);
    const next = (cursor: string | null) =>
      `/api/blocks?limit=5&cursor=${encodeURIComponent(cursor ?? "")}`;
    const before = await get<Page<BlockSummary>>("/api/blocks?limit=5");
    try {
      await pool.query(
        `INSERT INTO blocks (number, hash, parent_hash, timestamp, gas_limit, gas_used, transaction_count)
         VALUES (40, $1, $2, now(), 30000000, 0, 0)`,
        [newHash, TIP_39],
      );
      await pool.query(
        "UPDATE chain_state SET last_indexed_number = 40, last_indexed_hash = $1 WHERE id = 1",
        [newHash],
      );
      const advanced = await get<Page<BlockSummary>>(next(before.body.nextCursor));
      expect(advanced.status).toBe(200);
      expect(advanced.body.items.map((b) => b.number)).toEqual([34, 33, 32, 31, 30]);

      const orphaned = await get<Page<BlockSummary>>("/api/blocks?limit=5");
      await pool.query("DELETE FROM blocks WHERE number = 40");
      const stale = await get<ErrorBody>(next(orphaned.body.nextCursor));
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe("REFRESH_REQUIRED");
    } finally {
      await pool.query("DELETE FROM blocks WHERE number = 40");
      await pool.query(
        "UPDATE chain_state SET last_indexed_number = 39, last_indexed_hash = $1 WHERE id = 1",
        [TIP_39],
      );
    }
  });

  it("détaille un bloc et ses transactions ordonnées", async () => {
    const block = await get<BlockDetail>("/api/blocks/1");
    expect(block.status).toBe(200);
    expect(block.body.hash).toBe(BLOCK_1_HASH);
    expect(block.body.transactionCount).toBe(1);
    expect(block.body.timestamp).toBe("2026-01-15T09:00:12.000Z");

    const txs = await get<Page<TxSummary>>("/api/blocks/7/transactions");
    expect(txs.status).toBe(200);
    expect(txs.body.items.map((t) => t.txIndex)).toEqual([0, 1]);
    expect(txs.body.items[0]?.status).toBe("reverted");
    expect(txs.body.nextCursor).toBeNull();
  });

  it("distingue hors couverture et introuvable", async () => {
    const outside = await get<ErrorBody>("/api/blocks/500");
    expect(outside.status).toBe(416);
    expect(outside.body.code).toBe("OUTSIDE_COVERAGE");
    const invalid = await get<ErrorBody>("/api/blocks/abc");
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("INVALID_NUMBER");
  });
});

describe("transactions", () => {
  it("calcule frais et confirmations d'une transaction révertée", async () => {
    const { status, body } = await get<TxDetail>(`/api/transactions/${REVERTED_TX}`);
    expect(status).toBe(200);
    expect(body.status).toBe("reverted");
    expect(body.blockNumber).toBe(7);
    expect(body.gasUsed).toBe("26082");
    expect(body.effectiveGasPriceWei).toBe("2410520472");
    expect(body.feeWei).toBe(String(26082n * 2410520472n));
    expect(body.confirmations).toBe(39 - 7 + 1);
    expect(body.logs).toEqual([]);
  });

  it("gives a transaction with its events", async () => {
    const events = await get<LogPage>(`/api/events?address=${NOTES_CONTRACT}&limit=1`);
    const event = events.body.items[0];
    const { body } = await get<TxDetail>(`/api/transactions/${event?.txHash}`);
    expect(body.logs).toContainEqual(event);
  });

  it("renvoie 404 pour un hash inconnu et 400 pour un hash invalide", async () => {
    const missing = await get<ErrorBody>(`/api/transactions/0x${"11".repeat(32)}`);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("NOT_FOUND");
    const invalid = await get<ErrorBody>("/api/transactions/0x1234");
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("INVALID_HASH");
  });

  it("liste les transactions globales paginées", async () => {
    const page = await get<Page<TxSummary>>("/api/transactions?limit=10");
    expect(page.status).toBe(200);
    expect(page.body.items).toHaveLength(10);
    expect(page.body.items[0]?.blockNumber).toBe(39);
    const next = await get<Page<TxSummary>>(
      `/api/transactions?limit=10&cursor=${encodeURIComponent(page.body.nextCursor ?? "")}`,
    );
    expect(next.body.items[0]?.blockNumber).toBeLessThanOrEqual(39);
    const seen = new Set(page.body.items.map((t) => t.hash));
    for (const tx of next.body.items) expect(seen.has(tx.hash)).toBe(false);
  });
});

describe("adresses", () => {
  it("pagine l'historique entrant et sortant d'une adresse", async () => {
    const first = await get<Page<TxSummary>>(`/api/addresses/${ALICE}/transactions?limit=10`);
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(10);
    const second = await get<Page<TxSummary>>(
      `/api/addresses/${ALICE}/transactions?limit=10&cursor=${encodeURIComponent(first.body.nextCursor ?? "")}`,
    );
    const all = [...first.body.items, ...second.body.items];
    for (const tx of all) expect([tx.from, tx.to]).toContain(ALICE);
    const keys = all.map((t) => `${t.blockNumber}:${t.txIndex}`);
    expect(new Set(keys).size).toBe(keys.length);
    // 44 transactions impliquent Alice dans les fixtures.
    const third = await get<Page<TxSummary>>(
      `/api/addresses/${ALICE}/transactions?limit=100`,
    );
    expect(third.body.items).toHaveLength(44);
    expect(third.body.nextCursor).toBeNull();
  });

  it("rejette une invalid address", async () => {
    const bad = await get<ErrorBody>("/api/addresses/0x1234/transactions");
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_ADDRESS");
  });
});

describe("événements", () => {
  it("filtre par contrat et plage de blocs", async () => {
    const byContract = await get<LogPage>(
      `/api/events?address=${ITEMS_CONTRACT}&limit=100`,
    );
    expect(byContract.status).toBe(200);
    expect(byContract.body.items).toHaveLength(29);
    for (const log of byContract.body.items) expect(log.address).toBe(ITEMS_CONTRACT);

    const ranged = await get<LogPage>(
      `/api/events?address=${ITEMS_CONTRACT}&fromBlock=10&toBlock=20&limit=100`,
    );
    expect(ranged.body.items).toHaveLength(9);
    for (const log of ranged.body.items) {
      expect(log.blockNumber).toBeGreaterThanOrEqual(10);
      expect(log.blockNumber).toBeLessThanOrEqual(20);
    }
  });

  it("pagine les événements dans l'ordre décroissant sans doublon", async () => {
    const first = await get<LogPage>("/api/events?limit=20");
    expect(first.body.items).toHaveLength(20);
    expect(first.body.items[0]?.blockNumber).toBe(39);
    const second = await get<LogPage>(
      `/api/events?limit=20&cursor=${encodeURIComponent(first.body.nextCursor ?? "")}`,
    );
    const keys = [...first.body.items, ...second.body.items].map((l) => `${l.blockNumber}:${l.logIndex}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("refuse une plage inversée", async () => {
    const bad = await get<ErrorBody>("/api/events?fromBlock=20&toBlock=10");
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_RANGE");
  });
});

describe("contrats", () => {
  it("expose les ABI connues", async () => {
    const { status, body } = await get<ContractInfo[]>("/api/contracts");
    expect(status).toBe(200);
    expect(body.map((c) => c.address)).toEqual([ITEMS_CONTRACT, NOTES_CONTRACT]);
    expect(body[0]?.name).toBe("Item shop");
    expect(Array.isArray(body[0]?.abi)).toBe(true);
  });
});

describe("recherche", () => {
  it("classe numéro de bloc, hash de transaction, hash de bloc et adresse", async () => {
    expect((await get("/api/search?q=7")).body).toEqual({ kind: "block", target: "7" });
    expect((await get(`/api/search?q=${REVERTED_TX.toUpperCase().replace("0X", "0x")}`)).body).toEqual({
      kind: "transaction",
      target: REVERTED_TX,
    });
    expect((await get(`/api/search?q=${BLOCK_1_HASH}`)).body).toEqual({
      kind: "block",
      target: BLOCK_1_HASH,
    });
    expect((await get(`/api/search?q=${ALICE.toUpperCase().replace("0X", "0x")}`)).body).toEqual({
      kind: "address",
      target: ALICE,
    });
  });

  it("renvoie NOT_FOUND pour un hash inconnu et OUTSIDE_COVERAGE pour un bloc hors plage", async () => {
    const missing = await get<ErrorBody>(`/api/search?q=0x${"22".repeat(32)}`);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("NOT_FOUND");
    const outside = await get<ErrorBody>("/api/search?q=999");
    expect(outside.status).toBe(416);
    expect(outside.body.code).toBe("OUTSIDE_COVERAGE");
  });

  it("rejette une saisie vide ou invalide", async () => {
    expect((await get<ErrorBody>("/api/search?q=")).status).toBe(400);
    expect((await get<ErrorBody>("/api/search?q=007")).body.code).toBe("INVALID_INPUT");
    expect((await get<ErrorBody>("/api/search")).body.code).toBe("INVALID_INPUT");
  });

  it("rejette un numéro de bloc au-delà des entiers sûrs sans 500 ni arrondi", async () => {
    for (const q of ["9007199254740993", "999999999999999999999999999999"]) {
      const response = await get<ErrorBody>(`/api/search?q=${q}`);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe("INVALID_NUMBER");
    }
  });
});

describe("erreurs et pagination", () => {
  it("borne limit et refuse les valeurs invalides", async () => {
    const tooBig = await get<ErrorBody>("/api/blocks?limit=101");
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.code).toBe("INVALID_INPUT");
    const bad = await get<ErrorBody>("/api/blocks?limit=abc");
    expect(bad.body.code).toBe("INVALID_INPUT");
    const cursor = await get<ErrorBody>("/api/blocks?cursor=not-a-cursor");
    expect(cursor.body.code).toBe("INVALID_CURSOR");
  });

  it("normalise les routes inconnues en NOT_FOUND", async () => {
    const { status, body } = await get<ErrorBody>("/api/nope");
    expect(status).toBe(404);
    expect(body.code).toBe("NOT_FOUND");
  });
});

describe("websocket", () => {
  it("envoie hello puis newBlock/newTx/newEvent quand la base avance", async () => {
    const ws = new WebSocket(baseUrl.replace("http", "ws") + "/ws");
    try {
      const opened = Promise.withResolvers<void>();
      ws.once("open", () => opened.resolve());
      ws.once("error", (error) => opened.reject(error));
      const helloPromise = nextWs(ws, (m) => m.type === "hello");
      await opened.promise;
      const hello = await helloPromise;
      expect(hello).toEqual({ type: "hello", chainAnchor: TIP_39, indexedHead: 39 });

      const nextBlock = nextWs(ws, (m) => m.type === "newBlock");
      const nextTx = nextWs(ws, (m) => m.type === "newTx");
      const nextEvent = nextWs(ws, (m) => m.type === "newEvent");

      const newHash = "0x" + "fe".repeat(32);
      await pool.query(
        `INSERT INTO blocks (number, hash, parent_hash, timestamp, miner, gas_limit, gas_used, base_fee_per_gas, transaction_count)
         VALUES (40, $1, $2, now(), $3, 30000000, 21000, 1000000000, 1)`,
        [newHash, TIP_39, ALICE],
      );
      await pool.query(
        `INSERT INTO transactions (hash, block_number, block_hash, tx_index, from_address, to_address,
           value_wei, nonce, type, gas_limit, gas_used, effective_gas_price, status, input)
         VALUES ($1, 40, $2, 0, $3, $4, 1, 1, 2, 21000, 21000, 1000000000, 'success', '0x')`,
        ["0x" + "ef".repeat(32), newHash, ALICE, BOB],
      );
      await pool.query(
        `INSERT INTO logs (block_number, block_hash, log_index, tx_hash, tx_index, address, topics, data)
         VALUES (40, $1, 0, $2, 0, $3, ARRAY[$4], '0x')`,
        [newHash, "0x" + "ef".repeat(32), ITEMS_CONTRACT, "0x" + "12".repeat(32)],
      );
      await pool.query(
        "UPDATE chain_state SET last_indexed_number = 40, last_indexed_hash = $1 WHERE id = 1",
        [newHash],
      );

      const block = await nextBlock;
      expect(block.type === "newBlock" && block.block.number).toBe(40);
      const tx = await nextTx;
      expect(tx.type === "newTx" && tx.transaction.hash).toBe("0x" + "ef".repeat(32));
      const event = await nextEvent;
      expect(event.type === "newEvent" && event.log.blockNumber).toBe(40);

      const reorg = nextWs(ws, (m) => m.type === "reorg");
      await pool.query("DELETE FROM blocks WHERE number >= 40");
      await pool.query(
        "UPDATE chain_state SET last_indexed_number = 39, last_indexed_hash = $1 WHERE id = 1",
        [TIP_39],
      );
      const reorgMessage = await reorg;
      expect(reorgMessage.type === "reorg" && reorgMessage.indexedHead).toBe(39);
    } finally {
      ws.close();
      await pool.query("DELETE FROM blocks WHERE number >= 40");
      await pool.query(
        "UPDATE chain_state SET last_indexed_number = 39, last_indexed_hash = $1 WHERE id = 1",
        [TIP_39],
      );
    }
  });
});
