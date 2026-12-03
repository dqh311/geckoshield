import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  MissingConfigError,
  UpstreamRateLimitError,
  UpstreamSchemaError,
  fetchWithTimeout,
  parseRetryAfterSeconds,
} from "@/lib/cache";

if (typeof window !== "undefined") {
  throw new Error("src/lib/coingecko.ts must only run on the server.");
}

export type CoinGeckoTier = "pro" | "demo";

export interface DexPoolSummary {
  address: string;
  name: string;
  dexName: string;
  baseSymbol: string | null;
  quoteSymbol: string | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  createdAt: string | null;
}

export interface TokenMarketData {
  available: true;
  source: "simple_and_onchain" | "simple_only" | "onchain_only";
  name: string | null;
  symbol: string | null;
  imageUrl: string | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  priceChange24hPct: number | null;
  oldestPoolCreatedAt: string | null;
  topPools: DexPoolSummary[];
}

const PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const DEMO_BASE_URL = "https://api.coingecko.com/api/v3";

const detectedTierByKey = new Map<string, CoinGeckoTier>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function parseNonNegativeDecimal(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseSignedDecimal(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function getApiKeyOrThrow(): string {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    throw new MissingConfigError(
      "Server configuration error: COINGECKO_API_KEY is missing. Copy .env.example to .env and configure a valid CoinGecko API key."
    );
  }
  return apiKey;
}

function getConfiguredTierMode(): "pro" | "demo" | "auto" {
  const raw = process.env.COINGECKO_API_TIER?.trim().toLowerCase();
  if (raw === "pro" || raw === "demo") {
    return raw;
  }
  return "auto";
}

function buildTierRequest(
  tier: CoinGeckoTier,
  pathAndQuery: string,
  apiKey: string
): { url: string; headers: Record<string, string> } {
  const baseUrl = tier === "pro" ? PRO_BASE_URL : DEMO_BASE_URL;
  const headerName = tier === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";
  return {
    url: `${baseUrl}${pathAndQuery}`,
    headers: {
      accept: "application/json",
      [headerName]: apiKey,
    },
  };
}

function extractCoinGeckoErrorCode(parsedBody: unknown): number | null {
  if (!isRecord(parsedBody)) return null;
  if (typeof parsedBody.error_code === "number") {
    return parsedBody.error_code;
  }
  if (isRecord(parsedBody.status) && typeof parsedBody.status.error_code === "number") {
    return parsedBody.status.error_code;
  }
  return null;
}

type CoinGeckoFetchResult =
  | { status: "ok"; data: unknown }
  | { status: "not_found" };

async function coinGeckoGet(pathAndQuery: string): Promise<CoinGeckoFetchResult> {
  const apiKey = getApiKeyOrThrow();
  const tierMode = getConfiguredTierMode();

  let primaryTier: CoinGeckoTier;
  if (tierMode === "pro" || tierMode === "demo") {
    primaryTier = tierMode;
  } else {
    primaryTier = detectedTierByKey.get(apiKey) ?? "pro";
  }

  const attempt = async (
    tier: CoinGeckoTier
  ): Promise<{
    httpStatus: number;
    parsedBody: unknown;
    retryAfter: number;
  }> => {
    const req = buildTierRequest(tier, pathAndQuery, apiKey);
    const response = await fetchWithTimeout(
      req.url,
      {
        method: "GET",
        headers: req.headers,
        cache: "no-store",
      },
      DEFAULT_UPSTREAM_TIMEOUT_MS
    );

    if (response.status === 429) {
      const retryAfter = parseRetryAfterSeconds(
        response.headers.get("retry-after"),
        15
      );
      throw new UpstreamRateLimitError(
        retryAfter,
        `CoinGecko API rate limit reached. Please retry in ${retryAfter} seconds.`
      );
    }

    const rawText = await response.text();
    let parsedBody: unknown = null;
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText) as unknown;
      } catch {
        if (response.ok) {
          throw new UpstreamSchemaError(
            "CoinGecko returned malformed JSON for a 200 OK response."
          );
        }
      }
    }

    return {
      httpStatus: response.status,
      parsedBody,
      retryAfter: parseRetryAfterSeconds(response.headers.get("retry-after"), 15),
    };
  };

  let res = await attempt(primaryTier);
  let activeTier = primaryTier;

  // Handle Pro <-> Demo tier/base-URL mismatch cleanly without leaking API keys
  const errorCode = extractCoinGeckoErrorCode(res.parsedBody);

  const shouldTryDemoFallback =
    primaryTier === "pro" &&
    tierMode !== "pro" &&
    (res.httpStatus === 400 || res.httpStatus === 401 || res.httpStatus === 403) &&
    errorCode !== 10002;

  const shouldTryProFallback =
    primaryTier === "demo" &&
    tierMode !== "demo" &&
    res.httpStatus === 400 &&
    errorCode === 10010;

  if (shouldTryDemoFallback) {
    res = await attempt("demo");
    activeTier = "demo";
  } else if (shouldTryProFallback) {
    res = await attempt("pro");
    activeTier = "pro";
  }

  if (res.httpStatus === 404) {
    if (tierMode === "auto") {
      detectedTierByKey.set(apiKey, activeTier);
    }
    return { status: "not_found" };
  }

  if (res.httpStatus === 401 || res.httpStatus === 403) {
    throw new MissingConfigError(
      "CoinGecko API authentication failed. Verify COINGECKO_API_KEY and COINGECKO_API_TIER in .env."
    );
  }

  if (res.httpStatus < 200 || res.httpStatus >= 300) {
    const fallbackCode = extractCoinGeckoErrorCode(res.parsedBody);
    throw new UpstreamSchemaError(
      `CoinGecko API returned HTTP ${res.httpStatus}${fallbackCode !== null ? ` (error code ${fallbackCode})` : ""}.`
    );
  }

  if (tierMode === "auto") {
    detectedTierByKey.set(apiKey, activeTier);
  }

  return { status: "ok", data: res.parsedBody };
}

