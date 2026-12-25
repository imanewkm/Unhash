import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostgresPool } from "../src/db.js";
import { tryAcquireAdvisoryLock } from "../src/lock.js";

const RUN = process.env.INDEXER_INTEGRATION_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.runIf(RUN)("verrou consultatif (intégration PostgreSQL)", () => {
  let pool: Pool;
  const lockId = 3300101n;

  beforeAll(() => {
    pool = createPostgresPool(process.env.DATABASE_URL ?? "");
  });

  afterAll(async () => {
    await pool.end();
  });

  it("n'autorise qu'un détenteur et libère le verrou après release", async () => {
    const first = await tryAcquireAdvisoryLock(pool, lockId);
    if (!first) throw new Error("premier verrou attendu");
    try {
      const blocked = await tryAcquireAdvisoryLock(pool, lockId);
      expect(blocked).toBeNull();
    } finally {
      await first.release();
    }

    const afterRelease = await tryAcquireAdvisoryLock(pool, lockId);
    if (!afterRelease) throw new Error("verrou attendu après libération");
    await afterRelease.release();
  });
});
