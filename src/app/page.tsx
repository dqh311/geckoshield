import React from "react";
import { AttributionFooter } from "@/components/AttributionFooter";
import { GeckoShieldApp } from "@/components/GeckoShieldApp";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#F7F7F4] text-[#0F1412]">
      <header className="sticky top-0 z-30 border-b border-[#DFDFD8] bg-[#F7F7F4]">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <a
            href="#token-scanner"
            className="inline-flex min-h-[44px] items-center gap-3 text-[#0F1412] transition-opacity hover:opacity-80"
          >
            <img
              src="/icon.svg"
              alt="GeckoShield mark"
              className="h-8 w-8 rounded-lg"
            />
            <span className="text-base font-bold tracking-[-0.02em]">
              GeckoShield
            </span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex flex-wrap items-center gap-1 sm:gap-2"
          >
            <a
              href="#token-scanner"
              className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#525B57] transition-colors hover:bg-[#EFEFEA] hover:text-[#0F1412]"
            >
              Token Check
            </a>
            <a
              href="#wallet-xray"
              className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#525B57] transition-colors hover:bg-[#EFEFEA] hover:text-[#0F1412]"
            >
              Wallet X-Ray
            </a>
            <a
              href="#solana-blink"
              className="inline-flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-[#525B57] transition-colors hover:bg-[#EFEFEA] hover:text-[#0F1412]"
            >
              Solana Blink
            </a>
            <span
              aria-hidden="true"
              className="mx-1 hidden h-4 w-px bg-[#DFDFD8] md:inline-block"
            />
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden min-h-[44px] items-center gap-2 rounded-md px-3 text-xs font-medium text-[#525B57] transition-colors hover:text-[#15803D] md:inline-flex"
            >
              <span
                className="inline-block h-2 w-2 rounded-full bg-[#15803D]"
                aria-hidden="true"
              />
              Data by CoinGecko
            </a>
          </nav>
        </div>
      </header>

      <main id="main-content">
        <GeckoShieldApp />
      </main>

      <AttributionFooter />
    </div>
  );
}
