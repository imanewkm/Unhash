import type { Queryable } from "./db.js";
import { ApiError } from "./errors.js";

export interface CursorEnvelope {
  v: 1;
  /** Hash of the latest block when the cursor was made, `null` if there was none. */
  a: string | null;
  [key: string]: unknown;
}

export function encodeCursor(anchor: string | null, keys: Record<string, unknown>): string {
  const envelope: CursorEnvelope = { v: 1, a: anchor, ...keys };
  return Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
}

export function decodeCursor(raw: string): CursorEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ApiError("INVALID_CURSOR", "curseur illisible");
  }
  if (typeof parsed !== "object" || parsed === null || !("v" in parsed) || !("a" in parsed)) {
    throw new ApiError("INVALID_CURSOR", "invalid cursor");
  }
  if (parsed.v !== 1 || !(parsed.a === null || typeof parsed.a === "string")) {
    throw new ApiError("INVALID_CURSOR", "invalid cursor");
  }
  return { ...parsed, v: 1, a: parsed.a };
}

/**
 * Reads a cursor and checks that its latest block is still part of the chain.
 * New blocks don't shift the pages; only a reorganisation, which removes that
 * block, means the list must be reloaded.
 */
export async function resolveCursor(db: Queryable, raw: string): Promise<CursorEnvelope> {
  const cursor = decodeCursor(raw);
  const found = await db.query("SELECT 1 FROM blocks WHERE hash = $1", [cursor.a]);
  if (found.rows[0] === undefined) {
    throw new ApiError("REFRESH_REQUIRED", "the chain was reorganised, reload the list");
  }
  return cursor;
}

export function cursorInt(cursor: CursorEnvelope, key: string): number {
  const value = cursor[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError("INVALID_CURSOR", `invalid cursor (${key})`);
  }
  return value;
}
