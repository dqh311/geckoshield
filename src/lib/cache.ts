export class MissingConfigError extends Error {
  readonly status = 500;
  readonly code = "CONFIG_ERROR" as const;

  constructor(message = "Server configuration error: COINGECKO_API_KEY is missing.") {
    super(message);
    this.name = "MissingConfigError";
  }
}

export class InvalidAddressError extends Error {
  readonly status = 400;
  readonly code = "INVALID_ADDRESS" as const;

  constructor(message = "Please enter a valid Solana Base58 address.") {
    super(message);
    this.name = "InvalidAddressError";
  }
}

export class UpstreamRateLimitError extends Error {
  readonly status = 429;
  readonly code = "RATE_LIMITED" as const;
  readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds = 15,
    message = "Upstream data provider is temporarily busy. Please wait and try again."
  ) {
    super(message);
    this.name = "UpstreamRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class UpstreamTimeoutError extends Error {
  readonly status = 504;
  readonly code = "UPSTREAM_TIMEOUT" as const;

  constructor(message = "Request timed out after 8000ms while waiting for upstream data.") {
    super(message);
    this.name = "UpstreamTimeoutError";
  }
}

export class UpstreamSchemaError extends Error {
  readonly status = 502;
  readonly code = "UPSTREAM_SCHEMA_ERROR" as const;

  constructor(message = "Upstream returned an unexpected response format.") {
    super(message);
    this.name = "UpstreamSchemaError";
  }
}

export function parseRetryAfterSeconds(
  headerValue: string | null,
  fallbackSeconds = 15
): number {
  if (!headerValue) return fallbackSeconds;
  const trimmed = headerValue.trim();
  if (!trimmed) return fallbackSeconds;

  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const asNumeric = Number(trimmed);
    if (Number.isFinite(asNumeric) && asNumeric > 0) {
      return Math.max(1, Math.ceil(asNumeric));
    }
    return fallbackSeconds;
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const diffSeconds = Math.ceil((parsedDate - Date.now()) / 1000);
    return Math.max(1, diffSeconds);
  }

  return fallbackSeconds;
}

export const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;

export async function fetchWithTimeout(
  url: string | URL | RequestInfo,
  init: RequestInit = {},
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const externalSignal = init.signal;
  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new UpstreamTimeoutError(
        `Upstream request timed out after ${timeoutMs}ms.`
      );
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new UpstreamTimeoutError(
        `Upstream request was aborted after ${timeoutMs}ms.`
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

interface CacheEntry<T> {
  value: T;
  cachedAt: string;
  expiresAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<{ value: T; cachedAt: string }>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = maxEntries;
  }

  get(key: string): { value: T; cachedAt: string } | null {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }

    // Refresh insertion order for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return { value: entry.value, cachedAt: entry.cachedAt };
  }

  set(key: string, value: T, ttlMs: number): { value: T; cachedAt: string } {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    const cachedAt = new Date().toISOString();
    this.store.set(key, {
      value,
      cachedAt,
      expiresAt: Date.now() + ttlMs,
    });
    return { value, cachedAt };
  }

  async getOrLoad(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>
  ): Promise<{ value: T; cachedAt: string; cacheHit: boolean }> {
    const hit = this.get(key);
    if (hit) {
      return { value: hit.value, cachedAt: hit.cachedAt, cacheHit: true };
    }

    const existingPromise = this.inflight.get(key);
    if (existingPromise) {
      const result = await existingPromise;
      return { value: result.value, cachedAt: result.cachedAt, cacheHit: false };
    }

    const promise = (async () => {
      const loaded = await loader();
      return this.set(key, loaded, ttlMs);
    })();

    this.inflight.set(key, promise);
    try {
      const result = await promise;
      return { value: result.value, cachedAt: result.cachedAt, cacheHit: false };
    } finally {
      this.inflight.delete(key);
    }
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }
}
