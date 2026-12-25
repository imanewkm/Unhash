import type { Address, Hex } from "@unhash/shared";
import { describe, expect, it } from "vitest";
import { BlockConflictError, StoreStateError, SyncError } from "../src/errors.js";
import {
  computeFinalizedNumber,
  SyncService,
  type SyncConfig,
} from "../src/sync.js";
import type {
  ApplyBlockInput,
  ChainBlockHeader,
  ChainReader,
  ChainState,
  FetchedBlock,
  IndexerStore,
  InitialState,
  NormalizedBlock,
  StoredBlock,
} from "../src/types.js";

const ZERO_HASH = `0x${"0".repeat(64)}` as Hex;
const FROM = `0x${"a".repeat(40)}` as Address;
const TO = `0x${"b".repeat(40)}` as Address;
const TOPIC = `0x${"c".repeat(64)}` as Hex;

function hashFrom(label: number, number: bigint, fork: number): Hex {
  const high = (label * 16 + fork).toString(16).padStart(8, "0");
  const low = number.toString(16).padStart(56, "0");
  return `0x${high}${low}` as Hex;
}

function makeFetchedBlock(number: bigint, parentHash: Hex, fork: number): FetchedBlock {
  const hash = hashFrom(1, number, fork);
  const txHash = hashFrom(2, number, fork);
  return {
    block: {
      number,
      hash,
      parentHash,
      timestamp: 1_700_000_000n + number * 12n,
      miner: FROM,
      gasLimit: 30_000_000n,
      gasUsed: 21_000n,
      baseFeePerGas: 1_000_000_000n,
      transactions: [
        {
          hash: txHash,
          from: FROM,
          to: TO,
          value: 1n,
          nonce: Number(number),
          gas: 21_000n,
          type: "eip1559",
          typeHex: "0x2",
          maxFeePerGas: 2_000_000_000n,
          maxPriorityFeePerGas: 1_000_000_000n,
          input: "0x",
          transactionIndex: 0,
        },
      ],
    },
    receipts: [
      {
        transactionHash: txHash,
        transactionIndex: 0,
        status: "success",
        gasUsed: 21_000n,
        effectiveGasPrice: 1_000_000_000n,
        contractAddress: null,
        blockNumber: number,
        blockHash: hash,
        logs: [
          {
            address: TO,
            blockNumber: number,
            blockHash: hash,
            logIndex: 0,
            transactionHash: txHash,
            transactionIndex: 0,
            topics: [TOPIC],
            data: "0x01",
          },
        ],
      },
    ],
  };
}

class FakeChain implements ChainReader {
  readonly blocks = new Map<bigint, FetchedBlock>();
  head = 0n;
  chainId = 31337n;
  fetchHook: ((number: bigint) => void) | null = null;

  init(head: bigint, fork = 0): void {
    this.blocks.clear();
    this.appendRange(0n, head, fork, ZERO_HASH);
    this.head = head;
  }

  extend(newHead: bigint, fork = 0): void {
    const parent = this.blocks.get(this.head)?.block.hash ?? ZERO_HASH;
    this.appendRange(this.head + 1n, newHead, fork, parent);
    this.head = newHead;
  }

  reorg(forkPoint: bigint, newHead: bigint, fork: number): void {
    const parentHash =
      forkPoint === 0n
        ? ZERO_HASH
        : (this.blocks.get(forkPoint - 1n)?.block.hash ?? ZERO_HASH);
    for (const number of [...this.blocks.keys()]) {
      if (number >= forkPoint) this.blocks.delete(number);
    }
    this.appendRange(forkPoint, newHead, fork, parentHash);
    this.head = newHead;
  }

  truncate(newHead: bigint): void {
    for (const number of [...this.blocks.keys()]) {
      if (number > newHead) this.blocks.delete(number);
    }
    this.head = newHead;
  }

  private appendRange(from: bigint, to: bigint, fork: number, parentHash: Hex): void {
    let parent = parentHash;
    for (let number = from; number <= to; number += 1n) {
      const fetched = makeFetchedBlock(number, parent, fork);
      this.blocks.set(number, fetched);
      const hash = fetched.block.hash;
      if (hash === null) throw new Error("hash manquant");
      parent = hash;
    }
  }

