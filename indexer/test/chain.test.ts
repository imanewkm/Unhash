import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Hex } from "@unhash/shared";
import { ViemChainSource } from "../src/chain.js";
import { normalizeBlock } from "../src/rows.js";

const hashOf = (char: string): Hex => `0x${char.repeat(64)}` as Hex;
const addressOf = (char: string): Hex => `0x${char.repeat(40)}` as Hex;
const upper = (value: string): string => `0x${value.slice(2).toUpperCase()}`;

const TX_HASH = hashOf("a");
const BLOCK_HASH = hashOf("c");
const PARENT_HASH = hashOf("d");
const MINER = addressOf("1");
const FROM = addressOf("2");
const TO = addressOf("3");
const TOPIC = hashOf("e");

const RPC_BLOCK = {
  number: "0x1",
  hash: BLOCK_HASH,
  parentHash: PARENT_HASH,
  timestamp: "0x65f00000",
  miner: upper(MINER),
  gasLimit: "0x1c9c380",
  gasUsed: "0x5208",
  baseFeePerGas: "0x3b9aca00",
  transactions: [
    {
      hash: TX_HASH,
      from: upper(FROM),
      to: upper(TO),
      value: "0xde0b6b3a7640000",
      nonce: "0x0",
      gas: "0x5208",
      maxFeePerGas: "0x77359400",
      maxPriorityFeePerGas: "0x3b9aca00",
      input: "0x",
      transactionIndex: "0x0",
      type: "0x2",
      blockHash: BLOCK_HASH,
      blockNumber: "0x1",
    },
  ],
};

const RPC_RECEIPT = {
  transactionHash: TX_HASH,
  transactionIndex: "0x0",
  blockHash: BLOCK_HASH,
  blockNumber: "0x1",
  from: FROM,
  to: TO,
  cumulativeGasUsed: "0x5208",
  gasUsed: "0x5208",
  effectiveGasPrice: "0x3b9aca00",
  contractAddress: null,
  logs: [
    {
      address: upper(TO),
      topics: [upper(TOPIC)],
      data: "0xABCD",
      blockNumber: "0x1",
      blockHash: BLOCK_HASH,
      logIndex: "0x0",
      transactionHash: TX_HASH,
      transactionIndex: "0x0",
    },
  ],
  status: "0x1",
  type: "0x2",
};

type JsonRpcRequest = {
  id: number | string | null;
  method: string;
  params?: unknown[];
};

type Handler = (request: JsonRpcRequest, response: ServerResponse) => void;

