import {
  isBytes,
  normalizeAddress,
  normalizeHash,
} from "@unhash/shared";
import type { Address, Decimal, Hex, TxStatus } from "@unhash/shared";
import { NormalizationError } from "./errors.js";
import type {
  ChainBlock,
  ChainLog,
  ChainReceipt,
  ChainTransaction,
  NormalizedBlock,
  NormalizedLog,
  NormalizedTransaction,
} from "./types.js";

const MAX_BIGINT = 9223372036854775807n;
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_DATE_SECONDS = 253402300799n;
const MAX_INT4 = 2147483647;

const TX_TYPE_NAMES: Record<string, number> = {
  legacy: 0,
  eip2930: 1,
  eip1559: 2,
  eip4844: 3,
  eip7702: 4,
};

function fail(message: string): never {
  throw new NormalizationError(message);
}

function hash(value: string, field: string): Hex {
  const normalized = normalizeHash(value);
  if (!normalized) fail(`${field} is not a 32-byte hash`);
  return normalized;
}

function address(value: string, field: string): Address {
  const normalized = normalizeAddress(value);
  if (!normalized) fail(`${field} is not a 20-byte address`);
  return normalized;
}

function bytes(value: string, field: string): Hex {
  if (!isBytes(value)) fail(`${field} is not hexadecimal bytes`);
  return value.toLowerCase() as Hex;
}

function quantity(value: bigint, field: string): Decimal {
  if (value < 0n || value > MAX_UINT256) fail(`${field} is out of uint256 range`);
  return value.toString() as Decimal;
}

function optionalQuantity(value: bigint | null | undefined, field: string): Decimal | null {
  return value === null || value === undefined ? null : quantity(value, field);
}

function boundedInt(value: number, field: string, max = MAX_INT4): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    fail(`${field} is not a valid whole number`);
  }
  return value;
}

function normalizeTimestamp(value: bigint): Date {
  if (value < 0n || value > MAX_DATE_SECONDS) fail("block timestamp out of range");
  return new Date(Number(value) * 1000);
}

function normalizeTxType(tx: ChainTransaction): number | null {
  if (tx.typeHex !== undefined && tx.typeHex !== null) {
    if (!/^0x[0-9a-fA-F]{1,2}$/.test(tx.typeHex)) fail("invalid transaction typeHex");
    const parsed = Number.parseInt(tx.typeHex, 16);
    if (parsed > 32767) fail("transaction type out of range");
    return parsed;
  }
  if (typeof tx.type === "string") {
    const mapped = TX_TYPE_NAMES[tx.type];
    if (mapped !== undefined) return mapped;
  }
  return null;
}

function normalizeStatus(status: string): TxStatus {
  if (status === "success" || status === "reverted") return status;
  return fail("unknown receipt status");
}

function normalizeLog(
  log: ChainLog,
  blockNumber: bigint,
  blockHash: Hex,
  txHash: Hex,
  txIndex: number,
): NormalizedLog | null {
  // Le schéma impose au moins un topic : les LOG0 anonymes ne sont pas indexés.
  if (log.topics.length === 0) return null;
  // Un log marqué removed appartient à une branche abandonnée.
  if (log.removed === true) return null;

  if (log.blockNumber !== undefined && log.blockNumber !== null && log.blockNumber !== blockNumber) {
    fail("log.blockNumber does not match the block");
  }
  if (log.blockHash !== undefined && log.blockHash !== null) {
    if (hash(log.blockHash, "log.blockHash") !== blockHash) fail("log.blockHash does not match the block");
  }
  if (log.transactionHash !== undefined && log.transactionHash !== null) {
    if (hash(log.transactionHash, "log.transactionHash") !== txHash) fail("log.transactionHash does not match the transaction");
  }
  if (log.transactionIndex !== undefined && log.transactionIndex !== null) {
    if (log.transactionIndex !== txIndex) fail("log.transactionIndex does not match the transaction");
  }
  if (log.logIndex === null || typeof log.logIndex === "bigint") {
    return fail("missing or invalid logIndex");
  }
  const logIndex = boundedInt(log.logIndex, "log.logIndex");
  const topics = log.topics.map((topic, index) => hash(topic, `log.topics[${index}]`));

  return {
    blockNumber,
    blockHash,
    logIndex,
    txHash,
    txIndex,
    address: address(log.address, "log.address"),
    topics,
    data: bytes(log.data, "log.data"),
  };
}

interface ReceiptContext {
  receipt: ChainReceipt;
  txHash: Hex;
  txIndex: number;
}

/**
 * Transforme un bloc et ses receipts en lignes normalisées pour PostgreSQL.
 * Pure et déterministe : toute incohérence lève `NormalizationError`.
 */
