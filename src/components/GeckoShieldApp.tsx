"use client";

import React, { useEffect, useState } from "react";
import { TokenScanner } from "@/components/TokenScanner";
import { WalletShield } from "@/components/WalletShield";

const DEFAULT_BLINK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

export function GeckoShieldApp() {
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [activeBlinkMint, setActiveBlinkMint] = useState<string>(DEFAULT_BLINK_MINT);
  const [triggerNonce, setTriggerNonce] = useState(0);
  const [origin, setOrigin] = useState("https://geckoshield.vercel.app");
  const [copiedActionUrl, setCopiedActionUrl] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const handleSelectToken = (mint: string) => {
    setSelectedMint(mint);
    setActiveBlinkMint(mint);
    setTriggerNonce((n) => n + 1);
    if (typeof document !== "undefined") {
      document.getElementById("token-scanner")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const blinkEndpointUrl = `${origin}/api/actions/check?mint=${encodeURIComponent(
    activeBlinkMint
  )}`;

  const handleCopyBlinkEndpoint = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(blinkEndpointUrl);
      setCopiedActionUrl(true);
      setTimeout(() => setCopiedActionUrl(false), 2000);
    } catch {
      setCopiedActionUrl(false);
    }
  };

  return (
    <div>
      <TokenScanner
        externalMint={selectedMint}
        externalTriggerNonce={triggerNonce}
        onMintScanned={(mint) => setActiveBlinkMint(mint)}
      />

      <WalletShield onSelectTokenForScan={handleSelectToken} />

      <section
        id="solana-blink"
        className="bg-[#FFFFFF] py-16"
        aria-labelledby="solana-blink-heading"
      >
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-6">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#15803D]">
                Solana Actions &amp; Blinks
              </p>
              <h2
                id="solana-blink-heading"
                className="mt-2 text-2xl font-bold tracking-[-0.02em] text-[#0F1412] sm:text-3xl"
              >
                Shareable token safety check inside any Blink client.
              </h2>
              <p className="mt-3 max-w-[56ch] text-base leading-relaxed text-[#525B57]">
                Every GeckoShield check exposes a compliant Solana Action endpoint with root{" "}
                <code className="rounded bg-[#EFEFEA] px-1.5 py-0.5 font-mono text-xs text-[#0F1412]">
                  /actions.json
                </code>{" "}
                discovery. Compatible wallets fetch the live verdict and record an on-chain Memo attestation before a swap.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleCopyBlinkEndpoint()}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#0F1412] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E2723] active:translate-y-px"
                >
                  {copiedActionUrl ? "Blink URL Copied" : "Copy Solana Blink URL"}
                </button>
                <a
                  href={`/api/actions/check?mint=${encodeURIComponent(activeBlinkMint)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#DFDFD8] bg-[#F7F7F4] px-4 py-2.5 text-sm font-semibold text-[#0F1412] transition-colors hover:border-[#0F1412]"
                >
                  Inspect Action JSON
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-lg border border-[#DFDFD8] bg-[#F7F7F4]">
                <div className="flex items-center justify-between border-b border-[#DFDFD8] bg-[#EFEFEA] px-4 py-2.5 text-xs font-medium text-[#525B57]">
                  <span className="font-mono">SOLANA ACTION MANIFEST</span>
                  <span className="font-mono text-[#15803D]">v2.4.1 · mainnet</span>
                </div>
                <div className="divide-y divide-[#DFDFD8] p-4 text-xs">
                  <div className="pb-3">
                    <p className="font-semibold uppercase tracking-wider text-[#6B7570]">
                      Discovery Root
                    </p>
                    <p className="mt-1 font-mono text-[#0F1412]">
                      GET /actions.json → /api/actions/**
                    </p>
                  </div>
                  <div className="py-3">
                    <p className="font-semibold uppercase tracking-wider text-[#6B7570]">
                      Live Blink Target
                    </p>
                    <p className="mt-1 break-all font-mono text-[#0F1412]">
                      {blinkEndpointUrl}
                    </p>
                  </div>
                  <div className="pt-3">
                    <p className="font-semibold uppercase tracking-wider text-[#6B7570]">
                      On-Chain Attestation
                    </p>
                    <p className="mt-1 font-mono text-[#525B57]">
                      POST /api/actions/check → Memo + 0-lamport verification tx
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
