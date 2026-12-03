import { Connection, PublicKey } from "@solana/web3.js";
import {
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  InvalidAddressError,
  UpstreamRateLimitError,
  UpstreamSchemaError,
  fetchWithTimeout,
  parseRetryAfterSeconds,
} from "@/lib/cache";

export const SPL_TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);
export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";

export type TokenProgramLabel = "SPL Token" | "Token-2022";

export interface TopHolderSummary {
  address: string;
  amountRaw: string;
  amountFormatted: string;
  sharePct: number | null;
}

export interface TokenOnChainData {
  mint: string;
  program: TokenProgramLabel;
  decimals: number;
  supplyRaw: string;
  supplyFormatted: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPct: number | null;
  topHolders: TopHolderSummary[];
}

export interface WalletTokenAccount {
  mint: string;
  program: TokenProgramLabel;
  balanceRaw: string;
  balanceFormatted: string;
  decimals: number;
}

export function getSolanaRpcUrl(): string {
  const configured = process.env.SOLANA_RPC_URL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_SOLANA_RPC_URL;
}

export function validateSolanaAddress(
  raw: string | null | undefined,
  label = "Solana address"
): PublicKey {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new InvalidAddressError(`Please provide a ${label}.`);
  }

  const trimmed = raw.trim();
  if (trimmed.length > 64) {
    throw new InvalidAddressError(
      `Invalid ${label}: address exceeds maximum Solana Base58 length.`
    );
  }
  try {
    const pubkey = new PublicKey(trimmed);
    // Reject non-canonical encodings that re-encode differently
    if (pubkey.toBase58() !== trimmed) {
      throw new InvalidAddressError(
        `Invalid ${label}: "${trimmed}" is not a valid canonical Base58 public key.`
      );
    }
    return pubkey;
  } catch (error) {
    if (error instanceof InvalidAddressError) {
      throw error;
    }
    throw new InvalidAddressError(
      `Invalid ${label}: "${trimmed}" is not a valid Solana Base58 address.`
    );
  }
}

function createRpcFetch(): typeof fetch {
  return async (input, init) => {
    const response = await fetchWithTimeout(
      input,
      init,
      DEFAULT_UPSTREAM_TIMEOUT_MS
    );

    if (response.status === 429) {
      const retryAfter = parseRetryAfterSeconds(
        response.headers.get("retry-after"),
        15
      );
      throw new UpstreamRateLimitError(
        retryAfter,
        `Solana RPC is rate-limited. Please retry in ${retryAfter} seconds.`
      );
    }

    return response;
  };
}

export function createSolanaConnection(): Connection {
  return new Connection(getSolanaRpcUrl(), {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: createRpcFetch(),
  });
}

export function formatTokenAmount(rawAmount: bigint, decimals: number): string {
  if (decimals <= 0) {
    return rawAmount.toString();
  }

  const divisor = 10n ** BigInt(decimals);
  const whole = rawAmount / divisor;
  const remainder = rawAmount % divisor;

  if (remainder === 0n) {
    return whole.toLocaleString("en-US");
  }

  const padded = remainder.toString().padStart(decimals, "0");
  const trimmedFraction = padded.slice(0, Math.min(decimals, 6)).replace(/0+$/, "");
  if (!trimmedFraction) {
    return whole.toLocaleString("en-US");
  }

  return `${whole.toLocaleString("en-US")}.${trimmedFraction}`;
}

