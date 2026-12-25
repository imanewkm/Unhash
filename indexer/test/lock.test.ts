import type { Pool, PoolClient } from "pg";
import { describe, expect, it } from "vitest";
import { tryAcquireAdvisoryLock } from "../src/lock.js";

interface QueryCall {
  text: string;
  values: unknown[] | undefined;
}

class FakeClient {
  readonly queries: QueryCall[] = [];
  readonly releases: Array<Error | boolean | undefined> = [];
  lockResult = true;
  errorOnLock: Error | null = null;
  errorOnUnlock: Error | null = null;
  private readonly errorListeners = new Set<(error: Error) => void>();

  on(event: "error", listener: (error: Error) => void): this {
    if (event === "error") this.errorListeners.add(listener);
    return this;
  }

  removeListener(event: "error", listener: (error: Error) => void): this {
    if (event === "error") this.errorListeners.delete(listener);
    return this;
  }

  emitError(error: Error): void {
    for (const listener of [...this.errorListeners]) listener(error);
  }

  async query(text: string, values?: unknown[]): Promise<{ rows: Array<{ locked: boolean }> }> {
    this.queries.push({ text, values });
    if (text.includes("pg_try_advisory_lock")) {
      if (this.errorOnLock) throw this.errorOnLock;
      return { rows: [{ locked: this.lockResult }] };
    }
    if (text.includes("pg_advisory_unlock")) {
      if (this.errorOnUnlock) throw this.errorOnUnlock;
      return { rows: [{ locked: true }] };
    }
    throw new Error(`requête inattendue: ${text}`);
  }

  release(error?: Error | boolean): void {
    this.releases.push(error);
  }
}

function fakePool(client: FakeClient): Pool {
  return { connect: async () => client as unknown as PoolClient } as unknown as Pool;
}

describe("tryAcquireAdvisoryLock", () => {
  it("acquiert le verrou de session et le libère une seule fois", async () => {
    const client = new FakeClient();
    const lock = await tryAcquireAdvisoryLock(fakePool(client), 33001n);
    expect(lock).not.toBeNull();
    expect(client.queries).toEqual([
      { text: "SELECT pg_try_advisory_lock($1::bigint) AS locked", values: ["33001"] },
    ]);
    expect(client.releases).toEqual([]);

    await lock?.release();
    await lock?.release();

    expect(client.queries).toEqual([
      { text: "SELECT pg_try_advisory_lock($1::bigint) AS locked", values: ["33001"] },
      { text: "SELECT pg_advisory_unlock($1::bigint)", values: ["33001"] },
    ]);
    expect(client.releases).toEqual([undefined]);
  });

  it("retourne null et rend la connexion si le verrou est déjà pris", async () => {
    const client = new FakeClient();
    client.lockResult = false;
    const lock = await tryAcquireAdvisoryLock(fakePool(client), 7n);
    expect(lock).toBeNull();
    expect(client.releases).toEqual([undefined]);
  });

  it("jette la connexion si la tentative de verrou échoue", async () => {
    const client = new FakeClient();
    const error = new Error("connexion perdue");
    client.errorOnLock = error;
    await expect(tryAcquireAdvisoryLock(fakePool(client), 7n)).rejects.toBe(error);
    expect(client.releases).toEqual([error]);
  });

  it("jette la connexion si la libération échoue", async () => {
    const client = new FakeClient();
    const lock = await tryAcquireAdvisoryLock(fakePool(client), 7n);
    const error = new Error("déconnexion");
    client.errorOnUnlock = error;
    await expect(lock?.release()).rejects.toBe(error);
    expect(client.releases).toEqual([error]);
  });

  it("signale la perte de connexion et refuse le retour au pool", async () => {
    const client = new FakeClient();
    const lock = await tryAcquireAdvisoryLock(fakePool(client), 7n);
    const lost: Error[] = [];
    lock?.onLost((error) => lost.push(error));

    const error = new Error("connexion perdue");
    client.emitError(error);
    client.emitError(new Error("seconde erreur ignorée"));

    expect(lost).toEqual([error]);
    await expect(lock?.release()).rejects.toBe(error);
    expect(client.queries).toHaveLength(1);
    expect(client.releases).toEqual([error]);
  });

  it("signale immédiatement la perte à un auditeur tardif", async () => {
    const client = new FakeClient();
    const lock = await tryAcquireAdvisoryLock(fakePool(client), 7n);
    const error = new Error("connexion perdue");
    client.emitError(error);

    const lost: Error[] = [];
    lock?.onLost((cause) => lost.push(cause));

    expect(lost).toEqual([error]);
    await expect(lock?.release()).rejects.toBe(error);
  });
});
