import { describe, expect, it } from "vitest";
import type { Hex } from "@unhash/shared";
import { NormalizationError } from "../src/errors.js";
import { normalizeBlock } from "../src/rows.js";
import type { ChainBlock, ChainReceipt, ChainTransaction } from "../src/types.js";

const hashOf = (char: string): Hex => `0x${char.repeat(64)}` as Hex;
const addressOf = (char: string): Hex => `0x${char.repeat(40)}` as Hex;
const upper = (value: Hex): Hex => `0x${value.slice(2).toUpperCase()}` as Hex;

const TX_HASH = hashOf("a");
const TX_HASH_2 = hashOf("b");
const BLOCK_HASH = hashOf("c");
const PARENT_HASH = hashOf("d");
const MINER = addressOf("1");
const FROM = addressOf("2");
const TO = addressOf("3");
const CREATED = addressOf("4");
const TOPIC_A = hashOf("e");
const TOPIC_B = hashOf("f");

function makeTx(overrides: Partial<ChainTransaction> = {}): ChainTransaction {
  return {
    hash: TX_HASH,
    from: FROM,
    to: TO,
    value: 1_000n,
    nonce: 7,
    gas: 100_000n,
    type: "eip1559",
    typeHex: "0x2",
    maxFeePerGas: 2_000_000_000n,
    maxPriorityFeePerGas: 1_000_000_000n,
    input: "0x",
    transactionIndex: 0,
    ...overrides,
  };
}

function makeReceipt(overrides: Partial<ChainReceipt> = {}): ChainReceipt {
  return {
    transactionHash: TX_HASH,
    transactionIndex: 0,
    status: "success",
    gasUsed: 21_000n,
    effectiveGasPrice: 1_500_000_000n,
    contractAddress: null,
    logs: [],
    ...overrides,
  };
}

function makeBlock(overrides: Partial<ChainBlock> = {}): ChainBlock {
  return {
    number: 12n,
    hash: BLOCK_HASH,
    parentHash: PARENT_HASH,
    timestamp: 1_710_223_360n,
    miner: MINER,
    gasLimit: 30_000_000n,
    gasUsed: 21_000n,
    baseFeePerGas: 1_000_000_000n,
    transactions: [makeTx()],
    ...overrides,
  };
}

