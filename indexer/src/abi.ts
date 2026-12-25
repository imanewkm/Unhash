import { readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeAddress } from "@unhash/shared";
import { ContractAbiError } from "./errors.js";
import type { ContractAbiRecord } from "./types.js";

export interface ContractAbiSyncOptions {
  deploymentsPath: string;
  artifactPath: string;
  chainId: bigint;
  store: { upsertContractAbi(record: ContractAbiRecord): Promise<void> };
}

export type ContractAbiSyncResult =
  | { status: "waiting"; missing: string[] }
  | { status: "unchanged" }
  | { status: "updated"; record: ContractAbiRecord };

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Les chemins par défaut sont relatifs à la racine du dépôt, pas au workspace. */
export function resolveContractPath(path: string): string {
  return isAbsolute(path) ? path : resolve(REPO_ROOT, path);
}

function asObject(value: unknown, message: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ContractAbiError(message);
  }
  return value as Record<string, unknown>;
}

function parseJson(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ContractAbiError(`invalid JSON in ${label}`);
  }
}

function parseChainId(value: unknown): bigint {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) {
    return BigInt(value);
  }
  throw new ContractAbiError("invalid deployment chainId");
}

function parseBlockNumber(value: unknown): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) {
    return BigInt(value);
  }
  throw new ContractAbiError("invalid deployment blockNumber");
}

function parseDeployment(raw: string, expectedChainId: bigint): { address: string; fromBlock: bigint | null } {
  const parsed = asObject(parseJson(raw, "deployments.json"), "the deployment must be a JSON object");
  const chainId = parseChainId(parsed.chainId);
  if (chainId !== expectedChainId) {
    throw new ContractAbiError(
      `deployment chainId ${chainId.toString()} is not ${expectedChainId.toString()}`,
    );
  }
  const address = typeof parsed.address === "string" ? normalizeAddress(parsed.address) : null;
  if (!address) throw new ContractAbiError("invalid deployment address");
  return { address, fromBlock: parseBlockNumber(parsed.blockNumber) };
}

function parseArtifact(raw: string): { name: string; abi: unknown[] } {
  const parsed = asObject(parseJson(raw, "contract artifact"), "the artifact must be a JSON object");
  if (typeof parsed.contractName !== "string" || parsed.contractName.trim() === "") {
    throw new ContractAbiError("invalid artifact contractName");
  }
  if (
    !Array.isArray(parsed.abi) ||
    parsed.abi.some(
      (entry) => typeof entry !== "object" || entry === null || Array.isArray(entry),
    )
  ) {
    throw new ContractAbiError("invalid artifact abi");
  }
  return { name: parsed.contractName, abi: parsed.abi };
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw new ContractAbiError(`lecture impossible: ${path}`);
  }
}

/**
 * Importe l'adresse et l'ABI du contrat depuis les fichiers configurés.
 * Un fichier absent est considéré comme "déploiement pas encore prêt" et
 * retenté au cycle suivant ; un contenu inchangé ne réécrit pas la base.
 */
export class ContractAbiSync {
  private readonly deploymentsPath: string;
  private readonly artifactPath: string;
  private lastContent: string | null = null;

  constructor(private readonly options: ContractAbiSyncOptions) {
    this.deploymentsPath = resolveContractPath(options.deploymentsPath);
    this.artifactPath = resolveContractPath(options.artifactPath);
  }

  async syncOnce(): Promise<ContractAbiSyncResult> {
    const [deploymentRaw, artifactRaw] = await Promise.all([
      readOptional(this.deploymentsPath),
      readOptional(this.artifactPath),
    ]);
    const missing: string[] = [];
    if (deploymentRaw === null) missing.push(this.deploymentsPath);
    if (artifactRaw === null) missing.push(this.artifactPath);
    if (deploymentRaw === null || artifactRaw === null) {
      this.lastContent = null;
      return { status: "waiting", missing };
    }

    const content = `${deploymentRaw}\u0000${artifactRaw}`;
    if (content === this.lastContent) return { status: "unchanged" };

    const deployment = parseDeployment(deploymentRaw, this.options.chainId);
    const artifact = parseArtifact(artifactRaw);
    const record: ContractAbiRecord = {
      address: deployment.address as ContractAbiRecord["address"],
      name: artifact.name,
      abi: artifact.abi,
      fromBlock: deployment.fromBlock,
    };
    await this.options.store.upsertContractAbi(record);
    this.lastContent = content;
    return { status: "updated", record };
  }
}
