import React from "react";

export function AttributionFooter() {
  return (
    <footer className="mt-14 border-t border-gray-800/80 pt-6 pb-10 text-sm text-gray-400">
      <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6">
        <div className="space-y-1">
          <p className="font-medium text-gray-300">
            GeckoShield — Plain-English Solana Pre-Swap Safety Check
          </p>
          <p className="text-xs text-gray-500">
            Read-only on-chain &amp; market inspection. Never requests private keys or token approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-gray-800 bg-gray-900/70 px-3 py-2 font-medium text-gray-200 transition hover:border-[#8dc63f]/60 hover:text-[#8dc63f]"
          >
            <span
              className="inline-block h-2 w-2 rounded-full bg-[#8dc63f]"
              aria-hidden="true"
            />
            Market &amp; pool data by CoinGecko
          </a>
        </div>
      </div>
    </footer>
  );
}
