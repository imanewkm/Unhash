/**
 * Retry contrôlé pour les appels RPC. Le transport HTTP de viem est configuré
 * avec `retryCount: 0` afin que ce module reste seule source des tentatives.
 */

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  isRetryable?: (error: unknown) => boolean;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

const DEFAULT_BASE_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 5_000;

const NON_RETRYABLE_NAMES = new Set([
  "BlockNotFoundError",
  "InvalidParamsRpcError",
  "InvalidInputRpcError",
  "InvalidRequestRpcError",
  "MethodNotFoundRpcError",
  "UnsupportedProviderMethodError",
  "ChainMismatchError",
  "NormalizationError",
  "BlockConflictError",
]);

const NON_RETRYABLE_RPC_CODES = new Set([-32700, -32600, -32601, -32602]);

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Délai exponentiel pour une tentative 1-indexée (après le premier échec : base). */
export function retryDelayMs(
  attempt: number,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_DELAY_MS,
): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(maxDelayMs, baseDelayMs * 2 ** exponent);
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const isRetryable = options.isRetryable ?? (() => true);
  const totalAttempts = Math.max(0, options.maxRetries) + 1;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      if (attempt >= totalAttempts || !isRetryable(error)) throw error;
      const delayMs = retryDelayMs(attempt, baseDelayMs, maxDelayMs);
      options.onRetry?.(error, attempt, delayMs);
      await sleep(delayMs);
    }
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * Refuse les erreurs déterministes (4xx, méthodes inconnues, mauvais params)
 * et retente les erreurs réseau, timeouts, 408/429 et 5xx.
 */
export function isRetryableRpcError(error: unknown): boolean {
  const current = record(error);
  if (!current) return true;
  if (typeof current.name === "string" && NON_RETRYABLE_NAMES.has(current.name)) return false;

  const cause = record(current.cause);

  const status = typeof current.status === "number" ? current.status : undefined;
  if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }

  const code = current.code ?? cause?.code;
  if (typeof code === "number") {
    if (NON_RETRYABLE_RPC_CODES.has(code)) return false;
    if (code >= 400 && code < 500 && code !== 408 && code !== 429) return false;
  }

  return true;
}
