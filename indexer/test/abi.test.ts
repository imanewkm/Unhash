import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ContractAbiSync, resolveContractPath } from "../src/abi.js";
import { ContractAbiError } from "../src/errors.js";
import type { ContractAbiRecord } from "../src/types.js";

class RecordingStore {
  readonly records: ContractAbiRecord[] = [];
  async upsertContractAbi(record: ContractAbiRecord): Promise<void> {
    this.records.push(record);
  }
}

const MIXED_ADDRESS = `0x${"AbCd".repeat(10)}`;
const LOWERCASE_ADDRESS = MIXED_ADDRESS.toLowerCase();
const SECOND_ADDRESS = `0x${"1234".repeat(10)}`;

const artifactJson = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify(
    {
      contractName: "ExplorerDemo",
      abi: [
        {
          type: "event",
          name: "ItemCreated",
          inputs: [{ name: "id", type: "uint256", indexed: true }],
        },
      ],
      bytecode: "0x6000",
      ...overrides,
    },
    null,
    2,
  );

const deploymentJson = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify(
    {
      chainId: 31337,
      address: MIXED_ADDRESS,
      deployer: `0x${"beef".repeat(10)}`,
      blockNumber: 12,
      txHash: `0x${"cd".repeat(32)}`,
      deployedAt: "2026-01-01T00:00:00.000Z",
      ...overrides,
    },
    null,
    2,
  );

describe("ContractAbiSync", () => {
  let dir: string;
  let deploymentsPath: string;
  let artifactPath: string;
  let store: RecordingStore;

  const write = async (path: string, content: string): Promise<void> => {
    await writeFile(path, content, "utf8");
  };

  const sync = () =>
    new ContractAbiSync({
      deploymentsPath,
      artifactPath,
      chainId: 31337n,
      store,
    });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "unhash-abi-"));
    const nested = join(dir, "nested");
    await mkdir(nested);
    deploymentsPath = join(nested, "deployments.json");
    artifactPath = join(nested, "ExplorerDemo.json");
    store = new RecordingStore();
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("attend les fichiers absents puis importe, met en cache et recharge sur changement", async () => {
    const service = sync();
    expect(await service.syncOnce()).toEqual({
      status: "waiting",
      missing: [deploymentsPath, artifactPath],
    });

    await write(deploymentsPath, deploymentJson());
    expect(await service.syncOnce()).toEqual({
      status: "waiting",
      missing: [artifactPath],
    });
    expect(store.records).toHaveLength(0);

    await write(artifactPath, artifactJson());
    const first = await service.syncOnce();
    expect(first).toEqual({
      status: "updated",
      record: {
        address: LOWERCASE_ADDRESS,
        name: "ExplorerDemo",
        abi: [
          {
            type: "event",
            name: "ItemCreated",
            inputs: [{ name: "id", type: "uint256", indexed: true }],
          },
        ],
        fromBlock: 12n,
      },
    });
    expect(store.records).toHaveLength(1);
    expect(await service.syncOnce()).toEqual({ status: "unchanged" });
    expect(store.records).toHaveLength(1);

    await write(
      artifactPath,
      artifactJson({
        abi: [{ type: "event", name: "NoteAdded", inputs: [{ name: "author", type: "address" }] }],
      }),
    );
    const changedAbi = await service.syncOnce();
    expect(changedAbi.status).toBe("updated");
    if (changedAbi.status === "updated") {
      expect(changedAbi.record.name).toBe("ExplorerDemo");
      expect(changedAbi.record.abi).toEqual([
        { type: "event", name: "NoteAdded", inputs: [{ name: "author", type: "address" }] },
      ]);
    }
    expect(store.records).toHaveLength(2);

    await write(deploymentsPath, deploymentJson({ address: SECOND_ADDRESS, blockNumber: null }));
    const redeployed = await service.syncOnce();
    expect(redeployed.status).toBe("updated");
    if (redeployed.status === "updated") {
      expect(redeployed.record.address).toBe(SECOND_ADDRESS);
      expect(redeployed.record.fromBlock).toBeNull();
    }
    expect(store.records).toHaveLength(3);

    await rm(artifactPath);
    expect(await service.syncOnce()).toEqual({ status: "waiting", missing: [artifactPath] });
  });

  it("refuse un déploiement ou un artefact incohérent sans rien écrire", async () => {
    const service = sync();
    await write(artifactPath, artifactJson());

    await write(deploymentsPath, deploymentJson({ chainId: 1 }));
    await expect(service.syncOnce()).rejects.toThrow(ContractAbiError);
    await expect(service.syncOnce()).rejects.toThrow(/chainId/);

    await write(deploymentsPath, deploymentJson({ address: "0x1234" }));
    await expect(service.syncOnce()).rejects.toThrow(ContractAbiError);

    await write(deploymentsPath, deploymentJson({ blockNumber: -1 }));
    await expect(service.syncOnce()).rejects.toThrow(/blockNumber/);

    await write(deploymentsPath, "{");
    await expect(service.syncOnce()).rejects.toThrow(/invalid JSON/);

    await write(deploymentsPath, deploymentJson());
    await writeArtifactAndExpectError(service, artifactJson({ contractName: "" }), /contractName/);
    await writeArtifactAndExpectError(service, artifactJson({ abi: { type: "event" } }), /abi/);
    await writeArtifactAndExpectError(service, artifactJson({ abi: [1] }), /abi/);
    await writeArtifactAndExpectError(service, artifactJson({ abi: ["event"] }), /abi/);
    expect(store.records).toHaveLength(0);

    await write(deploymentsPath, deploymentJson({ chainId: "31337" }));
    await write(artifactPath, artifactJson());
    const loaded = await service.syncOnce();
    expect(loaded.status).toBe("updated");
    expect(store.records).toHaveLength(1);
  });

  it("résout les chemins relatifs depuis la racine du dépôt et conserve les chemins absolus", () => {
    const resolved = resolveContractPath("contracts/deployments/deployments.json");
    expect(resolved.endsWith(join("contracts", "deployments", "deployments.json"))).toBe(true);
    expect(resolved).not.toBe("contracts/deployments/deployments.json");
    expect(resolveContractPath(deploymentsPath)).toBe(deploymentsPath);
  });

  async function writeArtifactAndExpectError(
    service: ContractAbiSync,
    content: string,
    pattern: RegExp,
  ): Promise<void> {
    await write(artifactPath, content);
    await expect(service.syncOnce()).rejects.toThrow(pattern);
  }
});
