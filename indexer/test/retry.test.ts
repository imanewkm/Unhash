import { describe, expect, it } from "vitest";
import { isRetryableRpcError, retryDelayMs, withRetry } from "../src/retry.js";

describe("withRetry", () => {
  it("réussit sans dormir du premier coup", async () => {
    const delays: number[] = [];
    const result = await withRetry(async () => "ok", {
      maxRetries: 3,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    expect(result).toBe("ok");
    expect(delays).toEqual([]);
  });

  it("retente avec un délai exponentiel plafonné", async () => {
    let attempts = 0;
    const delays: number[] = [];
    const retries: Array<[number, number]> = [];
    const result = await withRetry(
      async () => {
        attempts += 1;
        if (attempts < 4) throw new Error(`échec ${attempts}`);
        return "ok";
      },
      {
        maxRetries: 3,
        baseDelayMs: 100,
        maxDelayMs: 250,
        sleep: async (ms) => {
          delays.push(ms);
        },
        onRetry: (_error, attempt, delayMs) => {
          retries.push([attempt, delayMs]);
        },
      },
    );
    expect(result).toBe("ok");
    expect(attempts).toBe(4);
    expect(delays).toEqual([100, 200, 250]);
    expect(retries).toEqual([
      [1, 100],
      [2, 200],
      [3, 250],
    ]);
  });

  it("s'arrête après maxRetries et propage la dernière erreur", async () => {
    let attempts = 0;
    const delays: number[] = [];
    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw new Error(`échec ${attempts}`);
        },
        {
          maxRetries: 2,
          baseDelayMs: 1,
          sleep: async (ms) => {
            delays.push(ms);
          },
        },
      ),
    ).rejects.toThrow("échec 3");
    expect(attempts).toBe(3);
    expect(delays).toEqual([1, 2]);
  });

  it("ne retente pas une erreur non retryable", async () => {
    let attempts = 0;
    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw new Error("déterministe");
        },
        { maxRetries: 5, isRetryable: () => false },
      ),
    ).rejects.toThrow("déterministe");
    expect(attempts).toBe(1);
  });

  it("calcule le délai avec un exposant borné", () => {
    expect(retryDelayMs(1, 250, 5000)).toBe(250);
    expect(retryDelayMs(2, 250, 5000)).toBe(500);
    expect(retryDelayMs(10, 250, 5000)).toBe(5000);
  });
});

describe("isRetryableRpcError", () => {
  it("retente les erreurs réseau, timeouts, 408/429 et 5xx", () => {
    expect(isRetryableRpcError(Object.assign(new Error("timeout"), { name: "TimeoutError" }))).toBe(
      true,
    );
    expect(isRetryableRpcError({ status: 429 })).toBe(true);
    expect(isRetryableRpcError({ status: 503 })).toBe(true);
    expect(isRetryableRpcError({ code: "ECONNREFUSED" })).toBe(true);
    expect(isRetryableRpcError({ code: -32000 })).toBe(true);
  });

  it("ne retente pas les erreurs déterministes", () => {
    expect(isRetryableRpcError({ status: 400 })).toBe(false);
    expect(isRetryableRpcError({ status: 404 })).toBe(false);
    expect(isRetryableRpcError({ code: -32602 })).toBe(false);
    expect(isRetryableRpcError({ name: "BlockNotFoundError" })).toBe(false);
    expect(isRetryableRpcError({ name: "InvalidParamsRpcError" })).toBe(false);
  });
});
