import { decodeEventLog, type Abi, type Hex } from "viem";
import type { ContractInfo, RawLog } from "@unhash/shared";
import { humanName } from "./format";

export interface DecodedEvent {
  name: string;
  args: Record<string, unknown> | undefined;
}

/** Known ABIs by address in lower case. */
export function buildAbiIndex(contracts: readonly ContractInfo[]): Map<string, Abi> {
  const index = new Map<string, Abi>();
  for (const contract of contracts) {
    if (contract.abi.length > 0) index.set(contract.address.toLowerCase(), contract.abi as Abi);
  }
  return index;
}

/** Reads an event with its contract's ABI; `null` if unknown or invalid. */
export function decodeLog(log: RawLog, abis: Map<string, Abi>): DecodedEvent | null {
  const abi = abis.get(log.address.toLowerCase());
  if (abi === undefined || log.topics.length === 0) return null;
  try {
    const decoded = decodeEventLog({
      abi,
      topics: log.topics as [Hex, ...Hex[]],
      data: log.data,
    });
    const rawArgs: unknown = decoded.args;
    const args =
      typeof rawArgs === "object" && rawArgs !== null && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : undefined;
    return { name: String(decoded.eventName), args };
  } catch {
    return null;
  }
}

/** An event's values as text, in order. */
export function eventValues(decoded: DecodedEvent): { name: string; value: string }[] {
  return Object.entries(decoded.args ?? {}).map(([name, value]) => ({ name, value: valueText(value) }));
}

function valueText(value: unknown): string {
  return Array.isArray(value) ? value.map(valueText).join(", ") : String(value);
}

/** The events an ABI describes, by readable name. */
export function eventNames(abi: readonly unknown[]): string[] {
  return (abi as Abi).flatMap((entry) => (entry.type === "event" ? [humanName(entry.name)] : []));
}
