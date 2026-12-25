import { describe, expect, it } from "vitest";
import type { StatusResponse } from "@unhash/shared";
import { formatAgo, formatEth, humanName, roundEth } from "./format";
import { dictionaries } from "./i18n";
import { freshness, kindOf, sentenceFor } from "./story";

const SHOP = `0x${"c1".repeat(20)}` as const;
const BOB = `0x${"b0".repeat(20)}` as const;
const names = new Map([[SHOP, "Item shop"]]);
const ok = "success" as const;
const failed = "reverted" as const;

describe("a transaction's sentence", () => {
  it("fits what happened", () => {
    expect(sentenceFor({ to: BOB, valueWei: "5", status: ok }, names)).toBe("move");
    expect(sentenceFor({ to: BOB, valueWei: "0", status: ok }, names)).toBe("call");
    expect(sentenceFor({ to: SHOP, valueWei: "0", status: ok }, names)).toBe("use");
    expect(sentenceFor({ to: SHOP, valueWei: "5", status: ok }, names)).toBe("pay");
    expect(sentenceFor({ to: null, valueWei: "0", status: ok }, names)).toBe("create");
  });

  it("never says that a failed transaction did something", () => {
    for (const to of [BOB, SHOP, null]) {
      for (const valueWei of ["0", "5"]) {
        const tx = { to, valueWei, status: failed };
        expect(kindOf(tx, names)).toBe("fail");
        expect(dictionaries.en.tell[sentenceFor(tx, names)]).toMatch(/tried to .*failed/);
        expect(dictionaries.fr.tell[sentenceFor(tx, names)]).toMatch(/a voulu .*sans succès/);
      }
    }
  });

  it("has the same places to fill in both languages", () => {
    const places = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(dictionaries.en.tell) as (keyof typeof dictionaries.en.tell)[]) {
      expect(places(dictionaries.fr.tell[key])).toEqual(places(dictionaries.en.tell[key]));
    }
  });
});

describe("how recent the data is", () => {
  const now = Date.parse("2026-06-01T12:00:00Z");
  const status = (change: Partial<StatusResponse> = {}): StatusResponse => ({
    chain: { chainId: "31337", networkName: "Anvil" },
    coverage: { from: 0, to: 9 },
    indexedHead: 9,
    observedHead: 9,
    lag: 0,
    lastSyncAt: "2026-06-01T11:59:58Z",
    lastFinalizedNumber: 0,
    ...change,
  });
  const say = (s: StatusResponse | undefined, connection: "open" | "offline" = "open") =>
    freshness(connection, s, dictionaries.en, "en", now).text;

  it("says up to date only when the indexer checked recently and nothing is missing", () => {
    expect(say(status())).toBe("Up to date");
    expect(say(status({ lag: 3 }))).toBe("Catching up, 3 blocks behind");
    expect(say(status({ lastSyncAt: "2026-06-01T10:00:00Z" }))).toBe("Stopped updating: last checked 2 hours ago");
    expect(say(status({ lastSyncAt: null }))).toBe("Waiting for the first block");
    expect(say(status(), "offline")).toBe("Not connected, trying again");
  });

  it("never presents the sample data as recent", () => {
    expect(say(status({ chain: { chainId: "31337", networkName: "Sample data" } }))).toBe("Sample data");
  });
});

describe("amounts, dates and names", () => {
  it("rounds in sentences and stays exact elsewhere", () => {
    expect(roundEth("123456789000000000", "en")).toBe("0.1235 ETH");
    expect(roundEth("1", "en")).toBe("less than 0.000000001 ETH");
    expect(roundEth("0", "en")).toBe("0 ETH");
    expect(roundEth("1234567000000000000000", "en")).toBe("1,235 ETH");
    expect(formatEth("123456789000000001", "en")).toBe("0.123456789000000001 ETH");
    expect(formatEth("1500000000000000000", "fr")).toBe("1,5 ETH");
  });

  it("reads naturally", () => {
    expect(humanName("ItemCreated")).toBe("Item created");
    expect(formatAgo("2026-06-01T11:55:00Z", "en", Date.parse("2026-06-01T12:00:00Z"))).toBe("5 minutes ago");
  });
});
