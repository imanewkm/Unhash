import type { Hex } from "@unhash/shared";
import { BlockConflictError, StoreStateError, SyncError } from "./errors.js";
import { normalizeBlock } from "./rows.js";
import type {
  ChainReader,
  ChainState,
  IndexerStore,
  StoredBlock,
} from "./types.js";

export interface SyncConfig {
  chainId: bigint;
  networkName: string;
  startBlock: bigint;
  confirmations: bigint;
  expectedGenesisHash: Hex | null;
}

export interface SyncServiceOptions {
  chain: ChainReader;
  store: IndexerStore;
  config: SyncConfig;
}

export type ReorgKind = "none" | "rollback" | "reset";
export type SyncStatus = "synced" | "waiting" | "retrying";

export interface SyncResult {
  status: SyncStatus;
  observedHead: bigint;
  indexedHead: bigint | null;
  finalizedNumber: bigint | null;
  appliedBlocks: number;
  reorg: ReorgKind;
  forkNumber: bigint | null;
}

interface ReconcileResult {
  state: ChainState;
  reorg: ReorgKind;
  forkNumber: bigint | null;
}

const MAX_RACE_ATTEMPTS = 3;

/**
 * Un bloc est finalisé quand `confirmations` blocs complets le recouvrent :
 * `number <= observedHead - confirmations`, comme les fixtures (`tip - 12`).
 * La borne est plafonnée à la tête réellement indexée.
 */
export function computeFinalizedNumber(
  observedHead: bigint,
  indexedTip: bigint | null,
  coverageFrom: bigint,
  confirmations: bigint,
): bigint | null {
  if (indexedTip === null) return null;
  const candidate = observedHead - confirmations;
  const bounded = candidate < indexedTip ? candidate : indexedTip;
  return bounded >= coverageFrom ? bounded : null;
}

/**
 * Moteur de synchronisation : réconcilie la chaîne stockée avec la chaîne
 * canonique, rattrape la tête et met à jour la finalité. Aucune écriture
 * hors des méthodes atomiques du store.
 */
export class SyncService {
  private initialized = false;

  constructor(private readonly options: SyncServiceOptions) {}

  private get chain(): ChainReader {
    return this.options.chain;
  }

  private get store(): IndexerStore {
    return this.options.store;
  }

  private get config(): SyncConfig {
    return this.options.config;
  }

  private async currentState(): Promise<ChainState> {
    const state = await this.store.getState();
    if (!state) throw new SyncError("chain_state missing after setup");
    return state;
  }

  private async verifyGenesis(state: ChainState): Promise<void> {
    const genesis = await this.chain.getBlockHeader(0n);
    if (!genesis) throw new SyncError("genesis block not found on the chain");
    if (genesis.hash !== state.genesisHash) {
      throw new SyncError("the chain's genesis hash changed");
    }
  }

  private async ensureInitialized(): Promise<boolean> {
    if (this.initialized) return true;

    const chainId = await this.chain.getChainId();
    if (chainId !== this.config.chainId) {
      throw new SyncError(
        `chainId ${chainId.toString()} is not the configured ${this.config.chainId.toString()}`,
      );
    }

    const genesis = await this.chain.getBlockHeader(0n);
    if (!genesis) throw new SyncError("genesis block not found on the chain");
    if (
      this.config.expectedGenesisHash !== null &&
      genesis.hash !== this.config.expectedGenesisHash
    ) {
      throw new SyncError("the genesis hash is not EXPECTED_GENESIS_HASH");
    }

    let anchorHash: Hex | null = null;
    if (this.config.startBlock > 0n) {
      const anchor = await this.chain.getBlockHeader(this.config.startBlock - 1n);
      // La chaîne n'a pas encore atteint le bloc qui précède la couverture.
      if (!anchor) return false;
      anchorHash = anchor.hash;
    }

    const { state } = await this.store.ensureState({
      chainId: this.config.chainId,
      networkName: this.config.networkName,
      genesisHash: genesis.hash,
      coverageFrom: this.config.startBlock,
      anchorHash,
    });

    if (state.chainId !== this.config.chainId) {
      throw new SyncError("the stored chain_id is not the configured one");
    }
    if (state.genesisHash !== genesis.hash) {
      throw new SyncError("the database holds another chain (different genesis hash): run npm run db:reset to start again");
    }
    if (state.coverageFrom !== this.config.startBlock) {
      throw new SyncError(
        `stored coverage_from (${state.coverageFrom.toString()}) is not START_BLOCK (${this.config.startBlock.toString()})`,
      );
    }

    this.initialized = true;
    return true;
  }

