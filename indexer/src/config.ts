/**
 * Configuration de l'indexeur, validée avant tout appel RPC ou SQL.
 *
 * Les erreurs ne répètent jamais les URL complètes : `DATABASE_URL` peut
 * contenir un mot de passe.
 */
import { normalizeHash } from "@unhash/shared";
import type { Hex } from "@unhash/shared";

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

export interface IndexerConfig {
  rpcUrl: string;
  chainId: bigint;
  networkName: string;
  expectedGenesisHash: Hex | null;
  databaseUrl: string;
  startBlock: bigint;
  confirmations: bigint;
  pollIntervalMs: number;
  rpcTimeoutMs: number;
  rpcMaxRetries: number;
  lockId: bigint;
  contractDeploymentsPath: string;
  contractArtifactPath: string;
}

type Env = Record<string, string | undefined>;

const MAX_BIGINT = 9223372036854775807n;

function readString(env: Env, key: string, fallback?: string): string {
  const raw = env[key]?.trim();
  if (raw) return raw;
  if (fallback !== undefined) return fallback;
  throw new ConfigError(`${key} is required`);
}

function parseBigInt(raw: string, key: string, min = 0n, max = MAX_BIGINT): bigint {
  if (!/^(0|[1-9][0-9]*)$/.test(raw)) {
    throw new ConfigError(`${key} must be a positive whole number without leading zeros`);
  }
  const value = BigInt(raw);
  if (value < min || value > max) {
    throw new ConfigError(`${key} must be between ${min} and ${max}`);
  }
  return value;
}

function parseInteger(
  raw: string,
  key: string,
  bounds: { min: number; max: number },
): number {
  const value = Number(raw);
  if (!/^(0|[1-9][0-9]*)$/.test(raw) || !Number.isSafeInteger(value)) {
    throw new ConfigError(`${key} must be a positive whole number`);
  }
  if (value < bounds.min || value > bounds.max) {
    throw new ConfigError(`${key} must be between ${bounds.min} and ${bounds.max}`);
  }
  return value;
}

function parseHttpUrl(raw: string, key: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${key} is not a valid URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ConfigError(`${key} doit utiliser http ou https`);
  }
  return raw;
}

function parsePostgresUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("DATABASE_URL is not a valid URL");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new ConfigError("DATABASE_URL doit utiliser postgres ou postgresql");
  }
  return raw;
}

export function loadConfig(env: Env = process.env): IndexerConfig {
  const rpcUrl = parseHttpUrl(readString(env, "RPC_URL"), "RPC_URL");
  const databaseUrl = parsePostgresUrl(readString(env, "DATABASE_URL"));

  const chainId = parseBigInt(readString(env, "CHAIN_ID", "31337"), "CHAIN_ID");
  const defaultNetwork = chainId === 31337n ? "Anvil 31337" : `Chain ${chainId}`;
  const networkName = readString(env, "NETWORK_NAME", defaultNetwork);

  const genesisRaw = env.EXPECTED_GENESIS_HASH?.trim() ?? "";
  let expectedGenesisHash: Hex | null = null;
  if (genesisRaw) {
    expectedGenesisHash = normalizeHash(genesisRaw);
    if (!expectedGenesisHash) {
      throw new ConfigError("EXPECTED_GENESIS_HASH must be a 0x hash of 32 bytes");
    }
  }

  return {
    rpcUrl,
    chainId,
    networkName,
    expectedGenesisHash,
    databaseUrl,
    startBlock: parseBigInt(readString(env, "START_BLOCK", "0"), "START_BLOCK"),
    confirmations: parseBigInt(readString(env, "CONFIRMATIONS", "12"), "CONFIRMATIONS", 1n),
    pollIntervalMs: parseInteger(readString(env, "POLL_INTERVAL_MS", "1000"), "POLL_INTERVAL_MS", {
      min: 50,
      max: 600_000,
    }),
    rpcTimeoutMs: parseInteger(readString(env, "RPC_TIMEOUT_MS", "10000"), "RPC_TIMEOUT_MS", {
      min: 100,
      max: 600_000,
    }),
    rpcMaxRetries: parseInteger(readString(env, "RPC_MAX_RETRIES", "5"), "RPC_MAX_RETRIES", {
      min: 0,
      max: 20,
    }),
    lockId: parseBigInt(readString(env, "INDEXER_LOCK_ID", "33001"), "INDEXER_LOCK_ID"),
    contractDeploymentsPath: readString(
      env,
      "CONTRACT_DEPLOYMENTS_PATH",
      "contracts/deployments/deployments.json",
    ),
    contractArtifactPath: readString(
      env,
      "CONTRACT_ARTIFACT_PATH",
      "contracts/artifacts/src/ExplorerDemo.sol/ExplorerDemo.json",
    ),
  };
}

/** Résumé sans secret, utile pour le log de démarrage. */
export function describeConfig(config: IndexerConfig): Record<string, string | number> {
  return {
    chainId: config.chainId.toString(),
    networkName: config.networkName,
    startBlock: config.startBlock.toString(),
    confirmations: config.confirmations.toString(),
    pollIntervalMs: config.pollIntervalMs,
    rpcTimeoutMs: config.rpcTimeoutMs,
    rpcMaxRetries: config.rpcMaxRetries,
    lockId: config.lockId.toString(),
  };
}
