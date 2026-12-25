import { isAddress, isDecimal, isHash, normalizeAddress, normalizeHash, type Address, type Hex } from "@unhash/shared";
import { ApiError } from "./errors.js";

export function parseBlockNumber(raw: string): number {
  if (!isDecimal(raw)) throw new ApiError("INVALID_NUMBER", "invalid block number");
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ApiError("INVALID_NUMBER", "block number out of range");
  }
  return value;
}

export function parseHash(raw: string, code: "INVALID_HASH" | "INVALID_INPUT" = "INVALID_HASH"): Hex {
  if (!isHash(raw)) throw new ApiError(code, "invalid hash (expected 0x and 64 hexadecimal characters)");
  const normalized = normalizeHash(raw);
  if (normalized === null) throw new ApiError(code, "invalid hash");
  return normalized;
}

export function parseAddress(raw: string, code: "INVALID_ADDRESS" | "INVALID_INPUT" = "INVALID_ADDRESS"): Address {
  if (!isAddress(raw)) {
    throw new ApiError(code, "invalid address (expected 0x and 40 hexadecimal characters)");
  }
  const normalized = normalizeAddress(raw);
  if (normalized === null) throw new ApiError(code, "invalid address");
  return normalized;
}

export function optionalBlockNumber(raw: unknown, name: string): number | null {
  if (raw === undefined || raw === "") return null;
  if (typeof raw !== "string" || !isDecimal(raw)) {
    throw new ApiError("INVALID_INPUT", `${name} must be a positive whole number`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ApiError("INVALID_INPUT", `${name} is out of range`);
  }
  return value;
}

export function optionalAddress(raw: unknown): Address | null {
  if (raw === undefined || raw === "") return null;
  if (typeof raw !== "string") throw new ApiError("INVALID_INPUT", "invalid address");
  return parseAddress(raw, "INVALID_INPUT");
}

export function singleQuery(raw: unknown, name: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") throw new ApiError("INVALID_INPUT", `${name} must be text`);
  return raw;
}
