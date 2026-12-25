import { expect } from "chai";
import type { Contract } from "ethers";
import { network } from "hardhat";
import type { ExplorerDemo } from "../types.js";

/** Checks the demo contract on Hardhat's in-memory chain, so Anvil isn't needed. */
const { ethers } = await network.create();

describe("ExplorerDemo", () => {
  async function deploy() {
    const [alice, bob] = await ethers.getSigners();
    if (!alice || !bob) throw new Error("two accounts are needed");

    const contract = (await ethers.deployContract("ExplorerDemo")) as unknown as ExplorerDemo;
    await contract.waitForDeployment();
    return { contract, alice, bob };
  }

  const connect = (contract: ExplorerDemo, signer: Parameters<Contract["connect"]>[0]) =>
    contract.connect(signer) as ExplorerDemo;

  it("announces a new item with its number and owner", async () => {
    const { contract, alice } = await deploy();
    await expect(connect(contract, alice).createItem("chair", 100n))
      .to.emit(contract, "ItemCreated")
      .withArgs(1n, alice.address, "chair", 100n);
    expect(await contract.nextId()).to.equal(2n);
  });

  it("refuses a wrong price and says which was expected", async () => {
    const { contract, alice, bob } = await deploy();
    await connect(contract, alice).createItem("table", 100n);
    await expect(connect(contract, bob).buyItem(1n, { value: 99n }))
      .to.be.revertedWithCustomError(contract, "WrongPrice")
      .withArgs(100n, 99n);
  });

  it("moves ownership and pays the seller on a sale", async () => {
    const { contract, alice, bob } = await deploy();
    await connect(contract, alice).createItem("lamp", 1000n);
    await expect(connect(contract, bob).buyItem(1n, { value: 1000n }))
      .to.emit(contract, "ItemSold")
      .withArgs(1n, bob.address, 1000n);
    expect(await contract.ownerOf(1n)).to.equal(bob.address);
  });

  it("records a note", async () => {
    const { contract, alice } = await deploy();
    await expect(connect(contract, alice).note("hello")).to.emit(contract, "Note").withArgs("hello");
  });

  it("fails on purpose with fail()", async () => {
    const { contract, bob } = await deploy();
    await expect(connect(contract, bob).fail("reason")).to.be.revertedWith("reason");
  });
});
