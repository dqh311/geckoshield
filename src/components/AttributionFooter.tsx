import React from "react";

export function AttributionFooter() {
  return (
    <footer className="border-t border-[#DFDFD8] bg-[#F7F7F4] py-10 text-sm text-[#525B57]">
      <div className="mx-auto flex max-w-[1160px] flex-col items-start justify-between gap-4 px-5 sm:flex-row sm:items-center sm:px-8">
        <div className="space-y-1">
          <p className="font-semibold text-[#0F1412]">
            GeckoShield — Plain-English Solana Pre-Swap Safety Shield
          </p>
          <p className="text-xs text-[#6B7570]">
            Read-only Solana RPC inspection and live CoinGecko DEX telemetry. Never requests private keys or swap approvals.
          </p>
        </div>

        <a
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#DFDFD8] bg-white px-4 py-2 text-xs font-semibold text-[#0F1412] transition-colors hover:border-[#15803D] hover:text-[#15803D]"
        >
          <span
            className="inline-block h-2 w-2 rounded-full bg-[#15803D]"
            aria-hidden="true"
          />
          Market &amp; pool data by CoinGecko
        </a>
      </div>
    </footer>
  );
}
