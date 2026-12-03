"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { TokenMarketData } from "@/lib/coingecko";
import type { RiskCheckItem, TokenRiskAssessment } from "@/lib/scoring";
import type { TokenOnChainData } from "@/lib/solana";

interface ScanApiResponse {
  mint: string;
  onChain: TokenOnChainData;
  market: TokenMarketData | null;
  assessment: TokenRiskAssessment;
  attribution: {
    text: string;
    url: string;
  };
  cachedAt: string;
  cacheHit: boolean;
}

interface ScanErrorResponse {
  error?: string;
  code?: string;
  retryAfterSeconds?: number;
}

interface TokenScannerProps {
  externalMint?: string | null;
  externalTriggerNonce?: number;
}

const SAMPLE_MINTS = [
  {
    label: "USDC",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  },
  {
    label: "Wrapped SOL",
    mint: "So11111111111111111111111111111111111111112",
  },
  {
    label: "BONK",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  },
];

function formatPriceUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Unavailable";
  }
  if (value === 0) return "$0.00";
  if (value >= 1) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }
  if (value >= 0.01) {
    return `$${value.toFixed(4)}`;
  }
  return `$${value.toPrecision(4)}`;
}

function formatUsdCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Unavailable";
  }
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

function formatPctChange(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Unavailable";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function formatPoolAge(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return "Unavailable";
  const createdMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(createdMs)) return "Unavailable";

  const diffMs = Math.max(0, Date.now() - createdMs);
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return `${Math.max(1, diffMinutes)}m ago`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 48) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 365) {
    return `${diffDays}d ago`;
  }
  const years = (diffDays / 365).toFixed(1);
  return `${years}y ago`;
}

function shortenAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 5)}...${address.slice(-4)}`;
}

function VerdictBadge({ verdict }: { verdict: TokenRiskAssessment["verdict"] }) {
  if (verdict === "SAFE") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-4 py-1.5 text-sm font-bold tracking-wide text-emerald-300">
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        SAFE
      </span>
    );
  }
  if (verdict === "CAUTION") {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-4 py-1.5 text-sm font-bold tracking-wide text-amber-300">
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        CAUTION
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-red-500/40 bg-red-500/15 px-4 py-1.5 text-sm font-bold tracking-wide text-red-300">
      <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
      DANGER
    </span>
  );
}

function CheckStatusBadge({ status }: { status: RiskCheckItem["status"] }) {
  switch (status) {
    case "PASS":
      return (
        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
          PASS
        </span>
      );
    case "WARN":
      return (
        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
          CAUTION
        </span>
      );
    case "FAIL":
      return (
        <span className="rounded-md bg-red-500/15 px-2 py-0.5 text-xs font-semibold text-red-300">
          RISK
        </span>
      );
    default:
      return (
        <span className="rounded-md bg-gray-700/60 px-2 py-0.5 text-xs font-semibold text-gray-300">
          UNAVAILABLE
        </span>
      );
  }
}

export function TokenScanner({
  externalMint,
  externalTriggerNonce = 0,
}: TokenScannerProps) {
  const [mintInput, setMintInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScanApiResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState<number>(0);
  const [copiedBlink, setCopiedBlink] = useState(false);

  const runScan = useCallback(async (targetMint: string) => {
    const trimmed = targetMint.trim();
    if (!trimmed) {
      setErrorMsg("Paste a Solana token mint address first.");
      setErrorCode("INVALID_ADDRESS");
      setResult(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setErrorCode(null);
    setRetryCountdown(0);

    try {
      const res = await fetch(
        `/api/scan?mint=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as ScanApiResponse & ScanErrorResponse;

      if (!res.ok) {
        setResult(null);
        setErrorCode(data.code ?? `HTTP_${res.status}`);
        setErrorMsg(
          data.error ?? "Could not inspect this token. Please try again."
        );
        if (res.status === 429 && typeof data.retryAfterSeconds === "number") {
          setRetryCountdown(data.retryAfterSeconds);
        }
        return;
      }

      setResult(data);
    } catch {
      setResult(null);
      setErrorCode("NETWORK_ERROR");
      setErrorMsg(
        "Unable to reach the GeckoShield API. Check your connection and try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = setInterval(() => {
      setRetryCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [retryCountdown]);

  // Support deep linking via ?mint=<address>
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const queryMint = params.get("mint");
    if (queryMint && queryMint.trim()) {
      setMintInput(queryMint.trim());
      void runScan(queryMint.trim());
    }
  }, [runScan]);

  // Triggered when user clicks "Shield Check" on a Wallet X-Ray token
  useEffect(() => {
    if (externalMint && externalTriggerNonce > 0) {
      setMintInput(externalMint);
      void runScan(externalMint);
    }
  }, [externalMint, externalTriggerNonce, runScan]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void runScan(mintInput);
  };

  const handleCopyBlink = async () => {
    if (!result || typeof window === "undefined") return;
    const blinkUrl = `${window.location.origin}/api/actions/check?mint=${encodeURIComponent(
      result.mint
    )}`;
    try {
      await navigator.clipboard.writeText(blinkUrl);
      setCopiedBlink(true);
      setTimeout(() => setCopiedBlink(false), 2000);
    } catch {
      setCopiedBlink(false);
    }
  };

  const verdictBorderClass =
    result?.assessment.verdict === "SAFE"
      ? "border-emerald-500/40 bg-emerald-950/20"
      : result?.assessment.verdict === "CAUTION"
        ? "border-amber-500/40 bg-amber-950/20"
        : "border-red-500/40 bg-red-950/20";

  return (
    <section
      id="token-scanner"
      className="rounded-2xl border border-gray-800 bg-[#111827]/90 p-5 shadow-xl sm:p-7"
    >
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#8dc63f]/15 px-3 py-1 text-xs font-semibold text-[#8dc63f]">
            Pre-Swap Safety Shield
          </span>
          <h2 className="mt-2 text-2xl font-bold text-white">
            Check Any Solana Token Before You Swap
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Paste a token mint address for an instant plain-English verdict backed by live Solana RPC &amp; CoinGecko pool data.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="mint-address-input" className="sr-only">
          Solana Token Mint Address
        </label>
        <input
          id="mint-address-input"
          type="text"
          value={mintInput}
          onChange={(e) => setMintInput(e.target.value)}
          placeholder="Paste Solana token mint address (e.g. EPjFWdd5...)"
          className="flex-1 rounded-xl border border-gray-700 bg-[#090d16] px-4 py-3 text-sm text-white placeholder-gray-500 outline-none transition focus:border-[#8dc63f]"
          spellCheck={false}
          autoComplete="off"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center rounded-xl bg-[#8dc63f] px-6 py-3 text-sm font-bold text-[#090d16] transition hover:bg-[#9ed453] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Checking..." : "Run Safety Check"}
        </button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-400">
        <span>Try live mainnet tokens:</span>
        {SAMPLE_MINTS.map((sample) => (
          <button
            key={sample.mint}
            type="button"
            onClick={() => {
              setMintInput(sample.mint);
              void runScan(sample.mint);
            }}
            className="rounded-lg border border-gray-700/80 bg-gray-900/70 px-2.5 py-1 text-gray-300 transition hover:border-[#8dc63f]/60 hover:text-white"
          >
            {sample.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-red-100">
                {errorCode === "RATE_LIMITED"
                  ? "Data Provider Temporarily Busy"
                  : errorCode === "UPSTREAM_TIMEOUT"
                    ? "Request Timed Out (8s Limit)"
                    : errorCode === "CONFIG_ERROR"
                      ? "Server Configuration Needed"
                      : "Could Not Check Token"}
              </p>
              <p className="mt-1 text-red-200/90">{errorMsg}</p>
              {retryCountdown > 0 && (
                <p className="mt-1 text-xs font-medium text-amber-300">
                  Suggested wait: {retryCountdown}s remaining
                </p>
              )}
            </div>
            {(errorCode === "RATE_LIMITED" || errorCode === "UPSTREAM_TIMEOUT") && (
              <button
                type="button"
                onClick={() => void runScan(mintInput)}
                disabled={loading}
                className="self-start rounded-lg border border-red-400/50 bg-red-500/20 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-500/30"
              >
                Retry Now
              </button>
            )}
          </div>
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-6">
          {/* Plain-English Verdict Card */}
          <div className={`rounded-2xl border p-5 ${verdictBorderClass}`}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                {result.market?.imageUrl ? (
                  <img
                    src={result.market.imageUrl}
                    alt={result.market.symbol ?? "Token icon"}
                    className="h-11 w-11 rounded-full border border-gray-700 bg-gray-900 object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-700 bg-gray-900 text-xs font-bold text-gray-300">
                    {result.market?.symbol?.slice(0, 4) ?? "SPL"}
                  </div>
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold text-white">
                      {result.market?.name ?? "Solana Token"}
                      {result.market?.symbol ? ` (${result.market.symbol})` : ""}
                    </h3>
                    <span className="rounded-md bg-gray-800 px-2 py-0.5 text-xs text-gray-300">
                      {result.onChain.program}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-gray-400 break-all">
                    {result.mint}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <VerdictBadge verdict={result.assessment.verdict} />
              </div>
            </div>

            <div className="mt-4">
              <p className="text-base font-semibold text-white">
                {result.assessment.headline}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-gray-200">
                {result.assessment.summary}
              </p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-xs text-gray-400">
              <span>
                Checked {new Date(result.cachedAt).toLocaleTimeString()}
                {result.cacheHit ? " (cached)" : " (live)"}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyBlink()}
                className="rounded-lg border border-gray-700 bg-gray-900/80 px-3 py-1.5 font-medium text-gray-200 transition hover:border-[#8dc63f]/60 hover:text-[#8dc63f]"
              >
                {copiedBlink ? "Copied Blink URL!" : "Copy Solana Blink URL"}
              </button>
            </div>
          </div>

          {/* Plain-English Safety Checklist */}
          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-400">
              What We Checked On-Chain &amp; In Pools
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {result.assessment.checks.map((check) => (
                <div
                  key={check.id}
                  className="rounded-xl border border-gray-800 bg-[#090d16]/80 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {check.label}
                    </span>
                    <CheckStatusBadge status={check.status} />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-gray-400">
                    {check.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* On-Chain Supply & Authority Snapshot */}
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-gray-800 bg-[#090d16]/70 p-3.5">
              <p className="text-xs text-gray-400">Mint Authority</p>
              <p className="mt-1 text-sm font-semibold text-white">
                {result.onChain.mintAuthority
                  ? `Active (${shortenAddress(result.onChain.mintAuthority)})`
                  : "Revoked (None)"}
              </p>
            </div>
            <div className="rounded-xl border border-gray-800 bg-[#090d16]/70 p-3.5">
              <p className="text-xs text-gray-400">Freeze Authority</p>
              <p className="mt-1 text-sm font-semibold text-white">
                {result.onChain.freezeAuthority
                  ? `Active (${shortenAddress(result.onChain.freezeAuthority)})`
                  : "Revoked (None)"}
              </p>
            </div>
            <div className="rounded-xl border border-gray-800 bg-[#090d16]/70 p-3.5">
              <p className="text-xs text-gray-400">Top-10 Holder Share</p>
              <p className="mt-1 text-sm font-semibold text-white">
                {result.onChain.top10HolderPct !== null
                  ? `${result.onChain.top10HolderPct.toFixed(1)}%`
                  : "Unavailable"}
              </p>
            </div>
            <div className="rounded-xl border border-gray-800 bg-[#090d16]/70 p-3.5">
              <p className="text-xs text-gray-400">Total Supply</p>
              <p className="mt-1 truncate text-sm font-semibold text-white">
                {result.onChain.supplyFormatted}
              </p>
            </div>
          </div>

          {/* Grounded CoinGecko Market & Pool Data */}
          <div className="rounded-xl border border-gray-800 bg-[#090d16]/80 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-300">
                CoinGecko Market &amp; Pool Snapshot
              </h3>
              <a
                href={result.attribution.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-[#8dc63f] hover:underline"
              >
                {result.attribution.text}
              </a>
            </div>

            {result.market === null ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-sm text-amber-200">
                Market data unavailable on CoinGecko — on-chain authority checks above are still live from Solana RPC.
              </div>
            ) : null}

            <div className="mt-3 grid gap-3 sm:grid-cols-5">
              <div className="rounded-lg border border-gray-800/90 bg-gray-900/50 p-3">
                <p className="text-xs text-gray-400">Price (USD)</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {formatPriceUsd(result.market?.priceUsd)}
                </p>
              </div>
              <div className="rounded-lg border border-gray-800/90 bg-gray-900/50 p-3">
                <p className="text-xs text-gray-400">24h Change</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {formatPctChange(result.market?.priceChange24hPct)}
                </p>
              </div>
              <div className="rounded-lg border border-gray-800/90 bg-gray-900/50 p-3">
                <p className="text-xs text-gray-400">24h Volume</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {formatUsdCompact(result.market?.volume24hUsd)}
                </p>
              </div>
              <div className="rounded-lg border border-gray-800/90 bg-gray-900/50 p-3">
                <p className="text-xs text-gray-400">Pool Liquidity</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {formatUsdCompact(result.market?.liquidityUsd)}
                </p>
              </div>
              <div className="rounded-lg border border-gray-800/90 bg-gray-900/50 p-3">
                <p className="text-xs text-gray-400">Oldest Pool Age</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {formatPoolAge(result.market?.oldestPoolCreatedAt)}
                </p>
              </div>
            </div>

            {result.market && result.market.topPools.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400">
                      <th className="py-2 pr-3 font-medium">DEX</th>
                      <th className="py-2 pr-3 font-medium">Pool</th>
                      <th className="py-2 pr-3 font-medium">Liquidity</th>
                      <th className="py-2 pr-3 font-medium">24h Volume</th>
                      <th className="py-2 font-medium">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60 text-gray-200">
                    {result.market.topPools.map((pool) => (
                      <tr key={pool.address}>
                        <td className="py-2 pr-3 font-medium text-white">
                          {pool.dexName}
                        </td>
                        <td className="py-2 pr-3 text-gray-300">{pool.name}</td>
                        <td className="py-2 pr-3">
                          {formatUsdCompact(pool.reserveUsd)}
                        </td>
                        <td className="py-2 pr-3">
                          {formatUsdCompact(pool.volume24hUsd)}
                        </td>
                        <td className="py-2 text-gray-400">
                          {formatPoolAge(pool.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