  async getChainId(): Promise<bigint> {
    return this.chainId;
  }

  async getBlockNumber(): Promise<bigint> {
    return this.head;
  }

  async getBlockHeader(blockNumber: bigint): Promise<ChainBlockHeader | null> {
    const fetched = this.blocks.get(blockNumber);
    if (!fetched || fetched.block.number === null || fetched.block.hash === null) return null;
    return {
      number: fetched.block.number,
      hash: fetched.block.hash,
      parentHash: fetched.block.parentHash,
    };
  }

  async getBlockWithReceipts(blockNumber: bigint): Promise<FetchedBlock | null> {
    this.fetchHook?.(blockNumber);
    return this.blocks.get(blockNumber) ?? null;
  }
}

class MemoryStore implements IndexerStore {
  state: ChainState | null = null;
  readonly blocks = new Map<bigint, StoredBlock>();
  readonly data = new Map<bigint, NormalizedBlock>();
  readonly applyCalls: bigint[] = [];
  conflictOnce = false;

  async ensureState(initial: InitialState): Promise<{ state: ChainState; created: boolean }> {
    if (this.state !== null) return { state: { ...this.state }, created: false };
    this.state = {
      chainId: initial.chainId,
      networkName: initial.networkName,
      genesisHash: initial.genesisHash,
      coverageFrom: initial.coverageFrom,
      anchorHash: initial.anchorHash,
      lastIndexedNumber: null,
      lastIndexedHash: null,
      lastFinalizedNumber: null,
      observedHead: null,
      lastSyncAt: null,
    };
    return { state: { ...this.state }, created: true };
  }

  async getState(): Promise<ChainState | null> {
    return this.state === null ? null : { ...this.state };
  }

  async getBlockHeader(blockNumber: bigint): Promise<StoredBlock | null> {
    const block = this.blocks.get(blockNumber);
    return block ? { ...block } : null;
  }

  async applyBlock(input: ApplyBlockInput): Promise<void> {
    const { block, observedHead, finalizedNumber } = input;
    this.applyCalls.push(block.number);
    if (this.conflictOnce) {
      this.conflictOnce = false;
      throw new BlockConflictError(block.number);
    }
    const existing = this.blocks.get(block.number);
    if (existing && existing.hash !== block.hash) {
      throw new BlockConflictError(block.number);
    }
    if (this.state === null) throw new StoreStateError("état absent");
    this.blocks.set(block.number, {
      number: block.number,
      hash: block.hash,
      parentHash: block.parentHash,
    });
    this.data.set(block.number, block);
    this.state = {
      ...this.state,
      lastIndexedNumber: block.number,
      lastIndexedHash: block.hash,
      lastFinalizedNumber: finalizedNumber,
      observedHead,
      lastSyncAt: new Date(),
    };
  }

  async updateHead(observedHead: bigint, finalizedNumber: bigint | null): Promise<void> {
    if (this.state === null) throw new StoreStateError("état absent");
    this.state = {
      ...this.state,
      observedHead,
      lastFinalizedNumber: finalizedNumber,
      lastSyncAt: new Date(),
    };
  }

  async rollbackAfter(fork: StoredBlock): Promise<void> {
    if (this.state === null) throw new StoreStateError("état absent");
    const existing = this.blocks.get(fork.number);
    if (!existing || existing.hash !== fork.hash) {
      throw new StoreStateError("bloc de fork absent");
    }
    for (const number of [...this.blocks.keys()]) {
      if (number > fork.number) {
        this.blocks.delete(number);
        this.data.delete(number);
      }
    }
    const finalized = this.state.lastFinalizedNumber;
    this.state = {
      ...this.state,
      lastIndexedNumber: fork.number,
      lastIndexedHash: fork.hash,
      lastFinalizedNumber:
        finalized === null ? null : finalized > fork.number ? fork.number : finalized,
    };
  }