async function startRpc(handler: Handler): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
    });
    request.on("end", () => {
      const parsed = JSON.parse(raw) as JsonRpcRequest;
      handler(parsed, response);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

function sendResult(response: ServerResponse, id: JsonRpcRequest["id"], result: unknown): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
}

let rpc: { close: () => Promise<void> } | undefined;

afterEach(async () => {
  await rpc?.close();
  rpc = undefined;
});

function makeSource(url: string, rpcMaxRetries = 2): ViemChainSource {
  return new ViemChainSource({
    rpcUrl: url,
    rpcTimeoutMs: 2000,
    rpcMaxRetries,
    pollIntervalMs: 100,
    retry: {
      baseDelayMs: 1,
      maxDelayMs: 2,
      sleep: async () => {},
      onRetry: () => {},
    },
  });
}

describe("ViemChainSource", () => {
  it("convertit les réponses JSON-RPC et normalise un bloc réel au format viem", async () => {
    const methods: string[] = [];
    const started = await startRpc((request, response) => {
      methods.push(request.method);
      if (request.method === "eth_chainId") {
        sendResult(response, request.id, "0x7a69");
      } else if (request.method === "eth_blockNumber") {
        sendResult(response, request.id, "0x2a");
      } else if (request.method === "eth_getBlockByNumber") {
        const includeTransactions = request.params?.[1] === true;
        sendResult(response, request.id, {
          ...RPC_BLOCK,
          transactions: includeTransactions ? RPC_BLOCK.transactions : [TX_HASH],
        });
      } else if (request.method === "eth_getBlockReceipts") {
        sendResult(response, request.id, [RPC_RECEIPT]);
      } else {
        response.writeHead(400);
        response.end("unexpected method");
      }
    });
    rpc = started;
    const source = makeSource(started.url);
    const events = { blocks: 0n };

    expect(await source.getChainId()).toBe(31337n);
    expect(await source.getBlockNumber()).toBe(42n);
    expect(await source.getBlockHeader(1n)).toEqual({
      number: 1n,
      hash: BLOCK_HASH,
      parentHash: PARENT_HASH,
    });

    const fetched = await source.getBlockWithReceipts(1n);
    expect(fetched).not.toBeNull();
    expect(fetched).not.toBeUndefined();
    if (!fetched) throw new Error("bloc attendu");
    const normalized = normalizeBlock(fetched.block, fetched.receipts);

    expect(normalized).toMatchObject({
      number: 1n,
      hash: BLOCK_HASH,
      parentHash: PARENT_HASH,
      miner: MINER,
      gasLimit: "30000000",
      gasUsed: "21000",
      baseFeePerGas: "1000000000",
    });
    expect(normalized.transactions).toHaveLength(1);
    expect(normalized.transactions[0]).toMatchObject({
      hash: TX_HASH,
      from: FROM,
      to: TO,
      valueWei: "1000000000000000000",
      nonce: "0",
      type: 2,
      gasLimit: "21000",
      maxFeePerGas: "2000000000",
      maxPriorityFeePerGas: "1000000000",
      gasUsed: "21000",
      status: "success",
      effectiveGasPrice: "1000000000",
    });
    expect(normalized.logs).toEqual([
      {
        blockNumber: 1n,
        blockHash: BLOCK_HASH,
        logIndex: 0,
        txHash: TX_HASH,
        txIndex: 0,
        address: TO,
        topics: [TOPIC],
        data: "0xabcd",
      },
    ]);
    expect(events.blocks).toBe(0n);
    expect(methods.filter((method) => method === "eth_getBlockByNumber")).toHaveLength(2);
  });

  it("retourne null pour un bloc inconnu sans retenter", async () => {
    let calls = 0;
    const started = await startRpc((request, response) => {
      if (request.method === "eth_getBlockByNumber") {
        calls += 1;
        sendResult(response, request.id, null);
        return;
      }
      if (request.method === "eth_getBlockReceipts") {
        calls += 1;
        sendResult(response, request.id, null);
        return;
      }
      response.writeHead(500);
      response.end();
    });
    rpc = started;
    const source = makeSource(started.url, 4);

    expect(await source.getBlockWithReceipts(99n)).toBeNull();
    expect(calls).toBe(1);
  });

  it("retente une erreur HTTP transitoire puis réussit", async () => {
    let calls = 0;
    const started = await startRpc((request, response) => {
      calls += 1;
      if (calls === 1) {
        response.writeHead(503, { "content-type": "text/plain" });
        response.end("indisponible");
        return;
      }
      if (request.method === "eth_blockNumber") {
        sendResult(response, request.id, "0x2a");
        return;
      }
      response.writeHead(500);
      response.end();
    });
    rpc = started;
    const source = makeSource(started.url, 2);

    expect(await source.getBlockNumber()).toBe(42n);
    expect(calls).toBe(2);
  });

  it("ne retente pas une erreur HTTP 400", async () => {
    let calls = 0;
    const started = await startRpc((_request, response) => {
      calls += 1;
      response.writeHead(400, { "content-type": "text/plain" });
      response.end("bad request");
    });
    rpc = started;
    const source = makeSource(started.url, 4);

    await expect(source.getBlockNumber()).rejects.toThrow();
    expect(calls).toBe(1);
  });
});
