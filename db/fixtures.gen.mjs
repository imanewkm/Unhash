#!/usr/bin/env node
// Writes db/fixtures.sql: 40 sample blocks, always the same, so the website can be
// tried without an indexer.
//
//   node db/fixtures.gen.mjs > db/fixtures.sql
//
// Events are encoded with viem from ExplorerDemo's real ABI, so the website can read them.

import { encodeAbiParameters, encodeEventTopics } from "viem";

const SEED = 0x33;
const CHAIN_ID = 31337;
const NETWORK_NAME = "Sample data";
const COVERAGE_FROM = 0;
const BLOCKS = 40;
const TXS_PER_BLOCK_MAX = 3;

function mulberry32(a) {
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(SEED);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const hex = (n) => {
  let s = "";
  for (let i = 0; i < n; i++) s += Math.floor(rnd() * 16).toString(16);
  return s;
};
const hash = () => "0x" + hex(64);
const addr = () => "0x" + hex(40);
const big = (max) => BigInt(Math.floor(rnd() * Number(max)));

// Three people, two contracts.
const CAROL = "0x" + "ca".repeat(20);
const ALICE = "0x" + "a1".repeat(20);
const BOB = "0x" + "b0".repeat(20);
const CONTRACT_ITEMS = "0x" + "c1".repeat(20);
const CONTRACT_NOTES = "0x" + "c2".repeat(20);
const CONTRACTS = [CONTRACT_ITEMS, CONTRACT_NOTES];

const BASE_TIME = Math.floor(Date.UTC(2026, 0, 15, 9, 0, 0) / 1000);

// ExplorerDemo's events, and a small Notes contract.
const EVENT_ITEM_CREATED = {
  type: "event",
  name: "ItemCreated",
  inputs: [
    { name: "id", type: "uint256", indexed: true },
    { name: "owner", type: "address", indexed: true },
    { name: "name", type: "string", indexed: false },
    { name: "price", type: "uint256", indexed: false },
  ],
};
const EVENT_ITEM_SOLD = {
  type: "event",
  name: "ItemSold",
  inputs: [
    { name: "id", type: "uint256", indexed: true },
    { name: "buyer", type: "address", indexed: true },
    { name: "price", type: "uint256", indexed: false },
  ],
};
const EVENT_NOTE = {
  type: "event",
  name: "Note",
  inputs: [{ name: "message", type: "string", indexed: false }],
};
const ITEMS_ABI = [EVENT_ITEM_CREATED, EVENT_ITEM_SOLD, EVENT_NOTE];
const NOTES_ABI = [EVENT_NOTE];

const blocks = [];
const txs = [];
const logs = [];
let parentHash = "0x" + "00".repeat(32);

for (let n = 0; n < BLOCKS; n++) {
  const blockHash = n === BLOCKS - 1 ? hash() : hash();
  const txCount = n === 0 ? 0 : 1 + Math.floor(rnd() * TXS_PER_BLOCK_MAX);
  const gasLimit = 30000000n;
  let gasUsedTotal = 0n;
  const blockTxs = [];

  for (let i = 0; i < txCount; i++) {
    const isCreate = n === 1 && i === 0;
    const isRevert = (n === 7 && i === 0) || (n === 35 && i === 2);
    const wantsEvent = !isCreate && rnd() < 0.75;
    const drawnGas = isCreate ? 180000n + big(20000n) : 21000n + big(60000n);
    const gasPrice = 1000000000n + big(2000000000n);
    let to = isCreate ? null : wantsEvent ? pick(CONTRACTS) : rnd() < 0.5 ? BOB : CAROL;
    // Notes would fill the chain: every second transaction of a block sends money instead.
    if (to === CONTRACT_NOTES && i === 1) to = CAROL;
    const isEventTx = CONTRACTS.includes(to);
    const gasUsed = isCreate || isEventTx ? drawnGas : 21000n;
    const from = rnd() < 0.5 ? ALICE : BOB;
    const txHash = hash();
    const contractAddress = isCreate ? CONTRACT_ITEMS : null;

    blockTxs.push(txHash);
    const drawnValue = isCreate ? 0n : big(10n ** 18n);
    const tx = {
      hash: txHash,
      blockNumber: n,
      blockHash,
      txIndex: i,
      from,
      to,
      valueWei: isEventTx ? 0n : drawnValue,
      nonce: BigInt(n * 3 + i),
      type: 2,
      gasLimit: gasUsed + 10000n,
      maxFeePerGas: gasPrice + 1000000000n,
      maxPriorityFeePerGas: 1000000000n,
      gasUsed,
      effectiveGasPrice: gasPrice,
      status: isRevert ? "reverted" : "success",
      contractAddress,
      input: isCreate ? "0x608060405234801561001057600080fd5b50" : "0x",
    };
    txs.push(tx);
    gasUsedTotal += gasUsed;

    // A failed transaction leaves no event: the chain undoes everything it did.
    if (!isEventTx || isRevert) continue;

    const emitter = to;
    const kind = emitter === CONTRACT_NOTES ? "Note" : rnd() < 0.5 ? "ItemCreated" : "ItemSold";
    const id = BigInt(n * 10 + i);
    let topics;
    let data;
    if (kind === "ItemCreated") {
      topics = encodeEventTopics({
        abi: [EVENT_ITEM_CREATED],
        eventName: "ItemCreated",
        args: [id, from],
      });
      data = encodeAbiParameters(
        [{ type: "string" }, { type: "uint256" }],
        [`item-${id}`, drawnValue],
      );
    } else if (kind === "ItemSold") {
      topics = encodeEventTopics({
        abi: [EVENT_ITEM_SOLD],
        eventName: "ItemSold",
        args: [id, from],
      });
      // Buying is the only contract action that sends money.
      tx.valueWei = drawnValue;
      data = encodeAbiParameters([{ type: "uint256" }], [drawnValue]);
    } else {
      topics = encodeEventTopics({ abi: [EVENT_NOTE], eventName: "Note" });
      data = encodeAbiParameters([{ type: "string" }], [`note-${id}`]);
    }
    logs.push({
      blockNumber: n,
      blockHash,
      logIndex: logs.filter((l) => l.blockNumber === n).length,
      txHash,
      txIndex: i,
      address: emitter,
      topics,
      data,
    });
  }

  blocks.push({
    number: n,
    hash: blockHash,
    parentHash,
    timestamp: BASE_TIME + n * 12,
    miner: n === 0 ? null : ALICE,
    gasLimit,
    gasUsed: gasUsedTotal,
    baseFeePerGas: 1000000000n + big(500000000n),
    txCount: blockTxs.length,
  });
  parentHash = blockHash;
}

const tip = blocks[blocks.length - 1];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const n = (v) => (v === null || v === undefined ? "NULL" : String(v));
const ts = (sec) => `to_timestamp(${sec})`;
const arr = (xs) => "ARRAY[" + xs.map(q) + "]::text[]";

const out = [];
out.push("-- Generated by db/fixtures.gen.mjs: do not edit by hand.");
out.push("-- 40 sample blocks with two failed transactions. Load after the migrations:");
out.push("--   npm run db:fixtures");
out.push("");
out.push("BEGIN;");
out.push("");
out.push("TRUNCATE logs, transactions, blocks, contract_abis, chain_state;");
out.push("");
out.push(`INSERT INTO chain_state (id, chain_id, network_name, genesis_hash, coverage_from,
  anchor_hash, last_indexed_number, last_indexed_hash, last_finalized_number,
  observed_head, last_sync_at)
VALUES (1, ${CHAIN_ID}, ${q(NETWORK_NAME)}, ${q(blocks[0].hash)}, ${COVERAGE_FROM},
  NULL, ${tip.number}, ${q(tip.hash)}, ${tip.number - 12},
  ${tip.number}, now());`);
out.push("");

out.push("INSERT INTO blocks (number, hash, parent_hash, timestamp, miner, gas_limit, gas_used, base_fee_per_gas, transaction_count) VALUES");
out.push(
  blocks
    .map(
      (b) =>
        `  (${b.number}, ${q(b.hash)}, ${q(b.parentHash)}, ${ts(b.timestamp)}, ${n(b.miner ? q(b.miner) : null)}, ${b.gasLimit}, ${b.gasUsed}, ${b.baseFeePerGas}, ${b.txCount})`,
    )
    .join(",\n") + ";",
);
out.push("");

out.push(`INSERT INTO contract_abis (address, name, abi, from_block) VALUES
  (${q(CONTRACT_ITEMS)}, 'Item shop', ${q(JSON.stringify(ITEMS_ABI))}::jsonb, 1),
  (${q(CONTRACT_NOTES)}, 'Notes', ${q(JSON.stringify(NOTES_ABI))}::jsonb, 2);`);
out.push("");

if (txs.length) {
  out.push(
    "INSERT INTO transactions (hash, block_number, block_hash, tx_index, from_address, to_address, value_wei, nonce, type, gas_limit, max_fee_per_gas, max_priority_fee_per_gas, gas_used, effective_gas_price, status, contract_address, input) VALUES",
  );
  out.push(
    txs
      .map(
        (t) =>
          `  (${q(t.hash)}, ${t.blockNumber}, ${q(t.blockHash)}, ${t.txIndex}, ${q(t.from)}, ${n(t.to ? q(t.to) : null)}, ${t.valueWei}, ${t.nonce}, ${t.type}, ${t.gasLimit}, ${t.maxFeePerGas}, ${t.maxPriorityFeePerGas}, ${t.gasUsed}, ${t.effectiveGasPrice}, ${q(t.status)}, ${n(t.contractAddress ? q(t.contractAddress) : null)}, ${q(t.input)})`,
      )
      .join(",\n") + ";",
  );
  out.push("");
}

if (logs.length) {
  out.push("INSERT INTO logs (block_number, block_hash, log_index, tx_hash, tx_index, address, topics, data) VALUES");
  out.push(
    logs
      .map(
        (l) =>
          `  (${l.blockNumber}, ${q(l.blockHash)}, ${l.logIndex}, ${q(l.txHash)}, ${l.txIndex}, ${q(l.address)}, ${arr(l.topics)}, ${q(l.data)})`,
      )
      .join(",\n") + ";",
  );
  out.push("");
}

out.push("COMMIT;");
out.push("");

process.stdout.write(out.join("\n"));
process.stderr.write(
  `fixtures: ${blocks.length} blocks, ${txs.length} transactions, ${logs.length} logs, ` +
    `2 failed, ${txs.filter((t) => t.contractAddress).length} contract(s) created\n`,
);