describe("normalizeBlock", () => {
  it("normalise adresses, hash, quantités, logs et création de contrat", () => {
    const block = makeBlock({
      hash: upper(BLOCK_HASH),
      parentHash: upper(PARENT_HASH),
      miner: upper(MINER),
      transactions: [
        makeTx({
          hash: upper(TX_HASH),
          from: upper(FROM),
          to: upper(TO),
          input: "0xAABB" as Hex,
          transactionIndex: 0,
        }),
        makeTx({
          hash: TX_HASH_2,
          to: null,
          gas: 500_000n,
          maxFeePerGas: 3n,
          maxPriorityFeePerGas: 2n,
          type: "legacy",
          typeHex: "0x0",
          transactionIndex: 1,
        }),
      ],
    });
    const receipts: ChainReceipt[] = [
      makeReceipt({
        transactionHash: TX_HASH,
        transactionIndex: 0,
        logs: [
          {
            address: upper(TO),
            blockNumber: 12n,
            blockHash: BLOCK_HASH,
            logIndex: 0,
            transactionHash: TX_HASH,
            transactionIndex: 0,
            topics: [upper(TOPIC_A), TOPIC_B],
            data: "0xABCD" as Hex,
          },
          {
            address: TO,
            blockNumber: 12n,
            blockHash: BLOCK_HASH,
            logIndex: 1,
            transactionHash: TX_HASH,
            topics: [TOPIC_A],
            data: "0x",
            removed: true,
          },
          {
            address: TO,
            blockNumber: 12n,
            blockHash: BLOCK_HASH,
            logIndex: 2,
            transactionHash: TX_HASH,
            topics: [],
            data: "0x",
          },
        ],
      }),
      makeReceipt({
        transactionHash: TX_HASH_2,
        transactionIndex: 1,
        status: "reverted",
        gasUsed: 50_000n,
        effectiveGasPrice: 2n,
        contractAddress: upper(CREATED),
        blobGasUsed: 131_072n,
        blobGasPrice: 4n,
      }),
    ];

    const normalized = normalizeBlock(block, receipts);

    expect(normalized).toMatchObject({
      number: 12n,
      hash: BLOCK_HASH,
      parentHash: PARENT_HASH,
      timestamp: new Date(1_710_223_360_000),
      miner: MINER,
      gasLimit: "30000000",
      gasUsed: "21000",
      baseFeePerGas: "1000000000",
      transactionCount: 1 + 1,
    });

    expect(normalized.transactions[0]).toMatchObject({
      hash: TX_HASH,
      txIndex: 0,
      from: FROM,
      to: TO,
      valueWei: "1000",
      nonce: "7",
      type: 2,
      gasLimit: "100000",
      maxFeePerGas: "2000000000",
      maxPriorityFeePerGas: "1000000000",
      gasUsed: "21000",
      effectiveGasPrice: "1500000000",
      blobGasUsed: null,
      blobGasPrice: null,
      status: "success",
      contractAddress: null,
      input: "0xaabb",
    });
    expect(normalized.transactions[1]).toMatchObject({
      hash: TX_HASH_2,
      txIndex: 1,
      to: null,
      type: 0,
      gasUsed: "50000",
      blobGasUsed: "131072",
      blobGasPrice: "4",
      status: "reverted",
      contractAddress: CREATED,
    });
    expect(normalized.logs).toEqual([
      {
        blockNumber: 12n,
        blockHash: BLOCK_HASH,
        logIndex: 0,
        txHash: TX_HASH,
        txIndex: 0,
        address: TO,
        topics: [TOPIC_A, TOPIC_B],
        data: "0xabcd",
      },
    ]);
  });

  it("accepte un bloc vide et les champs optionnels absents", () => {
    const normalized = normalizeBlock(
      makeBlock({
        miner: null,
        baseFeePerGas: undefined,
        gasUsed: 0n,
        transactions: [],
      }),
      [],
    );
    expect(normalized).toMatchObject({
      miner: null,
      baseFeePerGas: null,
      transactionCount: 0,
      transactions: [],
      logs: [],
    });
  });

  it("déduit le type depuis le libellé viem quand typeHex manque", () => {
    const tx = makeTx({ typeHex: null, type: "eip7702" });
    const normalized = normalizeBlock(
      makeBlock({ transactions: [tx] }),
      [makeReceipt({ transactionHash: tx.hash })],
    );
    expect(normalized.transactions[0]?.type).toBe(4);
  });

  it("refuse les blocs sans numéro ou sans hash", () => {
    expect(() => normalizeBlock(makeBlock({ number: null }), [makeReceipt()])).toThrow(
      NormalizationError,
    );
    expect(() => normalizeBlock(makeBlock({ hash: null }), [makeReceipt()])).toThrow(
      NormalizationError,
    );
  });

  it("refuse un gasUsed supérieur au gasLimit", () => {
    expect(() =>
      normalizeBlock(makeBlock({ gasUsed: 30_000_001n }), [makeReceipt()]),
    ).toThrow(/gasUsed/);
  });

  it("refuse un receipt manquant ou en trop", () => {
    expect(() => normalizeBlock(makeBlock(), [])).toThrow(/receipts/);
    expect(() => normalizeBlock(makeBlock(), [makeReceipt(), makeReceipt({ transactionHash: TX_HASH_2 })])).toThrow(
      /receipts/,
    );
    expect(() => normalizeBlock(makeBlock(), [makeReceipt({ transactionHash: TX_HASH_2 })])).toThrow(
      /missing receipt/,
    );
  });

  it("refuse un receipt d'un autre bloc", () => {
    expect(() =>
      normalizeBlock(makeBlock(), [makeReceipt({ blockHash: PARENT_HASH })]),
    ).toThrow(/receipt.blockHash/);
    expect(() =>
      normalizeBlock(makeBlock(), [makeReceipt({ blockNumber: 11n })]),
    ).toThrow(/receipt.blockNumber/);
  });

  it("refuse les statuts inconnus et les créations de contrat incohérentes", () => {
    expect(() =>
      normalizeBlock(makeBlock(), [makeReceipt({ status: "pending" })]),
    ).toThrow(/receipt status/);
    expect(() =>
      normalizeBlock(makeBlock({ transactions: [makeTx({ to: null })] }), [makeReceipt()]),
    ).toThrow(/contract creation/);
    expect(() =>
      normalizeBlock(makeBlock(), [makeReceipt({ contractAddress: CREATED })]),
    ).toThrow(/contract creation/);
  });

  it("refuse transactionIndex et logIndex incohérents ou dupliqués", () => {
    expect(() =>
      normalizeBlock(makeBlock({ transactions: [makeTx({ transactionIndex: 1 })] }), [makeReceipt()]),
    ).toThrow(/transactionIndex/);
    expect(() =>
      normalizeBlock(
        makeBlock(),
        [makeReceipt({ transactionIndex: 1 })],
      ),
    ).toThrow(/receipt.transactionIndex/);

    const log = {
      address: TO,
      logIndex: 3,
      topics: [TOPIC_A],
      data: "0x" as Hex,
    };
    expect(() =>
      normalizeBlock(makeBlock(), [makeReceipt({ logs: [log, log] })]),
    ).toThrow(/duplicate logIndex/);

    expect(() =>
      normalizeBlock(makeBlock(), [
        makeReceipt({
          logs: [{ ...log, transactionHash: TX_HASH_2 }],
        }),
      ]),
    ).toThrow(/log.transactionHash/);
  });

  it("accepte les quantités uint256 au-delà de 2^63 et refuse au-delà de uint256", () => {
    const tenEth = 10n * 10n ** 18n;
    const maxUint256 = (1n << 256n) - 1n;
    const normalized = normalizeBlock(
      makeBlock({ transactions: [makeTx({ value: tenEth, gas: maxUint256 })] }),
      [makeReceipt()],
    );
    expect(normalized.transactions[0]?.valueWei).toBe(tenEth.toString());
    expect(normalized.transactions[0]?.gasLimit).toBe(maxUint256.toString());

    expect(() =>
      normalizeBlock(makeBlock({ transactions: [makeTx({ value: 1n << 256n })] }), [makeReceipt()]),
    ).toThrow(/uint256/);
  });

  it("refuse les topics non conformes", () => {
    const badLog = {
      address: TO,
      logIndex: 0,
      topics: ["0x1234" as Hex],
      data: "0x" as Hex,
    };
    expect(() =>
      normalizeBlock(makeBlock(), [makeReceipt({ logs: [badLog] })]),
    ).toThrow(/topics/);
  });
});
