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
    <section className="rounded-2xl border border-gray-800 bg-[#111827]/90 p-5 shadow-xl sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
            Wallet X-Ray
          </span>
          <h2 className="mt-2 text-xl font-bold text-white">
            Inspect Tokens Already In a Wallet
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Connect any browser wallet or paste a public wallet address to list SPL &amp; Token-2022 holdings and run a one-click Shield Check.
          </p>
        </div>

        <div className="shrink-0">
          {mounted ? (
            <WalletMultiButton />
          ) : (
            <div className="h-[42px] w-40 rounded-xl bg-gray-800" />
          )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-5 flex flex-col gap-3 sm:flex-row"
      >
        <label htmlFor="wallet-address-input" className="sr-only">
          Solana Wallet Address
        </label>
        <input
          id="wallet-address-input"
          type="text"
          value={manualAddress}
          onChange={(e) => setManualAddress(e.target.value)}
          placeholder="Or paste any Solana wallet address (read-only)..."
          className="flex-1 rounded-xl border border-gray-700 bg-[#090d16] px-4 py-3 text-sm text-white placeholder-gray-500 outline-none transition focus:border-[#8dc63f]"
          spellCheck={false}
          autoComplete="off"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center rounded-xl border border-gray-700 bg-gray-900 px-5 py-3 text-sm font-semibold text-white transition hover:border-[#8dc63f] hover:text-[#8dc63f] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Scanning Wallet..." : "Scan Wallet"}
        </button>
      </form>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200"
        >
          <p className="font-semibold text-red-100">
            {errorCode === "RATE_LIMITED"
              ? "Rate Limit Reached"
              : errorCode === "UPSTREAM_TIMEOUT"
                ? "Wallet Scan Timed Out (8s Limit)"
                : "Wallet Check Error"}
          </p>
          <p className="mt-1">{errorMsg}</p>
          {retryCountdown > 0 && (
            <p className="mt-1 text-xs font-medium text-amber-300">
              Suggested wait: {retryCountdown}s remaining
            </p>
          )}
        </div>
      )}

      {walletData && walletData.empty && (
        <div className="mt-5 rounded-xl border border-gray-800 bg-[#090d16]/70 p-5 text-center">
          <p className="text-sm font-semibold text-white">
            No SPL tokens were found in this wallet.
          </p>
          <p className="mt-1 text-xs text-gray-400">
            Checked both SPL Token and Token-2022 accounts for{" "}
            <span className="font-mono text-gray-300">
              {walletData.address}
            </span>
            . Zero non-empty token balances exist.
          </p>
        </div>
      )}

      {walletData && !walletData.empty && (
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
            <span>
              Found <strong className="text-white">{walletData.totalAccounts}</strong>{" "}
              token holding{walletData.totalAccounts === 1 ? "" : "s"}
            </span>
            <a
              href={walletData.attribution.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[#8dc63f] hover:underline"
            >
              {walletData.attribution.text}
            </a>
          </div>

          <div className="divide-y divide-gray-800/80 overflow-hidden rounded-xl border border-gray-800 bg-[#090d16]/80">
            {walletData.tokens.map((token) => (
              <div
                key={token.mint}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-gray-200 break-all">
                      {token.mint}
                    </span>
                    <span className="rounded bg-gray-800 px-2 py-0.5 text-[11px] text-gray-300">
                      {token.program}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-4 text-xs text-gray-400">
                    <span>
                      Balance:{" "}
                      <strong className="text-gray-200">
                        {token.balanceFormatted}
                      </strong>
                    </span>
                    <span>
                      Price:{" "}
                      <strong className="text-gray-200">
                        {formatPriceUsd(token.priceUsd)}
                      </strong>
                    </span>
                    <span>
                      Value:{" "}
                      <strong className="text-gray-200">
                        {formatValueUsd(token.valueUsd)}
                      </strong>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectTokenForScan(token.mint)}
                  className="shrink-0 rounded-lg bg-[#8dc63f]/15 px-3.5 py-2 text-xs font-semibold text-[#8dc63f] transition hover:bg-[#8dc63f] hover:text-[#090d16]"
                >
                  Shield Check
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
