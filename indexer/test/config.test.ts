import { describe, expect, it } from "vitest";
import { ConfigError, describeConfig, loadConfig } from "../src/config.js";

const BASE_ENV = {
  RPC_URL: "http://localhost:8545",
  DATABASE_URL: "postgres://explorer:explorer@localhost:5432/explorer",
};

describe("loadConfig", () => {
  it("applique les valeurs par défaut du réseau local", () => {
    const config = loadConfig(BASE_ENV);
    expect(config).toMatchObject({
      rpcUrl: "http://localhost:8545",
      chainId: 31337n,
      networkName: "Anvil 31337",
      expectedGenesisHash: null,
      databaseUrl: BASE_ENV.DATABASE_URL,
      startBlock: 0n,
      confirmations: 12n,
      pollIntervalMs: 1000,
      rpcTimeoutMs: 10000,
      rpcMaxRetries: 5,
      lockId: 33001n,
      contractDeploymentsPath: "contracts/deployments/deployments.json",
      contractArtifactPath: "contracts/artifacts/src/ExplorerDemo.sol/ExplorerDemo.json",
    });
  });

  it("normalise les valeurs explicites et le genesis attendu", () => {
    const config = loadConfig({
      ...BASE_ENV,
      CHAIN_ID: "11155111",
      NETWORK_NAME: " Sepolia ",
      EXPECTED_GENESIS_HASH: `0x${"AB".repeat(32)}`,
      START_BLOCK: "1000",
      CONFIRMATIONS: "3",
      POLL_INTERVAL_MS: "250",
      RPC_TIMEOUT_MS: "5000",
      RPC_MAX_RETRIES: "0",
      INDEXER_LOCK_ID: "42",
      CONTRACT_DEPLOYMENTS_PATH: " tmp/deployments.json ",
      CONTRACT_ARTIFACT_PATH: "tmp/artifact.json",
    });

    expect(config.chainId).toBe(11155111n);
    expect(config.networkName).toBe("Sepolia");
    expect(config.expectedGenesisHash).toBe(`0x${"ab".repeat(32)}`);
    expect(config.startBlock).toBe(1000n);
    expect(config.confirmations).toBe(3n);
    expect(config.pollIntervalMs).toBe(250);
    expect(config.rpcMaxRetries).toBe(0);
    expect(config.lockId).toBe(42n);
    expect(config.contractDeploymentsPath).toBe("tmp/deployments.json");
    expect(config.contractArtifactPath).toBe("tmp/artifact.json");
  });

  it("nomme le réseau par défaut selon le chainId", () => {
    expect(loadConfig({ ...BASE_ENV, CHAIN_ID: "11155111" }).networkName).toBe("Chain 11155111");
  });

  it("traite un genesis vide comme absent", () => {
    expect(loadConfig({ ...BASE_ENV, EXPECTED_GENESIS_HASH: "   " }).expectedGenesisHash).toBeNull();
  });

  it("refuse les URL invalides ou de mauvais schéma", () => {
    expect(() => loadConfig({ ...BASE_ENV, RPC_URL: "ftp://localhost:8545" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...BASE_ENV, RPC_URL: "pas une url" })).toThrow(/RPC_URL/);
    expect(() => loadConfig({ ...BASE_ENV, DATABASE_URL: "mysql://localhost/db" })).toThrow(
      /DATABASE_URL/,
    );
    expect(() => loadConfig({ ...BASE_ENV, DATABASE_URL: "n'importe quoi" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("signale les variables absentes sans divulguer les secrets", () => {
    expect(() => loadConfig({ ...BASE_ENV, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...BASE_ENV, RPC_URL: undefined })).toThrow(/RPC_URL/);
  });

  it("refuse les entiers mal formés ou hors bornes", () => {
    expect(() => loadConfig({ ...BASE_ENV, START_BLOCK: "-1" })).toThrow(/START_BLOCK/);
    expect(() => loadConfig({ ...BASE_ENV, START_BLOCK: "007" })).toThrow(/START_BLOCK/);
    expect(() => loadConfig({ ...BASE_ENV, CONFIRMATIONS: "0" })).toThrow(/CONFIRMATIONS/);
    expect(() => loadConfig({ ...BASE_ENV, POLL_INTERVAL_MS: "49" })).toThrow(/POLL_INTERVAL_MS/);
    expect(() => loadConfig({ ...BASE_ENV, RPC_MAX_RETRIES: "21" })).toThrow(/RPC_MAX_RETRIES/);
    expect(() =>
      loadConfig({ ...BASE_ENV, INDEXER_LOCK_ID: "9223372036854775808" }),
    ).toThrow(/INDEXER_LOCK_ID/);
    expect(() =>
      loadConfig({ ...BASE_ENV, EXPECTED_GENESIS_HASH: "0x1234" }),
    ).toThrow(/EXPECTED_GENESIS_HASH/);
  });

  it("produit un résumé sans URL ni secret", () => {
    const summary = JSON.stringify(describeConfig(loadConfig(BASE_ENV)));
    expect(summary).not.toContain("postgres://");
    expect(summary).not.toContain("localhost:8545");
    expect(summary).toContain('"chainId":"31337"');
  });
});
