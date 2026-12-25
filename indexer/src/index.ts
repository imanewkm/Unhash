import { ContractAbiSync } from "./abi.js";
import { createViemChainSource } from "./chain.js";
import { describeConfig, loadConfig } from "./config.js";
import { createPostgresPool, PostgresStore } from "./db.js";
import { SyncError } from "./errors.js";
import { tryAcquireAdvisoryLock, type HeldAdvisoryLock } from "./lock.js";
import { retryDelayMs } from "./retry.js";
import { SyncService, type SyncResult } from "./sync.js";

function log(level: "info" | "error", message: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    message,
    ...fields,
  });
  if (level === "error") console.error(line);
  else console.log(line);
}

function sanitizeMessage(message: string): string {
  return message.replace(/\b(?:https?|postgres(?:ql)?):\/\/[^\s"'<>]+/gi, "[url]");
}

function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return { name: error.name, message: sanitizeMessage(error.message) };
  }
  return { name: "Error", message: sanitizeMessage(String(error)) };
}

function serializeResult(result: SyncResult): Record<string, unknown> {
  return {
    status: result.status,
    observedHead: result.observedHead.toString(),
    indexedHead: result.indexedHead === null ? null : result.indexedHead.toString(),
    finalizedNumber: result.finalizedNumber === null ? null : result.finalizedNumber.toString(),
    appliedBlocks: result.appliedBlocks,
    reorg: result.reorg,
    forkNumber: result.forkNumber === null ? null : result.forkNumber.toString(),
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  log("info", "indexer configuration loaded", describeConfig(config));

  const pool = createPostgresPool(config.databaseUrl);
  const chain = createViemChainSource(config);
  const store = new PostgresStore(pool);
  const service = new SyncService({ chain, store, config });
  const abiSync = new ContractAbiSync({
    deploymentsPath: config.contractDeploymentsPath,
    artifactPath: config.contractArtifactPath,
    chainId: config.chainId,
    store,
  });
  let lastAbiNoticeKey = "";
  let lastAbiErrorKey = "";

  const syncContractAbis = async (): Promise<void> => {
    try {
      const result = await abiSync.syncOnce();
      if (result.status === "updated") {
        lastAbiErrorKey = "";
        lastAbiNoticeKey = "updated";
        log("info", "contract ABI imported", {
          address: result.record.address,
          name: result.record.name,
          fromBlock: result.record.fromBlock === null ? null : result.record.fromBlock.toString(),
        });
      } else if (result.status === "waiting") {
        lastAbiErrorKey = "";
        const key = JSON.stringify(result.missing);
        if (key !== lastAbiNoticeKey) {
          lastAbiNoticeKey = key;
          log("info", "waiting for the contract to be deployed", { missing: result.missing });
        }
      } else {
        lastAbiErrorKey = "";
        lastAbiNoticeKey = "unchanged";
      }
    } catch (error) {
      const described = describeError(error);
      const key = JSON.stringify(described);
      if (key !== lastAbiErrorKey) {
        lastAbiErrorKey = key;
        log("error", "import de l'ABI de contrat impossible", { error: described });
      }
    }
  };

  let stopping = false;
  let sleepTimer: NodeJS.Timeout | null = null;
  let wakeSleep: (() => void) | null = null;

  const requestStop = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    log("info", "stopping", { signal });
    if (sleepTimer !== null) clearTimeout(sleepTimer);
    sleepTimer = null;
    const wake = wakeSleep;
    wakeSleep = null;
    wake?.();
  };
  const onSigint = (): void => requestStop("SIGINT");
  const onSigterm = (): void => requestStop("SIGTERM");
  process.once("SIGINT", onSigint);
  process.once("SIGTERM", onSigterm);

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      wakeSleep = resolve;
      sleepTimer = setTimeout(() => {
        sleepTimer = null;
        wakeSleep = null;
        resolve();
      }, ms);
    });

  let lock: HeldAdvisoryLock | null = null;
  let lastLogKey = "";
  let consecutiveFailures = 0;
  const maxRetryDelayMs = Math.max(config.pollIntervalMs, 30_000);
  try {
    lock = await tryAcquireAdvisoryLock(pool, config.lockId);
    if (!lock) {
      log("error", "another indexer is already running", {
        lockId: config.lockId.toString(),
      });
      process.exitCode = 1;
      return;
    }
    lock.onLost((error) => {
      log("error", "verrou consultatif perdu", {
        lockId: config.lockId.toString(),
        error: describeError(error),
      });
      process.exitCode = 1;
      requestStop("lock-lost");
    });

    while (!stopping) {
      await syncContractAbis();
      if (stopping) break;
      let delayMs = config.pollIntervalMs;
      try {
        const result = await service.syncOnce();
        consecutiveFailures = 0;
        const key = JSON.stringify(serializeResult(result));
        if (result.appliedBlocks > 0 || result.reorg !== "none" || key !== lastLogKey) {
          log("info", "synchronisation", serializeResult(result));
          lastLogKey = key;
        }
      } catch (error) {
        if (error instanceof SyncError) {
          log("error", "synchronisation stopped", { error: describeError(error) });
          process.exitCode = 1;
          break;
        }
        consecutiveFailures += 1;
        delayMs = retryDelayMs(consecutiveFailures, config.pollIntervalMs, maxRetryDelayMs);
        log("error", "synchronisation failed", {
          error: describeError(error),
          failures: consecutiveFailures,
          retryInMs: delayMs,
        });
      }
      if (stopping) break;
      await sleep(delayMs);
    }
  } finally {
    process.removeListener("SIGINT", onSigint);
    process.removeListener("SIGTERM", onSigterm);
    if (lock !== null) {
      try {
        await lock.release();
      } catch (error) {
        log("error", "could not release the lock", { error: describeError(error) });
      }
    }
    try {
      await pool.end();
    } catch (error) {
      log("error", "could not close the PostgreSQL connections", { error: describeError(error) });
    }
  }
}

main().catch((error: unknown) => {
  log("error", "the indexer could not start", { error: describeError(error) });
  process.exitCode = 1;
});
