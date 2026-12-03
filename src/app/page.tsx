import React from "react";
import { AttributionFooter } from "@/components/AttributionFooter";
import { GeckoShieldApp } from "@/components/GeckoShieldApp";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#090d16] text-gray-100">
      <header className="border-b border-gray-800/80 bg-[#090d16]/95">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="GeckoShield logo"
              className="h-10 w-10 rounded-xl"
            />
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-white">
                GeckoShield
              </h1>
              <p className="text-xs text-gray-400">
                Pre-Swap Token Safety Shield &amp; Wallet X-Ray for Solana
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-lg border border-gray-800 bg-gray-900/80 px-3 py-1.5 text-gray-300">
              Mainnet-Beta Live Checks
            </span>
            <span className="rounded-lg border border-[#8dc63f]/30 bg-[#8dc63f]/10 px-3 py-1.5 font-medium text-[#8dc63f]">
              Solana Blink Ready
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <GeckoShieldApp />
      </main>

      <AttributionFooter />
    </div>
  );
}