  async resetCoverage(anchorHash: Hex | null, observedHead: bigint | null): Promise<void> {
    if (this.state === null) throw new StoreStateError("état absent");
    this.blocks.clear();
    this.data.clear();
    this.state = {
      ...this.state,
      lastIndexedNumber: null,
      lastIndexedHash: null,
      lastFinalizedNumber: null,
      anchorHash,
      observedHead,
      lastSyncAt: new Date(),
    };
  }
}

function makeConfig(overrides: Partial<SyncConfig> = {}): SyncConfig {
  return {
    chainId: 31337n,
    networkName: "Anvil 31337",
    startBlock: 0n,
    confirmations: 3n,
    expectedGenesisHash: null,
    ...overrides,
  };
}

describe("computeFinalizedNumber", () => {
  it("applique la borne head - confirmations, plafonnée à la tête indexée", () => {
    expect(computeFinalizedNumber(5n, null, 0n, 3n)).toBeNull();
    expect(computeFinalizedNumber(5n, 5n, 0n, 3n)).toBe(2n);
    expect(computeFinalizedNumber(5n, 3n, 0n, 3n)).toBe(2n);
    expect(computeFinalizedNumber(5n, 1n, 0n, 3n)).toBe(1n);
    expect(computeFinalizedNumber(2n, 2n, 0n, 3n)).toBeNull();
    expect(computeFinalizedNumber(4n, 4n, 2n, 3n)).toBeNull();
    expect(computeFinalizedNumber(5n, 5n, 2n, 3n)).toBe(2n);
  });
});

