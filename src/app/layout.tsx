import type { Metadata } from "next";
import type { ReactNode } from "react";
import { WalletContextProvider } from "@/components/WalletContextProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "GeckoShield — Plain-English Solana Pre-Swap Safety Shield",
  description:
    "Check any Solana token for hidden mint permissions, wallet freeze risks, holder concentration, and real CoinGecko DEX liquidity before you swap.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <WalletContextProvider>{children}</WalletContextProvider>
      </body>
    </html>
  );
}
