import { network } from "hardhat";
import { readFileSync } from "node:fs";
import type { ExplorerDemo } from "../types.js";

/**
 * Creates activity to explore: items, sales, notes, transfers and a few failures.
 *
 *   npm run seed -w @unhash/contracts
 *
 * Options (env): SEED_ITEMS (8), SEED_NOTES (10), SEED_FAILS (2).
 */
const ITEMS = Number(process.env.SEED_ITEMS ?? 8);
const NOTES = Number(process.env.SEED_NOTES ?? 10);
const FAILS = Number(process.env.SEED_FAILS ?? 2);

async function main() {
  const { ethers, networkName } = await network.create();
  const deploymentsPath = new URL("../deployments/deployments.json", import.meta.url);
  const { address, chainId } = JSON.parse(readFileSync(deploymentsPath, "utf8")) as {
    address: string;
    chainId: number;
  };

  const currentChainId = Number((await ethers.provider.getNetwork()).chainId);
  if (currentChainId !== chainId) {
    throw new Error(`the chain is ${currentChainId} but the contract was deployed on ${chainId}: run deploy again`);
  }

  const [alice, bob] = await ethers.getSigners();
  if (!alice || !bob) throw new Error("two accounts are needed");
  const demo = (await ethers.getContractAt("ExplorerDemo", address)) as unknown as ExplorerDemo;
  const as = (signer: typeof alice) => demo.connect(signer) as ExplorerDemo;
  console.log(`contract ${address} on ${networkName} (chainId ${chainId})`);

  let sent = 0;
  const wait = async (tx: { wait: () => Promise<unknown> }) => {
    await tx.wait();
    sent += 1;
    process.stdout.write(`\r${sent} transactions confirmed`);
  };

  // Items from an earlier run are still there: start from the next number.
  const firstId = await demo.nextId();
  for (let i = 0; i < ITEMS; i++) {
    const price = ethers.parseEther("0.01") * BigInt(i + 1);
    await wait(await as(i % 2 === 0 ? alice : bob).createItem(`item-${i}`, price));
  }

  for (let i = 0; i < ITEMS; i += 2) {
    const price = ethers.parseEther("0.01") * BigInt(i + 1);
    await wait(await as(bob).buyItem(firstId + BigInt(i), { value: price }));
  }

  for (let i = 0; i < NOTES; i++) {
    await wait(await as(alice).note(`note-${i}`));
  }

  for (let i = 0; i < FAILS; i++) {
    // fail() is `pure`, so calling it directly would only simulate it: send it as a transaction.
    // The fixed gas limit skips the trial run, which would refuse to send it.
    const data = demo.interface.encodeFunctionData("fail", [`failed on purpose ${i}`]);
    try {
      await (await bob.sendTransaction({ to: address, data, gasLimit: 100_000n })).wait();
    } catch {
      // expected: the transaction fails, but it is still in a block.
      sent += 1;
    }
  }

  // A few plain transfers, for the address history.
  for (let i = 0; i < 3; i++) {
    await wait(await alice.sendTransaction({ to: bob.address, value: ethers.parseEther("0.001") }));
  }

  const block = await ethers.provider.getBlockNumber();
  process.stdout.write("\n");
  console.log(`done: ${sent} transactions, latest block ${block}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
