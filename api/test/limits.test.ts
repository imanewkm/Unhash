import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { WsMessage } from "@unhash/shared";
import { loadConfig } from "../src/config.js";
import type { Queryable } from "../src/db.js";
import { buildApp, type ApiInstance } from "../src/server.js";

/** A pretend chain in memory: these tests don't need PostgreSQL. */
function fakeChain(head: number) {
  const chain = { head, queries: 0 };
  const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      chain.queries += 1;
      if (sql.includes("chain_state")) {
        return {
          rows: [{
            id: 1, chain_id: "31337", network_name: "test", genesis_hash: hash(0), coverage_from: "0",
            last_indexed_number: String(chain.head), last_indexed_hash: hash(chain.head),
            observed_head: String(chain.head), last_finalized_number: null, anchor_hash: null, last_sync_at: new Date(),
          }],
        };
      }
      if (sql.includes("RECURSIVE")) return { rows: [{}] };
      if (sql.includes("FROM blocks WHERE number > $1")) {
        const from = Number(params[0]);
        return {
          rows: Array.from({ length: chain.head - from }, (_, k) => ({
            number: String(from + k + 1), hash: hash(from + k + 1), parent_hash: hash(from + k), timestamp: "1",
            miner: hash(1).slice(0, 42), gas_limit: "1", gas_used: "1", base_fee_per_gas: "1", transaction_count: 0,
          })),
        };
      }
      return { rows: [] };
    },
  } as unknown as Queryable;
  return { chain, db };
}

let instance: ApiInstance | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await instance?.close();
  instance = undefined;
});

function build(db: Queryable, env: Record<string, string> = {}): ApiInstance {
  const rpc = { chainId: async () => "31337", blockNumber: async () => 0, balanceWei: async () => "0" };
  instance = buildApp({ db, rpc, config: loadConfig({ WS_POLL_MS: "100", SEARCH_RATE_LIMIT_PER_MIN: "3", ...env }) });
  return instance;
}

async function visitor(url: string) {
  const socket = new WebSocket(url);
  const seen: WsMessage[] = [];
  socket.on("message", (raw) => seen.push(JSON.parse(String(raw)) as WsMessage));
  await vi.waitFor(() => expect(seen[0]?.type).toBe("hello"));
  return { socket, blocks: () => seen.flatMap((m) => (m.type === "newBlock" ? [m.block.number] : [])) };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("direct après une pause", () => {
  it("n'envoie pas l'historique au premier visiteur qui revient", async () => {
    const { chain, db } = fakeChain(10);
    const { app } = build(db);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;

    const first = await visitor(url);
    first.socket.close();
    await wait(150);
    chain.head = 3610;
    chain.queries = 0;
    const second = await visitor(url);
    await wait(350);
    expect(second.blocks()).toEqual([]);
    expect(chain.queries).toBeLessThan(10);

    chain.head = 3611;
    await vi.waitFor(() => expect(second.blocks()).toEqual([3611]));
    second.socket.close();
  });

  it("borne les annonces quand l'indexeur rattrape beaucoup de blocs", async () => {
    const { chain, db } = fakeChain(10);
    const { app } = build(db);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { socket, blocks } = await visitor(`ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`);
    await wait(150);
    chain.head = 5000;
    await vi.waitFor(() => expect(blocks().at(-1)).toBe(5000));
    expect(blocks()).toHaveLength(20);
    socket.close();
  });
});

describe("limite de recherche", () => {
  const search = (app: ApiInstance["app"], forwarded: string, remoteAddress = "203.0.113.1") =>
    app.inject({ url: "/api/search?q=1", remoteAddress, headers: { "x-forwarded-for": forwarded } }).then((r) => r.statusCode === 429);

  it("ignore un X-Forwarded-For inventé", async () => {
    const { app } = build(fakeChain(1).db);
    const refused = [];
    for (let k = 0; k < 6; k += 1) refused.push(await search(app, `10.0.0.${k}`));
    expect(refused).toEqual([false, false, false, true, true, true]);
    expect(await search(app, "10.0.0.1", "203.0.113.2")).toBe(false);
  });

  it("derrière un proxy déclaré, compte la vraie adresse et non celle que le visiteur ajoute", async () => {
    const { app } = build(fakeChain(1).db, { TRUST_PROXY: "203.0.113.1" });
    const refused = [];
    for (let k = 0; k < 4; k += 1) refused.push(await search(app, `10.0.0.${k}, 198.51.100.7`));
    expect(refused).toEqual([false, false, false, true]);
    expect(await search(app, "198.51.100.8")).toBe(false);
  });

  it("autorise à nouveau après une minute", async () => {
    const { app } = build(fakeChain(1).db);
    for (let k = 0; k < 4; k += 1) await search(app, "x");
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
    expect(await search(app, "x")).toBe(false);
  });

  it("refuse TRUST_PROXY=true, qui rouvrirait la faille", () => {
    expect(() => loadConfig({ TRUST_PROXY: "true" })).toThrow();
    expect(() => loadConfig({ TRUST_PROXY: "1" })).toThrow();
    expect(loadConfig({}).trustProxy).toBe(false);
    expect(loadConfig({ TRUST_PROXY: "10.0.0.1, 10.0.0.2" }).trustProxy).toEqual(["10.0.0.1", "10.0.0.2"]);
  });
});
