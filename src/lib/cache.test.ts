import { describe, expect, it, vi } from "vitest";
import {
  TtlCache,
  UpstreamTimeoutError,
  fetchWithTimeout,
  parseRetryAfterSeconds,
} from "@/lib/cache";

describe("parseRetryAfterSeconds", () => {
  it("parses numeric seconds and falls back cleanly on missing/invalid headers", () => {
    expect(parseRetryAfterSeconds("34")).toBe(34);
    expect(parseRetryAfterSeconds("0", 15)).toBe(15);
    expect(parseRetryAfterSeconds(null, 15)).toBe(15);
    expect(parseRetryAfterSeconds("invalid-value", 20)).toBe(20);
  });
});

describe("TtlCache", () => {
  it("deduplicates concurrent inflight loads and caches successful results only", async () => {
    const cache = new TtlCache<string>(10);
    let calls = 0;

    const loader = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return "ok";
    };

    const [a, b] = await Promise.all([
      cache.getOrLoad("k1", 5000, loader),
      cache.getOrLoad("k1", 5000, loader),
    ]);

    expect(calls).toBe(1);
    expect(a.value).toBe("ok");
    expect(b.value).toBe("ok");

    const hit = await cache.getOrLoad("k1", 5000, loader);
    expect(calls).toBe(1);
    expect(hit.cacheHit).toBe(true);
  });

  it("never caches rejected promises", async () => {
    const cache = new TtlCache<string>(10);
    let attempts = 0;

    await expect(
      cache.getOrLoad("err-key", 5000, async () => {
        attempts += 1;
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    const second = await cache.getOrLoad("err-key", 5000, async () => {
      attempts += 1;
      return "recovered";
    });

    expect(attempts).toBe(2);
    expect(second.value).toBe("recovered");
  });
});

describe("fetchWithTimeout", () => {
  it("throws UpstreamTimeoutError when upstream exceeds timeoutMs", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as typeof fetch;

    try {
      await expect(
        fetchWithTimeout("https://example.com/slow", {}, 25)
      ).rejects.toThrow(UpstreamTimeoutError);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