  private async resetCoverage(
    state: ChainState,
    newAnchor: Hex | null,
    observedHead: bigint,
  ): Promise<ReconcileResult> {
    await this.verifyGenesis(state);
    await this.store.resetCoverage(newAnchor, observedHead);
    return {
      state: await this.currentState(),
      reorg: "reset",
      forkNumber: null,
    };
  }

  private async reconcile(state: ChainState, observedHead: bigint): Promise<ReconcileResult> {
    const tip = state.lastIndexedNumber;

    if (tip === null) {
      return this.reconcileEmptyState(state, observedHead);
    }

    const canonicalTip = await this.chain.getBlockHeader(tip);
    if (canonicalTip && canonicalTip.hash === state.lastIndexedHash) {
      return { state, reorg: "none", forkNumber: null };
    }

    const coverageFrom = state.coverageFrom;
    const canonicalAnchor =
      coverageFrom > 0n ? await this.chain.getBlockHeader(coverageFrom - 1n) : null;

    if (coverageFrom === 0n) {
      const genesis = await this.chain.getBlockHeader(0n);
      if (!genesis || genesis.hash !== state.genesisHash) {
        throw new SyncError("the chain's genesis hash changed");
      }
    }

    let effectiveAnchor = state.anchorHash;
    if (coverageFrom > 0n && effectiveAnchor === null) {
      const firstStored = await this.store.getBlockHeader(coverageFrom);
      if (!firstStored) {
        throw new StoreStateError("the first covered block is missing from the database");
      }
      effectiveAnchor = firstStored.parentHash;
    }

    const anchorVerified =
      coverageFrom === 0n
        ? true
        : canonicalAnchor !== null && canonicalAnchor.hash === effectiveAnchor;

    if (!anchorVerified) {
      return this.resetCoverage(state, canonicalAnchor?.hash ?? null, observedHead);
    }

    let low: bigint;
    let best: StoredBlock | null = null;
    if (coverageFrom === 0n) {
      const storedGenesis = await this.store.getBlockHeader(0n);
      if (!storedGenesis || storedGenesis.hash !== state.genesisHash) {
        throw new SyncError("the stored genesis block does not match chain_state");
      }
      low = 0n;
      best = storedGenesis;
    } else {
      low = coverageFrom - 1n;
    }
    let high = tip;
    while (high - low > 1n) {
      const mid = low + (high - low) / 2n;
      const [canonical, stored] = await Promise.all([
        this.chain.getBlockHeader(mid),
        this.store.getBlockHeader(mid),
      ]);
      if (canonical && stored && canonical.hash === stored.hash) {
        low = mid;
        best = stored;
      } else {
        high = mid;
      }
    }

    if (best !== null && best.number >= coverageFrom) {
      if (best.number < tip) {
        await this.store.rollbackAfter(best);
        return {
          state: await this.currentState(),
          reorg: "rollback",
          forkNumber: best.number,
        };
      }
      throw new SyncError("no common block found with the stored chain");
    }

    // Aucun bloc stocké n'est canonique : on repart de la nouvelle ancre.
    if (canonicalAnchor === null) {
      throw new SyncError("anchor block missing, cannot restart coverage");
    }
    await this.store.resetCoverage(canonicalAnchor.hash, observedHead);
    return {
      state: await this.currentState(),
      reorg: "reset",
      forkNumber: null,
    };
  }

  private async reconcileEmptyState(
    state: ChainState,
    observedHead: bigint,
  ): Promise<ReconcileResult> {
    if (state.coverageFrom === 0n) {
      return { state, reorg: "none", forkNumber: null };
    }

    const canonicalAnchor = await this.chain.getBlockHeader(state.coverageFrom - 1n);

    if (state.anchorHash === null) {
      if (!canonicalAnchor) return { state, reorg: "none", forkNumber: null };
      return this.establishEmptyAnchor(state, canonicalAnchor.hash, observedHead);
    }

    if (!canonicalAnchor || canonicalAnchor.hash !== state.anchorHash) {
      return this.resetCoverage(state, canonicalAnchor?.hash ?? null, observedHead);
    }
    return { state, reorg: "none", forkNumber: null };
  }