interface ParsedMintInfoPayload {
  type?: unknown;
  info?: {
    mintAuthority?: unknown;
    freezeAuthority?: unknown;
    supply?: unknown;
    decimals?: unknown;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function fetchTokenOnChainData(
  mintAddress: string,
  connection: Connection = createSolanaConnection()
): Promise<TokenOnChainData> {
  const mintPubkey = validateSolanaAddress(mintAddress, "Solana token mint address");
  const canonicalMint = mintPubkey.toBase58();

  const accountInfoResp = await connection.getParsedAccountInfo(mintPubkey, "confirmed");
  const accountValue = accountInfoResp.value;

  if (!accountValue) {
    throw new InvalidAddressError(
      `No Solana account exists at mint address ${canonicalMint}.`
    );
  }

  const ownerBase58 = accountValue.owner.toBase58();
  let program: TokenProgramLabel;
  if (ownerBase58 === SPL_TOKEN_PROGRAM_ID.toBase58()) {
    program = "SPL Token";
  } else if (ownerBase58 === TOKEN_2022_PROGRAM_ID.toBase58()) {
    program = "Token-2022";
  } else {
    throw new InvalidAddressError(
      `Address ${canonicalMint} is not an SPL Token or Token-2022 mint (owned by ${ownerBase58}).`
    );
  }

  if (!isRecord(accountValue.data) || !isRecord(accountValue.data.parsed)) {
    throw new UpstreamSchemaError(
      `Solana RPC returned unparsed account data for mint ${canonicalMint}.`
    );
  }

  const parsed = accountValue.data.parsed as ParsedMintInfoPayload;
  if (parsed.type !== "mint" || !isRecord(parsed.info)) {
    throw new InvalidAddressError(
      `Address ${canonicalMint} is a token account or program account, not a token mint.`
    );
  }

  const rawSupplyStr = parsed.info.supply;
  const decimalsVal = parsed.info.decimals;

  if (typeof rawSupplyStr !== "string" || !/^\d+$/.test(rawSupplyStr)) {
    throw new UpstreamSchemaError(
      `Solana RPC returned an invalid supply field for mint ${canonicalMint}.`
    );
  }
  if (typeof decimalsVal !== "number" || !Number.isInteger(decimalsVal) || decimalsVal < 0) {
    throw new UpstreamSchemaError(
      `Solana RPC returned an invalid decimals field for mint ${canonicalMint}.`
    );
  }

  const mintAuthority =
    typeof parsed.info.mintAuthority === "string" && parsed.info.mintAuthority.length > 0
      ? parsed.info.mintAuthority
      : null;

  const freezeAuthority =
    typeof parsed.info.freezeAuthority === "string" && parsed.info.freezeAuthority.length > 0
      ? parsed.info.freezeAuthority
      : null;

  const supplyRaw = BigInt(rawSupplyStr);

  // Fetch largest holders (top 20 returned by RPC; take top 10).
  // Solana public RPC aggressively returns HTTP 429 ("Too many requests for a specific RPC call")
  // or -32602 on high-supply mints for getTokenLargestAccounts; degrade gracefully so the caller
  // can fall back to CoinGecko Onchain top_holders without failing the mint scan.
  let topHolders: TopHolderSummary[] = [];
  let top10HolderPct: number | null = null;

  try {
    const largestResp = await connection.getTokenLargestAccounts(mintPubkey, "confirmed");
    const topAccounts = (largestResp.value ?? []).slice(0, 10);

    let top10RawSum = 0n;
    topHolders = topAccounts.map((entry) => {
      const amountBig = BigInt(entry.amount);
      top10RawSum += amountBig;

      const sharePct =
        supplyRaw > 0n
          ? Number((amountBig * 10_000n) / supplyRaw) / 100
          : null;

      return {
        address: entry.address.toBase58(),
        amountRaw: entry.amount,
        amountFormatted: formatTokenAmount(amountBig, decimalsVal),
        sharePct,
      };
    });

    top10HolderPct =
      supplyRaw > 0n
        ? Math.min(100, Number((top10RawSum * 10_000n) / supplyRaw) / 100)
        : null;
  } catch {
    topHolders = [];
    top10HolderPct = null;
  }

  return {
    mint: canonicalMint,
    program,
    decimals: decimalsVal,
    supplyRaw: rawSupplyStr,
    supplyFormatted: formatTokenAmount(supplyRaw, decimalsVal),
    mintAuthority,
    freezeAuthority,
    top10HolderPct,
    topHolders,
  };
}

interface ParsedTokenAccountInfo {
  mint?: unknown;
  tokenAmount?: {
    amount?: unknown;
    decimals?: unknown;
    uiAmountString?: unknown;
  };
}

export async function fetchWalletTokenAccounts(
  walletAddress: string,
  connection: Connection = createSolanaConnection()
): Promise<WalletTokenAccount[]> {
  const walletPubkey = validateSolanaAddress(walletAddress, "Solana wallet address");

  const [splResult, token2022Result] = await Promise.all([
    connection.getParsedTokenAccountsByOwner(
      walletPubkey,
      { programId: SPL_TOKEN_PROGRAM_ID },
      "confirmed"
    ),
    connection.getParsedTokenAccountsByOwner(
      walletPubkey,
      { programId: TOKEN_2022_PROGRAM_ID },
      "confirmed"
    ),
  ]);

  const byMint = new Map<string, { program: TokenProgramLabel; raw: bigint; decimals: number }>();

  const processBatch = (
    items: typeof splResult.value,
    program: TokenProgramLabel
  ) => {
    for (const item of items) {
      const data = item.account.data;
      if (!isRecord(data) || !isRecord(data.parsed) || !isRecord(data.parsed.info)) {
        continue;
      }
      const info = data.parsed.info as ParsedTokenAccountInfo;
      if (typeof info.mint !== "string" || !isRecord(info.tokenAmount)) {
        continue;
      }
      const rawAmountStr = info.tokenAmount.amount;
      const decimals = info.tokenAmount.decimals;
      if (
        typeof rawAmountStr !== "string" ||
        !/^\d+$/.test(rawAmountStr) ||
        typeof decimals !== "number"
      ) {
        continue;
      }

      const rawAmount = BigInt(rawAmountStr);
      if (rawAmount <= 0n) {
        continue;
      }

      const existing = byMint.get(info.mint);
      if (existing) {
        existing.raw += rawAmount;
      } else {
        byMint.set(info.mint, {
          program,
          raw: rawAmount,
          decimals,
        });
      }
    }
  };

  processBatch(splResult.value, "SPL Token");
  processBatch(token2022Result.value, "Token-2022");

  const accounts: WalletTokenAccount[] = [];
  for (const [mint, entry] of byMint.entries()) {
    accounts.push({
      mint,
      program: entry.program,
      balanceRaw: entry.raw.toString(),
      balanceFormatted: formatTokenAmount(entry.raw, entry.decimals),
      decimals: entry.decimals,
    });
  }

  return accounts;
}