export function normalizeBlock(
  block: ChainBlock,
  receipts: readonly ChainReceipt[],
): NormalizedBlock {
  if (block.number === null) fail("block without a number");
  if (block.hash === null) fail("bloc sans hash");
  const number = block.number;
  if (number < 0n || number > MAX_BIGINT) fail("block number out of range");
  const blockHash = hash(block.hash, "block.hash");
  const parentHash = hash(block.parentHash, "block.parentHash");
  const timestamp = normalizeTimestamp(block.timestamp);

  const gasLimit = block.gasLimit;
  const gasUsed = block.gasUsed;
  if (gasLimit < 0n || gasUsed < 0n) fail("negative block gas");
  if (gasUsed > gasLimit) fail("block gasUsed is above gasLimit");

  const receiptByHash = new Map<string, ReceiptContext>();
  for (const receipt of receipts) {
    const txHash = hash(receipt.transactionHash, "receipt.transactionHash");
    if (receiptByHash.has(txHash)) fail(`receipt en double pour ${txHash}`);
    if (receipt.blockNumber !== undefined && receipt.blockNumber !== null) {
      if (receipt.blockNumber !== number) fail("receipt.blockNumber does not match the block");
    }
    if (receipt.blockHash !== undefined && receipt.blockHash !== null) {
      if (hash(receipt.blockHash, "receipt.blockHash") !== blockHash) {
        fail("receipt.blockHash does not match the block");
      }
    }
    const txIndex = boundedInt(receipt.transactionIndex, "receipt.transactionIndex");
    receiptByHash.set(txHash, { receipt, txHash, txIndex });
  }

  if (receipts.length !== block.transactions.length) {
    fail("the number of receipts does not match the number of transactions");
  }

  const transactions: NormalizedTransaction[] = [];
  const logs: NormalizedLog[] = [];
  const seenLogIndexes = new Set<number>();
  const seenTxHashes = new Set<string>();

  block.transactions.forEach((tx, position) => {
    if (position > MAX_INT4) fail("too many transactions in the block");
    const txHash = hash(tx.hash, "transaction.hash");
    if (seenTxHashes.has(txHash)) fail(`duplicate transaction in the block: ${txHash}`);
    seenTxHashes.add(txHash);

    const txIndex = boundedInt(tx.transactionIndex, "transaction.transactionIndex");
    if (txIndex !== position) fail("transactionIndex does not match its position in the block");
    const context = receiptByHash.get(txHash);
    if (!context) fail(`missing receipt for transaction ${txHash}`);
    const { receipt } = context;
    if (receipt.transactionIndex !== txIndex) fail("receipt.transactionIndex does not match the transaction");

    const to = tx.to === null ? null : address(tx.to, "transaction.to");
    const contractAddress =
      receipt.contractAddress === undefined || receipt.contractAddress === null
        ? null
        : address(receipt.contractAddress, "receipt.contractAddress");
    if ((to === null) !== (contractAddress !== null)) {
      fail("contract creation: transaction.to and receipt.contractAddress disagree");
    }

    const maxFeePerGas = optionalQuantity(tx.maxFeePerGas, "transaction.maxFeePerGas");
    const maxPriorityFeePerGas = optionalQuantity(
      tx.maxPriorityFeePerGas,
      "transaction.maxPriorityFeePerGas",
    );

    transactions.push({
      hash: txHash,
      blockNumber: number,
      blockHash,
      txIndex,
      from: address(tx.from, "transaction.from"),
      to,
      valueWei: quantity(tx.value, "transaction.value"),
      nonce: quantity(BigInt(tx.nonce), "transaction.nonce"),
      type: normalizeTxType(tx),
      gasLimit: quantity(tx.gas, "transaction.gas"),
      maxFeePerGas,
      maxPriorityFeePerGas,
      gasUsed: quantity(receipt.gasUsed, "receipt.gasUsed"),
      effectiveGasPrice: quantity(receipt.effectiveGasPrice, "receipt.effectiveGasPrice"),
      blobGasUsed: optionalQuantity(receipt.blobGasUsed, "receipt.blobGasUsed"),
      blobGasPrice: optionalQuantity(receipt.blobGasPrice, "receipt.blobGasPrice"),
      status: normalizeStatus(receipt.status),
      contractAddress,
      input: bytes(tx.input, "transaction.input"),
    });

    for (const rawLog of receipt.logs) {
      const normalized = normalizeLog(rawLog, number, blockHash, txHash, txIndex);
      if (!normalized) continue;
      if (seenLogIndexes.has(normalized.logIndex)) {
        fail(`duplicate logIndex in the block: ${normalized.logIndex}`);
      }
      seenLogIndexes.add(normalized.logIndex);
      logs.push(normalized);
    }
  });

  return {
    number,
    hash: blockHash,
    parentHash,
    timestamp,
    miner: block.miner === null || block.miner === undefined ? null : address(block.miner, "block.miner"),
    gasLimit: quantity(gasLimit, "block.gasLimit"),
    gasUsed: quantity(gasUsed, "block.gasUsed"),
    baseFeePerGas: optionalQuantity(block.baseFeePerGas, "block.baseFeePerGas"),
    transactionCount: transactions.length,
    transactions,
    logs,
  };
}