  private async establishEmptyAnchor(
    state: ChainState,
    anchorHash: Hex,
    observedHead: bigint,
  ): Promise<ReconcileResult> {
    await this.verifyGenesis(state);
    await this.store.resetCoverage(anchorHash, observedHead);
    return {
      state: await this.currentState(),
      reorg: "reset",
      forkNumber: null,
    };
  }

  private mergeReorg(current: ReorgKind, next: ReorgKind): ReorgKind {
    if (current === "reset" || next === "reset") return "reset";
    if (current === "rollback" || next === "rollback") return "rollback";
    return "none";
  }

  async syncOnce(): Promise<SyncResult> {
    if (!(await this.ensureInitialized())) {
      const observedHead = await this.chain.getBlockNumber();
      return {
        status: "waiting",
        observedHead,
        indexedHead: null,
        finalizedNumber: null,
        appliedBlocks: 0,
        reorg: "none",
        forkNumber: null,
      };
    }

    let appliedBlocks = 0;
    let reorg: ReorgKind = "none";
    let forkNumber: bigint | null = null;
    let lastHead = 0n;

    for (let attempt = 0; attempt < MAX_RACE_ATTEMPTS; attempt += 1) {
      const state = await this.currentState();
      const head = await this.chain.getBlockNumber();
      lastHead = head;

      const reconciled = await this.reconcile(state, head);
      reorg = this.mergeReorg(reorg, reconciled.reorg);
      if (reconciled.forkNumber !== null && forkNumber === null) {
        forkNumber = reconciled.forkNumber;
      }

      const current = reconciled.state;
      let tipNumber = current.lastIndexedNumber;
      let tipHash = current.lastIndexedHash;
      let raced = false;
      const startNumber = tipNumber === null ? current.coverageFrom : tipNumber + 1n;

      for (let number = startNumber; number <= head; number += 1n) {
        const fetched = await this.chain.getBlockWithReceipts(number);
        if (!fetched) {
          raced = true;
          break;
        }

        const block = normalizeBlock(fetched.block, fetched.receipts);
        if (block.number !== number) {
          throw new SyncError(
            `block ${number.toString()} came back with number ${block.number.toString()}`,
          );
        }

        if (number === current.coverageFrom) {
          if (current.coverageFrom === 0n) {
            if (block.hash !== current.genesisHash) {
              throw new SyncError("the chain's genesis hash changed");
            }
          } else if (current.anchorHash === null) {
            throw new SyncError("anchor block missing at the start of coverage");
          } else if (block.parentHash !== current.anchorHash) {
            raced = true;
            break;
          }
        } else if (block.parentHash !== tipHash) {
          // La chaîne a bougé entre la réconciliation et la lecture du bloc.
          raced = true;
          break;
        }

        const finalizedNumber = computeFinalizedNumber(
          head,
          number,
          current.coverageFrom,
          this.config.confirmations,
        );
        try {
          await this.store.applyBlock({ block, observedHead: head, finalizedNumber });
        } catch (error) {
          if (error instanceof BlockConflictError) {
            raced = true;
            break;
          }
          throw error;
        }

        tipNumber = block.number;
        tipHash = block.hash;
        appliedBlocks += 1;
      }

      if (raced) continue;

      const finalizedNumber = computeFinalizedNumber(
        head,
        tipNumber,
        current.coverageFrom,
        this.config.confirmations,
      );
      await this.store.updateHead(head, finalizedNumber);

      return {
        status: "synced",
        observedHead: head,
        indexedHead: tipNumber,
        finalizedNumber,
        appliedBlocks,
        reorg,
        forkNumber,
      };
    }

    const finalState = await this.currentState();
    return {
      status: "retrying",
      observedHead: lastHead,
      indexedHead: finalState.lastIndexedNumber,
      finalizedNumber: finalState.lastFinalizedNumber,
      appliedBlocks,
      reorg,
      forkNumber,
    };
  }
}