interface SimpleTokenPriceEntry {
  usd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
}

async function fetchSimpleTokenPrice(
  mint: string
): Promise<SimpleTokenPriceEntry | null> {
  const path = `/simple/token_price/solana?contract_addresses=${encodeURIComponent(
    mint
  )}&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true`;

  const result = await coinGeckoGet(path);
  if (result.status === "not_found") {
    return null;
  }

  if (!isRecord(result.data)) {
    throw new UpstreamSchemaError(
      "Unexpected CoinGecko /simple/token_price/solana response format."
    );
  }

  // Index strictly by canonical Base58 mint (never .toLowerCase() or Object.values fallback)
  const entry = result.data[mint];
  if (!entry) {
    return null;
  }

  if (!isRecord(entry)) {
    throw new UpstreamSchemaError(
      "Unexpected token entry shape in CoinGecko /simple/token_price/solana."
    );
  }

  const usd = parseNonNegativeDecimal(entry.usd);
  const volume24hUsd = parseNonNegativeDecimal(entry.usd_24h_vol);
  const priceChange24hPct = parseSignedDecimal(entry.usd_24h_change);

  if (usd === null && volume24hUsd === null && priceChange24hPct === null) {
    return null;
  }

  return { usd, volume24hUsd, priceChange24hPct };
}

interface OnchainTokenInfo {
  name: string | null;
  symbol: string | null;
  imageUrl: string | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
}

