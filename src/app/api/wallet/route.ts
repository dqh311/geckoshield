import { NextRequest, NextResponse } from "next/server";
import { TtlCache } from "@/lib/cache";
import { fetchBatchTokenPrices } from "@/lib/coingecko";
import {
  COINGECKO_ATTRIBUTION,
  WALLET_SCAN_TTL_MS,
  mapErrorToApiResponse,
} from "@/lib/scan";
import {
  fetchWalletTokenAccounts,
  validateSolanaAddress,
  type TokenProgramLabel,
} from "@/lib/solana";

export const dynamic = "force-dynamic";

export interface WalletTokenHolding {
  mint: string;
  program: TokenProgramLabel;
  balanceRaw: string;
  balanceFormatted: string;
  decimals: number;
  priceUsd: number | null;
  valueUsd: number | null;
}

interface WalletScanPayload {
  address: string;
  empty: boolean;
  totalAccounts: number;
  tokens: WalletTokenHolding[];
  marketEnriched: boolean;
  attribution: typeof COINGECKO_ATTRIBUTION;
}

const walletCache = new TtlCache<WalletScanPayload>(500);

function computeUsdValue(
  balanceRaw: string,
  decimals: number,
  priceUsd: number | null
): number | null {
  if (priceUsd === null || !Number.isFinite(priceUsd)) {
    return null;
  }
  const numericBalance = Number(balanceRaw) / Math.pow(10, decimals);
  if (!Number.isFinite(numericBalance)) {
    return null;
  }
  const value = numericBalance * priceUsd;
  return Number.isFinite(value) ? value : null;
}

async function runWalletScan(rawAddress: string) {
  const walletPubkey = validateSolanaAddress(rawAddress, "Solana wallet address");
  const canonicalAddress = walletPubkey.toBase58();

  const { value, cachedAt, cacheHit } = await walletCache.getOrLoad(
    `wallet:${canonicalAddress}`,
    WALLET_SCAN_TTL_MS,
    async () => {
      const accounts = await fetchWalletTokenAccounts(canonicalAddress);

      if (accounts.length === 0) {
        return {
          address: canonicalAddress,
          empty: true,
          totalAccounts: 0,
          tokens: [],
          marketEnriched: false,
          attribution: COINGECKO_ATTRIBUTION,
        };
      }

      const pricesByMint = await fetchBatchTokenPrices(
        accounts.map((acc) => acc.mint)
      );

      const tokens: WalletTokenHolding[] = accounts.map((acc) => {
        const priceUsd = pricesByMint[acc.mint] ?? null;
        const valueUsd = computeUsdValue(acc.balanceRaw, acc.decimals, priceUsd);
        return {
          mint: acc.mint,
          program: acc.program,
          balanceRaw: acc.balanceRaw,
          balanceFormatted: acc.balanceFormatted,
          decimals: acc.decimals,
          priceUsd,
          valueUsd,
        };
      });

      tokens.sort((a, b) => {
        if (a.valueUsd !== null && b.valueUsd !== null) {
          return b.valueUsd - a.valueUsd;
        }
        if (a.valueUsd !== null) return -1;
        if (b.valueUsd !== null) return 1;
        return a.mint.localeCompare(b.mint);
      });

      return {
        address: canonicalAddress,
        empty: false,
        totalAccounts: tokens.length,
        tokens,
        marketEnriched: true,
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

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const address = request.nextUrl.searchParams.get("address") ?? "";
    const result = await runWalletScan(address);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapErrorToApiResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON containing a wallet address.", code: "INVALID_ADDRESS" },
        { status: 400 }
      );
    }

    const address =
      typeof body === "object" && body !== null && "address" in body
        ? String((body as { address: unknown }).address ?? "")
        : "";

    const result = await runWalletScan(address);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapErrorToApiResponse(error);
  }
}
