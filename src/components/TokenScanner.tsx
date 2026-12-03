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
  onMintScanned?: (mint: string) => void;
}

const SAMPLE_MINTS = [
  {
    label: "BONK",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  },
  {
    label: "USDC",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  },
  {
    label: "Wrapped SOL",
    mint: "So11111111111111111111111111111111111111112",
  },
];

const STATIC_GATE_SPECS = [
  {
    index: "01",
    id: "mint_authority",
    title: "Mint Authority",
    rule: "Must be permanently revoked (None)",
  },
  {
    index: "02",
    id: "freeze_authority",
    title: "Freeze Authority",
    rule: "Creator cannot freeze holder wallets",
  },
  {
    index: "03",
    id: "top10_concentration",
    title: "Top-10 Holder Share",
    rule: "Must remain strictly below 50% of supply",
  },
  {
    index: "04",
    id: "liquidity",
    title: "CoinGecko Pool Depth",
    rule: "At least $10,000 verified DEX liquidity",
  },
] as const;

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

function VerdictStamp({ verdict }: { verdict: TokenRiskAssessment["verdict"] }) {
  if (verdict === "SAFE") {
    return (
      <span className="inline-flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-1.5 font-mono text-xs font-semibold tracking-wider text-[#15803D]">
        <span className="h-2 w-2 rounded-full bg-[#15803D]" />
        SAFE
      </span>
    );
  }
  if (verdict === "CAUTION") {
    return (
      <span className="inline-flex items-center gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-1.5 font-mono text-xs font-semibold tracking-wider text-[#B45309]">
        <span className="h-2 w-2 rounded-full bg-[#B45309]" />
        CAUTION
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-1.5 font-mono text-xs font-semibold tracking-wider text-[#B91C1C]">
      <span className="h-2 w-2 rounded-full bg-[#B91C1C]" />
      DANGER
    </span>
  );
}

function CheckStatusLabel({ status }: { status: RiskCheckItem["status"] }) {
  switch (status) {
    case "PASS":
      return (
        <span className="inline-flex items-center rounded border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#15803D]">
          PASS
        </span>
      );
    case "WARN":
      return (
        <span className="inline-flex items-center rounded border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#B45309]">
          CAUTION
        </span>
      );
    case "FAIL":
      return (
        <span className="inline-flex items-center rounded border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#B91C1C]">
          RISK
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center rounded border border-[#DFDFD8] bg-[#EFEFEA] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#525B57]">
          N/A
        </span>
      );
  }
}

export function TokenScanner({
  externalMint,
  externalTriggerNonce = 0,
  onMintScanned,
}: TokenScannerProps) {
  const [mintInput, setMintInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScanApiResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState<number>(0);
  const [copiedBlink, setCopiedBlink] = useState(false);

  const runScan = useCallback(
    async (targetMint: string) => {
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
        onMintScanned?.(data.mint);
      } catch {
        setResult(null);
        setErrorCode("NETWORK_ERROR");
        setErrorMsg(
          "Unable to reach the GeckoShield API. Check your connection and try again."
        );
      } finally {
        setLoading(false);
      }
    },
    [onMintScanned]
  );

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = setInterval(() => {
      setRetryCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [retryCountdown]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const queryMint = params.get("mint");
    if (queryMint && queryMint.trim()) {
      setMintInput(queryMint.trim());
      void runScan(queryMint.trim());
    }
  }, [runScan]);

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

  const verdictAccentBorder =
    result?.assessment.verdict === "SAFE"
      ? "border-l-[#15803D]"
      : result?.assessment.verdict === "CAUTION"
        ? "border-l-[#B45309]"
        : "border-l-[#B91C1C]";

  const checkById = new Map<string, RiskCheckItem>();
  if (result) {
    for (const item of result.assessment.checks) {
      checkById.set(item.id, item);
    }
  }

  return (
    <section
      id="token-scanner"
      className="bg-[#F7F7F4] py-12 lg:py-16"
      aria-labelledby="hero-heading"
    >
      <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
        {/* Hero Split */}
        <div className="gs-enter grid gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#15803D]">
              Solana Pre-Swap Safety Shield
            </p>
            <h1
              id="hero-heading"
              className="mt-3 max-w-[18ch] text-4xl font-extrabold tracking-[-0.03em] text-[#0F1412] sm:text-5xl sm:leading-[1.06]"
            >
              Know if a Solana token is safe before you swap.
            </h1>
            <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-[#525B57]">
              Paste any SPL or Token-2022 mint address to inspect live mint permissions, wallet freeze traps, top-10 holder concentration, and CoinGecko DEX pool depth in plain English.
            </p>

            <form
              onSubmit={handleSubmit}
              className="mt-7 flex flex-col gap-3 sm:flex-row"
            >
              <label htmlFor="mint-address-input" className="sr-only">
                Solana Token Mint Address
              </label>
              <input
                id="mint-address-input"
                type="text"
                value={mintInput}
                onChange={(e) => setMintInput(e.target.value)}
                placeholder="Paste Solana token mint address (e.g. DezXAZ8z...)"
                className="min-h-[48px] flex-1 rounded-lg border border-[#DFDFD8] bg-white px-4 font-mono text-sm text-[#0F1412] placeholder-[#6B7570] transition-colors focus:border-[#15803D] focus:outline-none"
                spellCheck={false}
                autoComplete="off"
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-lg bg-[#0F1412] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#1E2723] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "Checking..." : "Check token safety"}
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[#525B57]">
              <span className="font-medium text-[#6B7570]">
                Try live mainnet tokens:
              </span>
              {SAMPLE_MINTS.map((sample) => {
                const isSelected = mintInput.trim() === sample.mint;
                return (
                  <button
                    key={sample.mint}
                    type="button"
                    onClick={() => {
                      setMintInput(sample.mint);
                      void runScan(sample.mint);
                    }}
                    className={`inline-flex min-h-[44px] items-center rounded-md border px-3.5 text-xs font-semibold transition-colors active:translate-y-px ${
                      isSelected
                        ? "border-[#0F1412] bg-[#0F1412] text-white"
                        : "border-[#DFDFD8] bg-white text-[#0F1412] hover:border-[#0F1412]"
                    }`}
                  >
                    {sample.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Architectural 4-Gate Safety Ledger */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-lg border border-[#DFDFD8] bg-white">
              <div className="flex items-center justify-between border-b border-[#DFDFD8] bg-[#EFEFEA] px-4 py-3">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F1412]">
                  Pre-Swap Safety Gate
                </span>
                <span className="font-mono text-xs text-[#525B57]">
                  {result ? result.assessment.verdict : "4 Deterministic Checks"}
                </span>
              </div>

              <div className="divide-y divide-[#DFDFD8]">
                {STATIC_GATE_SPECS.map((gate) => {
                  const liveCheck = checkById.get(gate.id);
                  return (
                    <div
                      key={gate.id}
                      className="flex items-start justify-between gap-3 px-4 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-[#6B7570]">
                            {gate.index}
                          </span>
                          <p className="text-sm font-semibold text-[#0F1412]">
                            {gate.title}
                          </p>
                        </div>
                        <p className="mt-0.5 text-xs text-[#525B57]">
                          {gate.rule}
                        </p>
                      </div>
                      <div className="shrink-0 pt-0.5">
                        {liveCheck ? (
                          <CheckStatusLabel status={liveCheck.status} />
                        ) : (
                          <span className="inline-flex items-center rounded border border-[#DFDFD8] bg-[#F7F7F4] px-2 py-0.5 font-mono text-[11px] font-medium text-[#6B7570]">
                            READY
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between border-t border-[#DFDFD8] bg-[#F7F7F4] px-4 py-2.5 text-xs text-[#525B57]">
                <span>Read-only inspection · Zero sign-in required</span>
                <a
                  href="https://www.coingecko.com/en/api"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[#15803D] hover:underline"
                >
                  CoinGecko API
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Loading Skeleton State */}
        {loading && (
          <div
            className="mt-10 space-y-6 rounded-lg border border-[#DFDFD8] bg-white p-6"
            aria-busy="true"
            aria-label="Loading token safety report"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 animate-pulse rounded-lg bg-[#EFEFEA]" />
                <div className="space-y-2">
                  <div className="h-4 w-44 animate-pulse rounded bg-[#EFEFEA]" />
                  <div className="h-3 w-64 animate-pulse rounded bg-[#EFEFEA]" />
                </div>
              </div>
              <div className="h-8 w-24 animate-pulse rounded bg-[#EFEFEA]" />
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="h-16 animate-pulse rounded-md border border-[#DFDFD8] bg-[#F7F7F4]"
                />
              ))}
            </div>
          </div>
        )}

        {/* Error / Rate-Limit State */}
        {!loading && errorMsg && (
          <div
            role="alert"
            className="mt-10 rounded-lg border border-[#FECACA] border-l-4 border-l-[#B91C1C] bg-white p-5"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-[#B91C1C]">
                  {errorCode === "RATE_LIMITED"
                    ? "Data Provider Temporarily Busy"
                    : errorCode === "UPSTREAM_TIMEOUT"
                      ? "Request Timed Out (8s Limit)"
                      : errorCode === "CONFIG_ERROR"
                        ? "Server Configuration Needed"
                        : "Could Not Check Token"}
                </p>
                <p className="mt-1 text-sm text-[#525B57]">{errorMsg}</p>
                {retryCountdown > 0 && (
                  <p className="mt-1 font-mono text-xs font-medium text-[#B45309]">
                    Suggested wait: {retryCountdown}s remaining
                  </p>
                )}
              </div>
              {(errorCode === "RATE_LIMITED" || errorCode === "UPSTREAM_TIMEOUT") && (
                <button
                  type="button"
                  onClick={() => void runScan(mintInput)}
                  disabled={loading}
                  className="inline-flex min-h-[44px] items-center justify-center self-start rounded-lg bg-[#0F1412] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E2723]"
                >
                  Retry Now
                </button>
              )}
            </div>
          </div>
        )}

        {/* Live Result Ledger */}
        {!loading && result && (
          <div className="mt-10 space-y-6">
            {/* Top Verdict Strip */}
            <div
              className={`rounded-lg border border-[#DFDFD8] border-l-4 bg-white p-6 ${verdictAccentBorder}`}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3.5">
                  {result.market?.imageUrl ? (
                    <img
                      src={result.market.imageUrl}
                      alt={result.market.symbol ?? "Token icon"}
                      className="h-11 w-11 rounded-lg border border-[#DFDFD8] bg-[#F7F7F4] object-cover"
                    />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#DFDFD8] bg-[#EFEFEA] font-mono text-xs font-bold text-[#0F1412]">
                      {result.market?.symbol?.slice(0, 4) ?? "SPL"}
                    </div>
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-bold tracking-[-0.01em] text-[#0F1412]">
                        {result.market?.name ?? "Solana Token"}
                        {result.market?.symbol ? ` (${result.market.symbol})` : ""}
                      </h2>
                      <span className="rounded border border-[#DFDFD8] bg-[#F7F7F4] px-2 py-0.5 font-mono text-[11px] font-medium text-[#525B57]">
                        {result.onChain.program}
                      </span>
                    </div>
                    <p className="mt-1 break-all font-mono text-xs text-[#6B7570]">
                      {result.mint}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <VerdictStamp verdict={result.assessment.verdict} />
                </div>
              </div>

              <div className="mt-5 border-t border-[#DFDFD8] pt-4">
                <p className="text-base font-bold text-[#0F1412]">
                  {result.assessment.headline}
                </p>
                <p className="mt-1 max-w-[72ch] text-sm leading-relaxed text-[#525B57]">
                  {result.assessment.summary}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#DFDFD8] pt-3 text-xs text-[#6B7570]">
                <span className="font-mono">
                  Checked {new Date(result.cachedAt).toLocaleTimeString()}
                  {result.cacheHit ? " (cached)" : " (live)"}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyBlink()}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-[#DFDFD8] bg-[#F7F7F4] px-3.5 text-xs font-semibold text-[#0F1412] transition-colors hover:border-[#0F1412]"
                >
                  {copiedBlink ? "Copied Blink URL!" : "Copy Solana Blink URL"}
                </button>
              </div>
            </div>

            {/* 4-Column Tabular Metrics Bar */}
            <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-[#DFDFD8] bg-white sm:grid-cols-4 sm:divide-x sm:divide-[#DFDFD8]">
              <div className="border-b border-r border-[#DFDFD8] p-4 sm:border-b-0 sm:border-r-0">
                <p className="text-xs font-medium text-[#6B7570]">Price (USD)</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F1412]">
                  {formatPriceUsd(result.market?.priceUsd)}
                </p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-[#525B57]">
                  24h: {formatPctChange(result.market?.priceChange24hPct)}
                </p>
              </div>
              <div className="border-b border-[#DFDFD8] p-4 sm:border-b-0">
                <p className="text-xs font-medium text-[#6B7570]">24h Volume</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F1412]">
                  {formatUsdCompact(result.market?.volume24hUsd)}
                </p>
                <p className="mt-0.5 text-xs text-[#6B7570]">CoinGecko DEX</p>
              </div>
              <div className="border-r border-[#DFDFD8] p-4 sm:border-r-0">
                <p className="text-xs font-medium text-[#6B7570]">Pool Liquidity</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F1412]">
                  {formatUsdCompact(result.market?.liquidityUsd)}
                </p>
                <p className="mt-0.5 font-mono text-xs text-[#525B57]">
                  Oldest: {formatPoolAge(result.market?.oldestPoolCreatedAt)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-[#6B7570]">Top-10 Holders</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F1412]">
                  {result.onChain.top10HolderPct !== null
                    ? `${result.onChain.top10HolderPct.toFixed(1)}%`
                    : "Unavailable"}
                </p>
                <p className="mt-0.5 text-xs text-[#6B7570]">50% risk ceiling</p>
              </div>
            </div>

            {/* 2-Column Detailed Audit & CoinGecko Pools */}
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left: Plain-English Safety Breakdown */}
              <div className="overflow-hidden rounded-lg border border-[#DFDFD8] bg-white lg:col-span-6">
                <div className="border-b border-[#DFDFD8] bg-[#EFEFEA] px-5 py-3">
                  <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F1412]">
                    What We Checked On-Chain &amp; In Pools
                  </h3>
                </div>
                <div className="divide-y divide-[#DFDFD8]">
                  {result.assessment.checks.map((check) => (
                    <div key={check.id} className="p-5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0F1412]">
                          {check.label}
                        </span>
                        <CheckStatusLabel status={check.status} />
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#525B57]">
                        {check.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: On-Chain Authorities + CoinGecko DEX Pools */}
              <div className="space-y-6 lg:col-span-6">
                <div className="overflow-hidden rounded-lg border border-[#DFDFD8] bg-white">
                  <div className="border-b border-[#DFDFD8] bg-[#EFEFEA] px-5 py-3">
                    <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F1412]">
                      Solana On-Chain Authorities
                    </h3>
                  </div>
                  <div className="grid grid-cols-2 divide-x divide-y divide-[#DFDFD8] text-xs">
                    <div className="p-4">
                      <p className="text-[#6B7570]">Mint Authority</p>
                      <p className="mt-1 font-mono font-semibold text-[#0F1412]">
                        {result.onChain.mintAuthority
                          ? `Active (${shortenAddress(result.onChain.mintAuthority)})`
                          : "Revoked (None)"}
                      </p>
                    </div>
                    <div className="p-4">
                      <p className="text-[#6B7570]">Freeze Authority</p>
                      <p className="mt-1 font-mono font-semibold text-[#0F1412]">
                        {result.onChain.freezeAuthority
                          ? `Active (${shortenAddress(result.onChain.freezeAuthority)})`
                          : "Revoked (None)"}
                      </p>
                    </div>
                    <div className="col-span-2 p-4">
                      <p className="text-[#6B7570]">Total On-Chain Supply</p>
                      <p className="mt-1 truncate font-mono font-semibold tabular-nums text-[#0F1412]">
                        {result.onChain.supplyFormatted}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="overflow-hidden rounded-lg border border-[#DFDFD8] bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFDFD8] bg-[#EFEFEA] px-5 py-3">
                    <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F1412]">
                      CoinGecko Top DEX Pools
                    </h3>
                    <a
                      href={result.attribution.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      {result.attribution.text}
                    </a>
                  </div>

                  {result.market === null ? (
                    <div className="p-5 text-xs leading-relaxed text-[#B45309]">
                      Market data unavailable on CoinGecko — on-chain authority checks above are still live from Solana RPC.
                    </div>
                  ) : result.market.topPools.length === 0 ? (
                    <div className="p-5 text-xs text-[#525B57]">
                      No active DEX pools indexed on CoinGecko for this token yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#DFDFD8] text-[#6B7570]">
                            <th className="px-4 py-2.5 font-medium">DEX</th>
                            <th className="px-3 py-2.5 font-medium">Pool</th>
                            <th className="px-3 py-2.5 text-right font-medium">Liquidity</th>
                            <th className="px-3 py-2.5 text-right font-medium">24h Vol</th>
                            <th className="px-4 py-2.5 text-right font-medium">Age</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#DFDFD8] text-[#0F1412]">
                          {result.market.topPools.map((pool) => (
                            <tr key={pool.address} className="hover:bg-[#F7F7F4]">
                              <td className="px-4 py-2.5 font-semibold">
                                {pool.dexName}
                              </td>
                              <td className="px-3 py-2.5 text-[#525B57]">{pool.name}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatUsdCompact(pool.reserveUsd)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatUsdCompact(pool.volume24hUsd)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-[#6B7570]">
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
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
