import type { Pool, PoolClient } from "pg";

export type LockLostListener = (error: Error) => void;

export interface HeldAdvisoryLock {
  readonly lockId: bigint;
  release(): Promise<void>;
  onLost(listener: LockLostListener): void;
}

class PgAdvisoryLock implements HeldAdvisoryLock {
  private released = false;
  private lostError: Error | null = null;
  private readonly listeners = new Set<LockLostListener>();

  private readonly handleClientError = (error: Error): void => {
    if (this.lostError !== null) return;
    const normalized = error instanceof Error ? error : new Error(String(error));
    this.lostError = normalized;
    for (const listener of this.listeners) listener(normalized);
  };

  constructor(
    private readonly client: PoolClient,
    readonly lockId: bigint,
  ) {
    this.client.on("error", this.handleClientError);
  }

  onLost(listener: LockLostListener): void {
    if (this.lostError !== null) {
      listener(this.lostError);
      return;
    }
    this.listeners.add(listener);
  }

  async release(): Promise<void> {
    if (this.released) return;
    this.released = true;
    let failure: unknown = this.lostError;
    try {
      if (failure === null) {
        await this.client.query("SELECT pg_advisory_unlock($1::bigint)", [
          this.lockId.toString(),
        ]);
      }
    } catch (error) {
      failure = error;
    } finally {
      this.client.removeListener("error", this.handleClientError);
      this.listeners.clear();
    }
    if (failure !== null) {
      // Ne jamais remettre en pool une connexion dont le verrou est incertain.
      const error = failure instanceof Error ? failure : new Error(String(failure));
      this.client.release(error);
      throw error;
    }
    this.client.release();
  }
}

/**
 * Verrou consultatif PostgreSQL de session : la connexion reste réservée
 * tant que l'indexeur tourne, et le serveur libère le verrou si elle tombe.
 */
export async function tryAcquireAdvisoryLock(
  pool: Pool,
  lockId: bigint,
): Promise<HeldAdvisoryLock | null> {
  const client = await pool.connect();
  let socketError: Error | null = null;
  const onError = (error: Error): void => {
    socketError = error;
  };
  client.on("error", onError);
  try {
    const result = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1::bigint) AS locked",
      [lockId.toString()],
    );
    if (result.rows[0]?.locked === true) {
      client.removeListener("error", onError);
      return new PgAdvisoryLock(client, lockId);
    }
  } catch (error) {
    client.removeListener("error", onError);
    const failure =
      error instanceof Error ? error : (socketError ?? new Error(String(error)));
    client.release(failure);
    throw failure;
  }
  client.removeListener("error", onError);
  client.release();
  return null;
}
