/**
 * Hashes and addresses in one form.
 *
 * They are stored and compared in lower case, and shown with checksum capitals
 * by the website. No library here, so the indexer, the API and the website can
 * all use it.
 */

import type { Address, Hex } from "./api.js";

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES_RE = /^0x([0-9a-fA-F]{2})*$/;
const DECIMAL_RE = /^(0|[1-9][0-9]*)$/;

export function isHash(value: string): boolean {
  return HASH_RE.test(value);
}

export function isAddress(value: string): boolean {
  return ADDRESS_RE.test(value);
}

export function isBytes(value: string): boolean {
  return BYTES_RE.test(value);
}

/** Digits only: `007` is refused, it is probably a typing mistake. */
export function isDecimal(value: string): boolean {
  return DECIMAL_RE.test(value);
}

export function normalizeHash(value: string): Hex | null {
  return isHash(value) ? (value.toLowerCase() as Hex) : null;
}

export function normalizeAddress(value: string): Address | null {
  return isAddress(value) ? (value.toLowerCase() as Address) : null;
}

/** `0x` and 32 zero bytes: the parent of the genesis block. */
export const ZERO_HASH = `0x${"0".repeat(64)}` as Hex;

export function isZeroHash(value: string): boolean {
  return value.toLowerCase() === ZERO_HASH;
}

/**
 * Reads a whole number as `bigint`, without `number`, which is exact only up to
 * 2^53. Returns `null` if the text isn't one.
 */
export function parseDecimal(value: string): bigint | null {
  return isDecimal(value) ? BigInt(value) : null;
}
