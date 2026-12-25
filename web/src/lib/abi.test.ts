import { encodeAbiParameters, encodeEventTopics, getAddress, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import type { ContractInfo, RawLog } from "@unhash/shared";
import { buildAbiIndex, decodeLog, eventValues } from "./abi";

const ITEMS = `0x${"c1".repeat(20)}` as Hex;
const ALICE = getAddress(`0xa1${"a1".repeat(19)}`);

const EVENT_ITEM_CREATED = {
  type: "event",
  name: "ItemCreated",
  inputs: [
    { name: "id", type: "uint256", indexed: true },
    { name: "owner", type: "address", indexed: true },
    { name: "name", type: "string", indexed: false },
    { name: "price", type: "uint256", indexed: false },
  ],
} as const;

function contract(address: Hex, abi: unknown[]): ContractInfo {
  return { address, name: "ExplorerDemo", abi, fromBlock: 1, toBlock: null, updatedAt: "2026-01-01T00:00:00.000Z" };
}

function logFor(address: Hex, topics: Hex[], data: Hex): RawLog {
  return {
    blockNumber: 2,
    blockHash: `0x${"d1".repeat(32)}` as Hex,
    logIndex: 0,
    txHash: `0x${"e1".repeat(32)}` as Hex,
    txIndex: 0,
    address,
    topics,
    data,
  };
}

describe("decodeLog", () => {
  const abis = buildAbiIndex([contract(ITEMS, [EVENT_ITEM_CREATED]), contract(`0x${"c2".repeat(20)}` as Hex, [])]);

  it("reads a known event of the contract that sent it", () => {
    const topics = encodeEventTopics({
      abi: [EVENT_ITEM_CREATED],
      eventName: "ItemCreated",
      args: { id: 12n, owner: ALICE },
    }) as Hex[];
    const data = encodeAbiParameters([{ type: "string" }, { type: "uint256" }], ["item-12", 100n]);
    const decoded = decodeLog(logFor(ITEMS, topics, data), abis);
    expect(decoded?.name).toBe("ItemCreated");
    expect(decoded?.args).toEqual({ id: 12n, owner: ALICE, name: "item-12", price: 100n });
    expect(eventValues(decoded!)).toEqual([
      { name: "id", value: "12" },
      { name: "owner", value: ALICE },
      { name: "name", value: "item-12" },
      { name: "price", value: "100" },
    ]);
  });

  it("gives null without an ABI, for an unknown event or invalid data", () => {
    const topics = encodeEventTopics({
      abi: [EVENT_ITEM_CREATED],
      eventName: "ItemCreated",
      args: { id: 1n, owner: ALICE },
    }) as Hex[];
    const data = encodeAbiParameters([{ type: "string" }, { type: "uint256" }], ["x", 1n]);
    expect(decodeLog(logFor(`0x${"c2".repeat(20)}` as Hex, topics, data), abis)).toBeNull();
    expect(decodeLog(logFor(`0x${"ff".repeat(20)}` as Hex, topics, data), abis)).toBeNull();
    expect(decodeLog(logFor(ITEMS, [`0x${"00".repeat(32)}` as Hex], data), abis)).toBeNull();
    expect(decodeLog(logFor(ITEMS, topics, "0x1234"), abis)).toBeNull();
  });
});