describe("SyncService", () => {
  it("initialise, indexe jusqu'à la tête et calcule la finalité", async () => {
    const chain = new FakeChain();
    chain.init(5n);
    const store = new MemoryStore();
    const service = new SyncService({ chain, store, config: makeConfig() });

    const result = await service.syncOnce();

    expect(result).toEqual({
      status: "synced",
      observedHead: 5n,
      indexedHead: 5n,
      finalizedNumber: 2n,
      appliedBlocks: 6,
      reorg: "none",
      forkNumber: null,
    });
    expect(store.state).toMatchObject({
      chainId: 31337n,
      networkName: "Anvil 31337",
      genesisHash: chain.blocks.get(0n)?.block.hash,
      coverageFrom: 0n,
      anchorHash: null,
      lastIndexedNumber: 5n,
      lastIndexedHash: chain.blocks.get(5n)?.block.hash,
      lastFinalizedNumber: 2n,
      observedHead: 5n,
    });
    expect(store.blocks.size).toBe(6);
    expect(store.data.size).toBe(6);
    expect(store.data.get(5n)?.transactions).toHaveLength(1);
    expect(store.data.get(5n)?.logs).toHaveLength(1);
  });

  it("reprend sans réindexer, puis rattrape les nouveaux blocs", async () => {
    const chain = new FakeChain();
    chain.init(4n);
    const store = new MemoryStore();
    const first = new SyncService({ chain, store, config: makeConfig() });
    expect((await first.syncOnce()).appliedBlocks).toBe(5);
    expect((await first.syncOnce()).appliedBlocks).toBe(0);

    const before = store.applyCalls.length;
    chain.extend(6n);
    const resumed = new SyncService({ chain, store, config: makeConfig() });
    const result = await resumed.syncOnce();

    expect(result).toMatchObject({
      status: "synced",
      observedHead: 6n,
      indexedHead: 6n,
      finalizedNumber: 3n,
      appliedBlocks: 2,
      reorg: "none",
    });
    expect(store.applyCalls.slice(before)).toEqual([5n, 6n]);
    expect(store.blocks.size).toBe(7);
  });

  it("attend l'ancre START_BLOCK puis rattrape depuis coverage_from", async () => {
    const chain = new FakeChain();
    chain.init(1n);
    const store = new MemoryStore();
    const service = new SyncService({
      chain,
      store,
      config: makeConfig({ startBlock: 3n }),
    });

    const waiting = await service.syncOnce();
    expect(waiting).toMatchObject({
      status: "waiting",
      observedHead: 1n,
      indexedHead: null,
      finalizedNumber: null,
      appliedBlocks: 0,
    });
    expect(store.state).toBeNull();

    chain.extend(2n);
    const anchored = await service.syncOnce();
    expect(anchored).toMatchObject({
      status: "synced",
      observedHead: 2n,
      indexedHead: null,
      finalizedNumber: null,
      appliedBlocks: 0,
    });
    expect(store.state).toMatchObject({
      coverageFrom: 3n,
      anchorHash: chain.blocks.get(2n)?.block.hash,
      lastIndexedNumber: null,
      observedHead: 2n,
    });

    chain.extend(4n);
    const partial = await service.syncOnce();
    expect(partial).toMatchObject({
      status: "synced",
      observedHead: 4n,
      indexedHead: 4n,
      finalizedNumber: null,
      appliedBlocks: 2,
    });
    expect([...store.blocks.keys()]).toEqual([3n, 4n]);

    chain.extend(7n);
    const advanced = await service.syncOnce();
    expect(advanced).toMatchObject({
      observedHead: 7n,
      indexedHead: 7n,
      finalizedNumber: 4n,
      appliedBlocks: 3,
    });
    expect([...store.blocks.keys()]).toEqual([3n, 4n, 5n, 6n, 7n]);
  });

  it("détecte un reorg peu profond, rolleback le suffixe et réindexe la fourche", async () => {
    const chain = new FakeChain();
    chain.init(6n);
    const store = new MemoryStore();
    const service = new SyncService({ chain, store, config: makeConfig() });
    await service.syncOnce();
    const old4 = store.blocks.get(4n)?.hash;
    const old6 = store.blocks.get(6n)?.hash;

    chain.reorg(4n, 8n, 1);
    const new4 = chain.blocks.get(4n)?.block.hash;
    expect(new4).not.toBe(old4);

    const result = await service.syncOnce();

    expect(result).toMatchObject({
      status: "synced",
      observedHead: 8n,
      indexedHead: 8n,
      finalizedNumber: 5n,
      appliedBlocks: 5,
      reorg: "rollback",
      forkNumber: 3n,
    });
    expect(store.blocks.get(4n)?.hash).toBe(new4);
    expect(store.blocks.get(6n)?.hash).not.toBe(old6);
    for (let number = 0n; number <= 8n; number += 1n) {
      expect(store.blocks.get(number)?.hash).toBe(chain.blocks.get(number)?.block.hash);
    }
    expect(store.blocks.size).toBe(9);
    expect(store.data.size).toBe(9);
    expect(store.state?.lastIndexedHash).toBe(chain.blocks.get(8n)?.block.hash);
  });

  it("réinitialise la couverture quand un reorg passe sous coverage_from", async () => {
    const chain = new FakeChain();
    chain.init(6n);
    const store = new MemoryStore();
    const service = new SyncService({
      chain,
      store,
      config: makeConfig({ startBlock: 2n }),
    });
    await service.syncOnce();
    const oldAnchor = store.state?.anchorHash;
    expect(oldAnchor).toBe(chain.blocks.get(1n)?.block.hash);

    chain.reorg(1n, 8n, 2);
    const newAnchor = chain.blocks.get(1n)?.block.hash;
    expect(newAnchor).not.toBe(oldAnchor);

    const result = await service.syncOnce();

    expect(result).toMatchObject({
      status: "synced",
      observedHead: 8n,
      indexedHead: 8n,
      finalizedNumber: 5n,
      appliedBlocks: 7,
      reorg: "reset",
      forkNumber: null,
    });
    expect(store.state?.anchorHash).toBe(newAnchor);
    expect(store.state?.lastFinalizedNumber).toBe(5n);
    expect([...store.blocks.keys()]).toEqual([2n, 3n, 4n, 5n, 6n, 7n, 8n]);
    expect(store.blocks.get(2n)?.hash).toBe(chain.blocks.get(2n)?.block.hash);
    expect(store.blocks.size).toBe(7);
  });

  it("gère une chaîne tronquée plus courte que la tête stockée", async () => {
    const chain = new FakeChain();
    chain.init(7n);
    const store = new MemoryStore();
    const service = new SyncService({ chain, store, config: makeConfig() });
    await service.syncOnce();

    chain.truncate(4n);
    const result = await service.syncOnce();

    expect(result).toMatchObject({
      status: "synced",
      observedHead: 4n,
      indexedHead: 4n,
      finalizedNumber: 1n,
      appliedBlocks: 0,
      reorg: "rollback",
      forkNumber: 4n,
    });
    expect([...store.blocks.keys()]).toEqual([0n, 1n, 2n, 3n, 4n]);
    expect(store.state?.lastIndexedNumber).toBe(4n);
    expect(store.state?.lastFinalizedNumber).toBe(1n);
  });

  it("réessaie lorsqu'un conflit de bloc survient pendant l'écriture", async () => {
    const chain = new FakeChain();
    chain.init(3n);
    const store = new MemoryStore();
    const service = new SyncService({ chain, store, config: makeConfig() });
    await service.syncOnce();

    chain.extend(5n);
    store.conflictOnce = true;
    const result = await service.syncOnce();

    expect(result).toMatchObject({
      status: "synced",
      observedHead: 5n,
      indexedHead: 5n,
      appliedBlocks: 2,
      reorg: "none",
    });
    expect(store.blocks.size).toBe(6);
  });

  it("réconcilie une fourche apparue entre la réconciliation et la lecture du bloc", async () => {
    const chain = new FakeChain();
    chain.init(3n);
    const store = new MemoryStore();
    const service = new SyncService({ chain, store, config: makeConfig() });
    await service.syncOnce();

    chain.extend(5n);
    let fired = false;
    chain.fetchHook = (number) => {
      if (!fired && number === 4n) {
        fired = true;
        chain.reorg(3n, 5n, 1);
      }
    };
    const result = await service.syncOnce();

    expect(fired).toBe(true);
    expect(result).toMatchObject({
      status: "synced",
      observedHead: 5n,
      indexedHead: 5n,
      reorg: "rollback",
      forkNumber: 2n,
    });
    expect(store.state?.lastIndexedHash).toBe(chain.blocks.get(5n)?.block.hash);
    expect(store.blocks.get(3n)?.hash).toBe(chain.blocks.get(3n)?.block.hash);
    expect(store.blocks.size).toBe(6);
  });

  it("refuse un genesis différent de EXPECTED_GENESIS_HASH sans créer d'état", async () => {
    const chain = new FakeChain();
    chain.init(2n);
    const store = new MemoryStore();
    const service = new SyncService({
      chain,
      store,
      config: makeConfig({ expectedGenesisHash: hashFrom(9, 0n, 0) }),
    });

    await expect(service.syncOnce()).rejects.toBeInstanceOf(SyncError);
    expect(store.state).toBeNull();
  });

  it("refuse la reprise si le genesis stocké ou la couverture diffèrent", async () => {
    const chain = new FakeChain();
    chain.init(2n);
    const store = new MemoryStore();
    await new SyncService({ chain, store, config: makeConfig() }).syncOnce();

    await expect(
      new SyncService({
        chain,
        store,
        config: makeConfig({ startBlock: 1n }),
      }).syncOnce(),
    ).rejects.toBeInstanceOf(SyncError);

    const otherChain = new FakeChain();
    otherChain.init(2n, 5);
    await expect(
      new SyncService({ chain: otherChain, store, config: makeConfig() }).syncOnce(),
    ).rejects.toBeInstanceOf(SyncError);
  });

  it("refuse un changement de genesis détecté pendant la synchronisation", async () => {
    const chain = new FakeChain();
    chain.init(3n);
    const store = new MemoryStore();
    const service = new SyncService({
      chain,
      store,
      config: makeConfig({ startBlock: 2n }),
    });
    await service.syncOnce();

    chain.reorg(0n, 3n, 3);
    await expect(service.syncOnce()).rejects.toBeInstanceOf(SyncError);
  });

  it("refuse un chainId différent de la configuration", async () => {
    const chain = new FakeChain();
    chain.init(1n);
    chain.chainId = 1n;
    const store = new MemoryStore();
    const service = new SyncService({ chain, store, config: makeConfig() });

    await expect(service.syncOnce()).rejects.toBeInstanceOf(SyncError);
    expect(store.state).toBeNull();
  });
});
