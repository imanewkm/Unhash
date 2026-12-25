import type { Contract, ContractTransactionResponse } from "ethers";

/** The part of ExplorerDemo the scripts use, typed by hand. */
export type ExplorerDemo = Contract & {
  createItem(name: string, price: bigint): Promise<ContractTransactionResponse>;
  buyItem(id: bigint, overrides: { value: bigint }): Promise<ContractTransactionResponse>;
  note(message: string): Promise<ContractTransactionResponse>;
  fail(reason: string): Promise<ContractTransactionResponse>;
  nextId(): Promise<bigint>;
  ownerOf(id: bigint): Promise<string>;
};