async function fetchOnchainTokenInfo(
  mint: string
): Promise<OnchainTokenInfo | null> {
  const path = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`;
  const result = await coinGeckoGet(path);
  if (result.status === "not_found") {
    return null;
  }

  if (!isRecord(result.data) || !isRecord(result.data.data)) {
    throw new UpstreamSchemaError(
      "Unexpected CoinGecko /onchain/networks/solana/tokens response format."
    );
  }

  const tokenData = result.data.data;
  if (!isRecord(tokenData.attributes)) {
    throw new UpstreamSchemaError(
      "CoinGecko Onchain token payload is missing attributes."
    );
  }

  const attrs = tokenData.attributes;
  const volumeObj = isRecord(attrs.volume_usd) ? attrs.volume_usd : null;

  return {
    name: typeof attrs.name === "string" && attrs.name.trim() ? attrs.name.trim() : null,
    symbol:
      typeof attrs.symbol === "string" && attrs.symbol.trim()
        ? attrs.symbol.trim()
        : null,
    imageUrl: parseHttpsUrl(attrs.image_url),
    priceUsd: parseNonNegativeDecimal(attrs.price_usd),
    volume24hUsd: volumeObj ? parseNonNegativeDecimal(volumeObj.h24) : null,
  };
}

interface OnchainPoolsResult {
  pools: DexPoolSummary[];
  totalPoolLiquidityUsd: number | null;
  oldestPoolCreatedAt: string | null;
  topPoolPriceChange24hPct: number | null;
  topPoolVolume24hUsd: number | null;
  topPoolBasePriceUsd: number | null;
}

async function fetchOnchainTokenPools(
  mint: string
): Promise<OnchainPoolsResult | null> {
  const path = `/onchain/networks/solana/tokens/${encodeURIComponent(
    mint
  )}/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_liquidity_desc&page=1`;

  const result = await coinGeckoGet(path);
  if (result.status === "not_found") {
    return null;
  }

  if (!isRecord(result.data) || !Array.isArray(result.data.data)) {
    throw new UpstreamSchemaError(
      "Unexpected CoinGecko /onchain/networks/solana/tokens/{address}/pools response format."
    );
  }

  const rawPools = result.data.data;
  if (rawPools.length === 0) {
    return null;
  }

  const includedMap = new Map<string, Record<string, unknown>>();
  if (Array.isArray(result.data.included)) {
    for (const item of result.data.included) {
      if (isRecord(item) && typeof item.id === "string" && isRecord(item.attributes)) {
        includedMap.set(item.id, item.attributes);
      }
    }
  }

  const pools: DexPoolSummary[] = [];
  let liquiditySum = 0;
  let liquidityCount = 0;
  let oldestIso: string | null = null;
  let oldestMs = Infinity;

  for (const rawPool of rawPools) {
    if (!isRecord(rawPool) || !isRecord(rawPool.attributes)) {
      throw new UpstreamSchemaError(
        "CoinGecko Onchain pool entry is missing attributes."
      );
    }

    const attrs = rawPool.attributes;
    const rels = isRecord(rawPool.relationships) ? rawPool.relationships : null;

    const getRelId = (key: string): string | null => {
      if (!rels) return null;
      const rel = rels[key];
      if (isRecord(rel) && isRecord(rel.data) && typeof rel.data.id === "string") {
        return rel.data.id;
      }
      return null;
    };

    const dexId = getRelId("dex");
    const baseTokenId = getRelId("base_token");
    const quoteTokenId = getRelId("quote_token");

    const dexAttrs = dexId ? includedMap.get(dexId) : undefined;
    const baseAttrs = baseTokenId ? includedMap.get(baseTokenId) : undefined;
    const quoteAttrs = quoteTokenId ? includedMap.get(quoteTokenId) : undefined;

    const reserveUsd = parseNonNegativeDecimal(attrs.reserve_in_usd);
    if (reserveUsd !== null) {
      liquiditySum += reserveUsd;
      liquidityCount += 1;
    }

    const volumeObj = isRecord(attrs.volume_usd) ? attrs.volume_usd : null;
    const volume24hUsd = volumeObj ? parseNonNegativeDecimal(volumeObj.h24) : null;

    const pctObj = isRecord(attrs.price_change_percentage)
      ? attrs.price_change_percentage
      : null;
    const priceChange24hPct = pctObj ? parseSignedDecimal(pctObj.h24) : null;

    const createdAt =
      typeof attrs.pool_created_at === "string" && attrs.pool_created_at.trim()
        ? attrs.pool_created_at.trim()
        : null;

    if (createdAt) {
      const ms = Date.parse(createdAt);
      if (Number.isFinite(ms) && ms < oldestMs) {
        oldestMs = ms;
        oldestIso = createdAt;
      }
    }

    const dexName =
      dexAttrs && typeof dexAttrs.name === "string"
        ? dexAttrs.name
        : dexId ?? "DEX Pool";

    const address =
      typeof attrs.address === "string" && attrs.address.trim()
        ? attrs.address.trim()
        : typeof rawPool.id === "string"
          ? rawPool.id
          : "unknown";

    const name =
      typeof attrs.name === "string" && attrs.name.trim()
        ? attrs.name.trim()
        : "Pool";

    pools.push({
      address,
      name,
      dexName,
      baseSymbol:
        baseAttrs && typeof baseAttrs.symbol === "string" ? baseAttrs.symbol : null,
      quoteSymbol:
        quoteAttrs && typeof quoteAttrs.symbol === "string" ? quoteAttrs.symbol : null,
      reserveUsd,
      volume24hUsd,
      priceChange24hPct,
      createdAt,
    });
  }

  const firstRaw = rawPools[0];
  const firstAttrs =
    isRecord(firstRaw) && isRecord(firstRaw.attributes) ? firstRaw.attributes : null;

  return {
    pools: pools.slice(0, 5),
    totalPoolLiquidityUsd: liquidityCount > 0 ? liquiditySum : null,
    oldestPoolCreatedAt: oldestIso,
    topPoolPriceChange24hPct: pools[0]?.priceChange24hPct ?? null,
    topPoolVolume24hUsd: pools[0]?.volume24hUsd ?? null,
    topPoolBasePriceUsd: firstAttrs
      ? parseNonNegativeDecimal(firstAttrs.token_price_usd)
      : null,
  };
}

export async function fetchTokenMarketData(
  mint: string
): Promise<TokenMarketData | null> {
  // Validate key before launching parallel requests
  getApiKeyOrThrow();

  // Execute /simple/token_price first; always supplement/fallback with Onchain token + pools
  // so long-tail tokens unlisted in /simple/token_price still surface DEX pool metrics.
  const simple = await fetchSimpleTokenPrice(mint);
  const [onchainToken, onchainPools] = await Promise.all([
    fetchOnchainTokenInfo(mint),
    fetchOnchainTokenPools(mint),
  ]);

  const hasSimple = simple !== null;
  const hasOnchain = onchainToken !== null || onchainPools !== null;

  if (!hasSimple && !hasOnchain) {
    return null;
  }

  const source: TokenMarketData["source"] =
    hasSimple && hasOnchain
      ? "simple_and_onchain"
      : hasSimple
        ? "simple_only"
        : "onchain_only";

  const priceUsd =
    simple?.usd ??
    onchainToken?.priceUsd ??
    onchainPools?.topPoolBasePriceUsd ??
    null;

  const volume24hUsd =
    simple?.volume24hUsd ??
    onchainToken?.volume24hUsd ??
    onchainPools?.topPoolVolume24hUsd ??
    null;

  const priceChange24hPct =
    simple?.priceChange24hPct ?? onchainPools?.topPoolPriceChange24hPct ?? null;

  return {
    available: true,
    source,
    name: onchainToken?.name ?? null,
    symbol: onchainToken?.symbol ?? null,
    imageUrl: onchainToken?.imageUrl ?? null,
    priceUsd,
    volume24hUsd,
    liquidityUsd: onchainPools?.totalPoolLiquidityUsd ?? null,
    priceChange24hPct,
    oldestPoolCreatedAt: onchainPools?.oldestPoolCreatedAt ?? null,
    topPools: onchainPools?.pools ?? [],
  };
}

export interface CoinGeckoTopHolder {
  address: string;
  label: string | null;
  amountRaw: string;
  amountFormatted: string;
  sharePct: number | null;
}

export interface CoinGeckoTopHoldersResult {
  top10HolderPct: number | null;
  topHolders: CoinGeckoTopHolder[];
}

function formatHolderAmount(raw: unknown): string {
  const num = parseNonNegativeDecimal(raw);
  if (num === null) return "Unavailable";
  if (num >= 1) {
    return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  return num.toPrecision(4);
}

export async function fetchOnchainTopHolders(
  mint: string
): Promise<CoinGeckoTopHoldersResult | null> {
  try {
    const path = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_holders`;
    const result = await coinGeckoGet(path);
    if (result.status === "not_found") {
      return null;
    }

    if (
      !isRecord(result.data) ||
      !isRecord(result.data.data) ||
      !isRecord(result.data.data.attributes) ||
      !Array.isArray(result.data.data.attributes.holders)
    ) {
      return null;
    }

    const rawHolders = result.data.data.attributes.holders.slice(0, 10);
    if (rawHolders.length === 0) {
      return null;
    }

    let pctSum = 0;
    let pctCount = 0;
    const topHolders: CoinGeckoTopHolder[] = [];

    for (const item of rawHolders) {
      if (!isRecord(item) || typeof item.address !== "string" || !item.address.trim()) {
        continue;
      }
      const sharePct = parseNonNegativeDecimal(item.percentage);
      if (sharePct !== null) {
        pctSum += sharePct;
        pctCount += 1;
      }
      const label =
        typeof item.label === "string" && item.label.trim() ? item.label.trim() : null;
      const amountRaw =
        typeof item.amount === "string"
          ? item.amount
          : typeof item.amount === "number"
            ? String(item.amount)
            : "0";

      topHolders.push({
        address: item.address.trim(),
        label,
        amountRaw,
        amountFormatted: formatHolderAmount(item.amount),
        sharePct: sharePct !== null ? Math.round(sharePct * 100) / 100 : null,
      });
    }

    if (topHolders.length === 0) {
      return null;
    }

    return {
      top10HolderPct: pctCount > 0 ? Math.min(100, Math.round(pctSum * 100) / 100) : null,
      topHolders,
    };
  } catch {
    // Gracefully return null if /top_holders is unavailable on a lower tier or unindexed token
    return null;
  }
}

