import { NextResponse } from "next/server";
import {
  InvalidAddressError,
  MissingConfigError,
  TtlCache,
  UpstreamRateLimitError,
  UpstreamSchemaError,
  UpstreamTimeoutError,
} from "@/lib/cache";
import {
  fetchOnchainTopHolders,
  fetchTokenMarketData,
  type TokenMarketData,
} from "@/lib/coingecko";
import {
  evaluateTokenRisk,
  type TokenRiskAssessment,
} from "@/lib/scoring";
import {
  fetchTokenOnChainData,
  validateSolanaAddress,
  type TokenOnChainData,
} from "@/lib/solana";

export const COINGECKO_ATTRIBUTION = {
  text: "Market & pool data by CoinGecko",
  url: "https://www.coingecko.com/en/api",
} as const;

export const TOKEN_SCAN_TTL_MS = 60_000;
export const WALLET_SCAN_TTL_MS = 30_000;

export interface TokenScanPayload {
  mint: string;
  onChain: TokenOnChainData;
  market: TokenMarketData | null;
  assessment: TokenRiskAssessment;
  attribution: typeof COINGECKO_ATTRIBUTION;
}

export interface TokenScanResponse extends TokenScanPayload {
  cachedAt: string;
  cacheHit: boolean;
}

const scanCache = new TtlCache<TokenScanPayload>(500);

export async function runTokenScan(rawMint: string): Promise<TokenScanResponse> {
  const mintPubkey = validateSolanaAddress(rawMint, "Solana token mint address");
  const canonicalMint = mintPubkey.toBase58();

  const { value, cachedAt, cacheHit } = await scanCache.getOrLoad(
    `scan:${canonicalMint}`,
    TOKEN_SCAN_TTL_MS,
    async () => {
      const [rawOnChain, market] = await Promise.all([
        fetchTokenOnChainData(canonicalMint),
        fetchTokenMarketData(canonicalMint),
      ]);

      let onChain = rawOnChain;
      if (onChain.top10HolderPct === null) {
        const cgHolders = await fetchOnchainTopHolders(canonicalMint);
        if (cgHolders && cgHolders.topHolders.length > 0) {
          onChain = {
            ...onChain,
            top10HolderPct: cgHolders.top10HolderPct,
            topHolders: cgHolders.topHolders.map((h) => ({
              address: h.address,
              amountRaw: h.amountRaw,
              amountFormatted: h.amountFormatted,
              sharePct: h.sharePct,
            })),
          };
        }
      }

      const assessment = evaluateTokenRisk({
        mintAuthority: onChain.mintAuthority,
        freezeAuthority: onChain.freezeAuthority,
        top10HolderPct: onChain.top10HolderPct,
        liquidityUsd: market?.liquidityUsd ?? null,
        hasMarketData: market !== null,
      });

      return {
        mint: canonicalMint,
        onChain,
        market,
        assessment,
        attribution: COINGECKO_ATTRIBUTION,
      };
    }
  );

  return {
    ...value,
    cachedAt,
    cacheHit,
  };
}

export function mapErrorToApiResponse(error: unknown): NextResponse {
  if (error instanceof InvalidAddressError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 400 }
    );
  }

  if (error instanceof MissingConfigError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 500 }
    );
  }

  if (error instanceof UpstreamRateLimitError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        retryAfterSeconds: error.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(error.retryAfterSeconds),
        },
      }
    );
  }

  if (error instanceof UpstreamTimeoutError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 504 }
    );
  }

  if (error instanceof UpstreamSchemaError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: 502 }
    );
  }

  const message =
    error instanceof Error && error.message
      ? error.message
      : "Unexpected server error while processing your request.";

  return NextResponse.json(
    { error: message, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
