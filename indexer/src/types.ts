import type { Address, Decimal, Hex, TxStatus } from "@unhash/shared";

export interface ChainBlockHeader {
  number: bigint;
  hash: Hex;
  parentHash: Hex;
}

export interface ChainTransaction {
  hash: Hex;
  from: Address;
  to: Address | null;
  value: bigint;
  nonce: number;
  gas: bigint;
  type?: string | null | undefined;
  typeHex?: Hex | null | undefined;
  maxFeePerGas?: bigint | null | undefined;
  maxPriorityFeePerGas?: bigint | null | undefined;
  input: Hex;
  transactionIndex: number;
}

export interface ChainLog {
  address: Address;
  blockNumber?: bigint | null | undefined;
  blockHash?: Hex | null | undefined;
  logIndex: number | bigint | null;
  transactionHash?: Hex | null | undefined;
  transactionIndex?: number | null | undefined;
  topics: readonly Hex[];
  data: Hex;
  removed?: boolean | undefined;
}

export interface ChainReceipt {
  transactionHash: Hex;
  transactionIndex: number;
  status: string;
  gasUsed: bigint;
  effectiveGasPrice: bigint;
  contractAddress?: Address | null | undefined;
  logs: readonly ChainLog[];
  blobGasUsed?: bigint | null | undefined;
  blobGasPrice?: bigint | null | undefined;
  blockNumber?: bigint | null | undefined;
  blockHash?: Hex | null | undefined;
}

export interface ChainBlock {
  number: bigint | null;
  hash: Hex | null;
  parentHash: Hex;
  timestamp: bigint;
  miner: Address | null | undefined;
  gasLimit: bigint;
  gasUsed: bigint;
  baseFeePerGas?: bigint | null | undefined;
  transactions: readonly ChainTransaction[];
}

export interface FetchedBlock {
  block: ChainBlock;
  receipts: readonly ChainReceipt[];
}

/** Accès RPC minimal dont dépend l'indexeur (viem en production, faux en test). */
export interface ChainReader {
  getChainId(): Promise<bigint>;
  getBlockNumber(): Promise<bigint>;
  getBlockHeader(blockNumber: bigint): Promise<ChainBlockHeader | null>;
  getBlockWithReceipts(blockNumber: bigint): Promise<FetchedBlock | null>;
  watchBlocks?(
    onBlockNumber: (blockNumber: bigint) => void,
    onError?: (error: Error) => void,
  ): () => void;
}

export interface NormalizedTransaction {
  hash: Hex;
  blockNumber: bigint;
  blockHash: Hex;
  txIndex: number;
  from: Address;
  to: Address | null;
  valueWei: Decimal;
  nonce: Decimal;
  type: number | null;
  gasLimit: Decimal;
  maxFeePerGas: Decimal | null;
  maxPriorityFeePerGas: Decimal | null;
  gasUsed: Decimal;
  effectiveGasPrice: Decimal;
  blobGasUsed: Decimal | null;
  blobGasPrice: Decimal | null;
  status: TxStatus;
  contractAddress: Address | null;
  input: Hex;
}

export interface NormalizedLog {
  blockNumber: bigint;
  blockHash: Hex;
  logIndex: number;
  txHash: Hex;
  txIndex: number;
  address: Address;
  topics: Hex[];
  data: Hex;
}

export interface NormalizedBlock {
  number: bigint;
  hash: Hex;
  parentHash: Hex;
  timestamp: Date;
  miner: Address | null;
  gasLimit: Decimal;
  gasUsed: Decimal;
  baseFeePerGas: Decimal | null;
  transactionCount: number;
  transactions: NormalizedTransaction[];
  logs: NormalizedLog[];
}

export interface ChainState {
  chainId: bigint;
  networkName: string;
  genesisHash: Hex;
  coverageFrom: bigint;
  anchorHash: Hex | null;
  lastIndexedNumber: bigint | null;
  lastIndexedHash: Hex | null;
  lastFinalizedNumber: bigint | null;
  observedHead: bigint | null;
  lastSyncAt: Date | null;
}

export interface StoredBlock {
  number: bigint;
  hash: Hex;
  parentHash: Hex;
}

export interface ContractAbiRecord {
  address: Address;
  name: string;
  abi: readonly unknown[];
  fromBlock: bigint | null;
}

export interface InitialState {
  chainId: bigint;
  networkName: string;
  genesisHash: Hex;
  coverageFrom: bigint;
  anchorHash: Hex | null;
}

export interface ApplyBlockInput {
  block: NormalizedBlock;
  observedHead: bigint;
  finalizedNumber: bigint | null;
}

/** Mutations dont le sync a besoin ; l'implémentation PostgreSQL est dans db.ts. */
export interface IndexerStore {
  ensureState(initial: InitialState): Promise<{ state: ChainState; created: boolean }>;
  getState(): Promise<ChainState | null>;
  getBlockHeader(blockNumber: bigint): Promise<StoredBlock | null>;
  applyBlock(input: ApplyBlockInput): Promise<void>;
  updateHead(observedHead: bigint, finalizedNumber: bigint | null): Promise<void>;
  rollbackAfter(fork: StoredBlock): Promise<void>;
  resetCoverage(anchorHash: Hex | null, observedHead: bigint | null): Promise<void>;
}