export const MAX_BATCH_MINTS = 100;

export async function fetchBatchTokenPrices(
  mints: string[]
): Promise<Record<string, number | null>> {
  getApiKeyOrThrow();

  const uniqueMints = Array.from(new Set(mints.map((m) => m.trim()).filter(Boolean))).slice(
    0,
    MAX_BATCH_MINTS
  );
  const prices: Record<string, number | null> = {};
  for (const mint of uniqueMints) {
    prices[mint] = null;
  }

  const CHUNK_SIZE = 50;
  for (let i = 0; i < uniqueMints.length; i += CHUNK_SIZE) {
    const chunk = uniqueMints.slice(i, i + CHUNK_SIZE);
    const joined = chunk.map((m) => encodeURIComponent(m)).join(",");
    const path = `/simple/token_price/solana?contract_addresses=${joined}&vs_currencies=usd`;

    const result = await coinGeckoGet(path);
    if (result.status === "not_found") {
      continue;
    }

    if (!isRecord(result.data)) {
      throw new UpstreamSchemaError(
        "Unexpected CoinGecko batched /simple/token_price/solana response format."
      );
    }

    for (const mint of chunk) {
      const entry = result.data[mint];
      if (isRecord(entry)) {
        prices[mint] = parseNonNegativeDecimal(entry.usd);
      }
    }
  }

  return prices;
}
