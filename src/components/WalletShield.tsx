"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";

interface WalletTokenHolding {
  mint: string;
  program: "SPL Token" | "Token-2022";
  balanceRaw: string;
  balanceFormatted: string;
  decimals: number;
  priceUsd: number | null;
  valueUsd: number | null;
}

interface WalletApiResponse {
  address: string;
  empty: boolean;
  totalAccounts: number;
  tokens: WalletTokenHolding[];
  marketEnriched: boolean;
  attribution: {
    text: string;
    url: string;
  };
  cachedAt: string;
  cacheHit: boolean;
}

interface WalletErrorResponse {
  error?: string;
  code?: string;
  retryAfterSeconds?: number;
}

interface WalletShieldProps {
  onSelectTokenForScan: (mint: string) => void;
}

const DEMO_WALLET_ADDRESS = "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j";

function formatPriceUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  if (value === 0) return "$0.00";
  if (value >= 1) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }
  if (value >= 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toPrecision(4)}`;
}

function formatValueUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function WalletShield({ onSelectTokenForScan }: WalletShieldProps) {
  const { publicKey, connected } = useWallet();
  const [mounted, setMounted] = useState(false);
  const [manualAddress, setManualAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [walletData, setWalletData] = useState<WalletApiResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = setInterval(() => {
      setRetryCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [retryCountdown]);

  const inspectWallet = useCallback(async (targetAddress: string) => {
    const trimmed = targetAddress.trim();
    if (!trimmed) {
      setErrorMsg("Connect a wallet or paste a Solana wallet address.");
      setErrorCode("INVALID_ADDRESS");
      setWalletData(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setErrorCode(null);
    setRetryCountdown(0);

    try {
      const res = await fetch(
        `/api/wallet?address=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as WalletApiResponse & WalletErrorResponse;

      if (!res.ok) {
        setWalletData(null);
        setErrorCode(data.code ?? `HTTP_${res.status}`);
        setErrorMsg(data.error ?? "Unable to inspect this wallet.");
        if (res.status === 429 && typeof data.retryAfterSeconds === "number") {
          setRetryCountdown(data.retryAfterSeconds);
        }
        return;
      }

      setWalletData(data);
    } catch {
      setWalletData(null);
      setErrorCode("NETWORK_ERROR");
      setErrorMsg("Network error while inspecting wallet tokens.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (connected && publicKey) {
      const addr = publicKey.toBase58();
      setManualAddress(addr);
      void inspectWallet(addr);
    }
  }, [connected, publicKey, inspectWallet]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void inspectWallet(manualAddress);
  };

  return (
    <section
      id="wallet-xray"
      className="border-y border-[#DFDFD8] bg-[#EFEFEA] py-16"
      aria-labelledby="wallet-xray-heading"
    >
      <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#15803D]">
              Wallet X-Ray
            </p>
            <h2
              id="wallet-xray-heading"
              className="mt-2 text-2xl font-bold tracking-[-0.02em] text-[#0F1412] sm:text-3xl"
            >
              Inspect every token inside a Solana wallet.
            </h2>
            <p className="mt-2 max-w-[58ch] text-sm leading-relaxed text-[#525B57]">
              Connect any browser wallet or paste a public wallet address to list SPL and Token-2022 balances priced via CoinGecko, then run a one-click safety check.
            </p>
          </div>

          <div className="shrink-0">
            {mounted ? (
              <WalletMultiButton />
            ) : (
              <div className="h-[44px] w-40 rounded-lg bg-[#DFDFD8]" />
            )}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-7 flex flex-col gap-3 sm:flex-row"
        >
          <label htmlFor="wallet-address-input" className="sr-only">
            Solana Wallet Address
          </label>
          <input
            id="wallet-address-input"
            type="text"
            value={manualAddress}
            onChange={(e) => setManualAddress(e.target.value)}
            placeholder="Or paste any public Solana wallet address (read-only)..."
            className="min-h-[48px] flex-1 rounded-lg border border-[#DFDFD8] bg-white px-4 font-mono text-sm text-[#0F1412] placeholder-[#6B7570] transition-colors focus:border-[#15803D] focus:outline-none"
            spellCheck={false}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-lg border border-[#0F1412] bg-white px-6 text-sm font-semibold text-[#0F1412] transition-colors hover:bg-[#0F1412] hover:text-white active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Inspecting..." : "Scan Wallet"}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#525B57]">
          <span className="text-[#6B7570]">Sample read-only wallet:</span>
          <button
            type="button"
            onClick={() => {
              setManualAddress(DEMO_WALLET_ADDRESS);
              void inspectWallet(DEMO_WALLET_ADDRESS);
            }}
            className="inline-flex min-h-[44px] items-center rounded-md border border-[#DFDFD8] bg-white px-3 font-mono text-xs font-medium text-[#0F1412] transition-colors hover:border-[#0F1412]"
          >
            Inspect live mainnet wallet (51yZy...QU5j)
          </button>
        </div>

        {loading && (
          <div
            className="mt-6 space-y-2 rounded-lg border border-[#DFDFD8] bg-white p-5"
            aria-busy="true"
            aria-label="Loading wallet holdings"
          >
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="h-12 animate-pulse rounded bg-[#EFEFEA]"
              />
            ))}
          </div>
        )}

        {!loading && errorMsg && (
          <div
            role="alert"
            className="mt-6 rounded-lg border border-[#FECACA] border-l-4 border-l-[#B91C1C] bg-white p-5 text-sm"
          >
            <p className="font-bold text-[#B91C1C]">
              {errorCode === "RATE_LIMITED"
                ? "Rate Limit Reached"
                : errorCode === "UPSTREAM_TIMEOUT"
                  ? "Wallet Scan Timed Out (8s Limit)"
                  : "Wallet Check Error"}
            </p>
            <p className="mt-1 text-[#525B57]">{errorMsg}</p>
            {retryCountdown > 0 && (
              <p className="mt-1 font-mono text-xs font-medium text-[#B45309]">
                Suggested wait: {retryCountdown}s remaining
              </p>
            )}
          </div>
        )}

        {!loading && walletData && walletData.empty && (
          <div className="mt-6 rounded-lg border border-[#DFDFD8] bg-white p-6 text-center">
            <p className="text-sm font-semibold text-[#0F1412]">
              No SPL tokens were found in this wallet.
            </p>
            <p className="mt-1 text-xs text-[#525B57]">
              Checked both SPL Token and Token-2022 accounts for{" "}
              <span className="font-mono text-[#0F1412]">
                {walletData.address}
              </span>
              . Zero non-empty token balances exist.
            </p>
          </div>
        )}

        {!loading && walletData && !walletData.empty && (
          <div className="mt-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525B57]">
              <span>
                Found{" "}
                <strong className="font-mono text-[#0F1412]">
                  {walletData.totalAccounts}
                </strong>{" "}
                token holding{walletData.totalAccounts === 1 ? "" : "s"}
              </span>
              <a
                href={walletData.attribution.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#15803D] hover:underline"
              >
                {walletData.attribution.text}
              </a>
            </div>

            <div className="divide-y divide-[#DFDFD8] overflow-hidden rounded-lg border border-[#DFDFD8] bg-white">
              {walletData.tokens.slice(0, 12).map((token) => (
                <div
                  key={token.mint}
                  className="flex flex-col justify-between gap-3 p-4 transition-colors hover:bg-[#F7F7F4] sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-mono text-xs font-medium text-[#0F1412]">
                        {token.mint}
                      </span>
                      <span className="rounded border border-[#DFDFD8] bg-[#F7F7F4] px-2 py-0.5 font-mono text-[11px] text-[#525B57]">
                        {token.program}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-5 text-xs text-[#525B57]">
                      <span>
                        Balance:{" "}
                        <strong className="font-mono tabular-nums text-[#0F1412]">
                          {token.balanceFormatted}
                        </strong>
                      </span>
                      <span>
                        Price:{" "}
                        <strong className="font-mono tabular-nums text-[#0F1412]">
                          {formatPriceUsd(token.priceUsd)}
                        </strong>
                      </span>
                      <span>
                        Value:{" "}
                        <strong className="font-mono tabular-nums text-[#0F1412]">
                          {formatValueUsd(token.valueUsd)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectTokenForScan(token.mint)}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md border border-[#DFDFD8] bg-[#F7F7F4] px-4 text-xs font-semibold text-[#0F1412] transition-colors hover:border-[#0F1412] hover:bg-[#0F1412] hover:text-white active:translate-y-px"
                  >
                    Shield Check →
                  </button>
                </div>
              ))}
              {walletData.tokens.length > 12 && (
                <div className="bg-[#F7F7F4] px-4 py-3 text-center font-mono text-xs text-[#6B7570]">
                  Showing top 12 of {walletData.tokens.length} holdings sorted by USD value
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
