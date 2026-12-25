import { artifacts, network } from "hardhat";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 * Deploys ExplorerDemo and writes its address, block and ABI to
 * contracts/deployments/deployments.json, which the indexer reads.
 * With DATABASE_URL set, the ABI is also saved in `contract_abis`.
 *
 *   npm run deploy -w @unhash/contracts
 */
async function main() {
  const { ethers, networkName } = await network.create();
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("no account available");
  console.log(`network : ${networkName}`);
  console.log(`deployer: ${deployer.address}`);

  const contract = await ethers.deployContract("ExplorerDemo");
  await contract.waitForDeployment();

  const address = (await contract.getAddress()).toLowerCase();
  const receipt = await contract.deploymentTransaction()?.wait();
  const artifact = await artifacts.readArtifact("ExplorerDemo");
  const abi = artifact.abi;

  const record = {
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    address,
    deployer: deployer.address,
    blockNumber: receipt?.blockNumber ?? null,
    txHash: receipt?.hash ?? null,
    abi,
    deployedAt: new Date().toISOString(),
  };

  const dir = new URL("../deployments/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(fileURLToPath(new URL("deployments.json", dir)), JSON.stringify(record, null, 2) + "\n");

  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl !== undefined && databaseUrl.trim() !== "") {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      await client.query(
        `INSERT INTO contract_abis (address, name, abi, from_block)
         VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (address) DO UPDATE
           SET name = EXCLUDED.name,
               abi = EXCLUDED.abi,
               from_block = LEAST(contract_abis.from_block, EXCLUDED.from_block),
               updated_at = now()`,
        [address, "ExplorerDemo", JSON.stringify(abi), record.blockNumber],
      );
      console.log("ABI saved in contract_abis");
    } finally {
      await client.end();
    }
  }

  console.log(`contract: ${address} (block ${record.blockNumber})`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
