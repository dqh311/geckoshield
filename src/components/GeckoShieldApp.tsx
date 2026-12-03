"use client";

import React, { useState } from "react";
import { TokenScanner } from "@/components/TokenScanner";
import { WalletShield } from "@/components/WalletShield";

export function GeckoShieldApp() {
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [triggerNonce, setTriggerNonce] = useState(0);

  const handleSelectToken = (mint: string) => {
    setSelectedMint(mint);
    setTriggerNonce((n) => n + 1);
    if (typeof document !== "undefined") {
      document.getElementById("token-scanner")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  return (
    <div className="space-y-8">
      <TokenScanner
        externalMint={selectedMint}
        externalTriggerNonce={triggerNonce}
      />
      <WalletShield onSelectTokenForScan={handleSelectToken} />
    </div>
  );
}
