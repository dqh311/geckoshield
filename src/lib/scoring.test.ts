import { describe, expect, it } from "vitest";
import { InvalidAddressError } from "@/lib/cache";
import {
  LIQUIDITY_SAFE_THRESHOLD_USD,
  TOP10_DANGER_THRESHOLD_PCT,
  evaluateTokenRisk,
  type TokenRiskInput,
} from "@/lib/scoring";
import { validateSolanaAddress } from "@/lib/solana";

const SAMPLE_AUTHORITY = "So11111111111111111111111111111111111111112";

function makeSafeInput(overrides: Partial<TokenRiskInput> = {}): TokenRiskInput {
  return {
    mintAuthority: null,
    freezeAuthority: null,
    top10HolderPct: 18.5,
    liquidityUsd: 250_000,
    hasMarketData: true,
    ...overrides,
  };
}

describe("evaluateTokenRisk", () => {
  it("returns SAFE when mint & freeze are revoked, top-10 < 50%, and liquidity >= $10,000", () => {
    const result = evaluateTokenRisk(makeSafeInput());

    expect(result.verdict).toBe("SAFE");
    expect(result.checks.every((c) => c.status === "PASS")).toBe(true);
    expect(result.headline).toMatch(/Safety Checks Passed/i);
  });

  it("returns DANGER when Mint Authority is active", () => {
    const result = evaluateTokenRisk(
      makeSafeInput({ mintAuthority: SAMPLE_AUTHORITY })
    );

    expect(result.verdict).toBe("DANGER");
    const mintCheck = result.checks.find((c) => c.id === "mint_authority");
    expect(mintCheck?.status).toBe("FAIL");
    expect(result.summary).toMatch(/mint more tokens/i);
  });

  it("returns DANGER when Freeze Authority is active", () => {
    const result = evaluateTokenRisk(
      makeSafeInput({ freezeAuthority: SAMPLE_AUTHORITY })
    );

    expect(result.verdict).toBe("DANGER");
    const freezeCheck = result.checks.find((c) => c.id === "freeze_authority");
    expect(freezeCheck?.status).toBe("FAIL");
    expect(result.summary).toMatch(/freeze wallets/i);
  });

  it("returns DANGER when Top-10 holder concentration is >= 50% (including exact 50% boundary)", () => {
    const atExactBoundary = evaluateTokenRisk(
      makeSafeInput({ top10HolderPct: TOP10_DANGER_THRESHOLD_PCT })
    );
    expect(atExactBoundary.verdict).toBe("DANGER");
    expect(
      atExactBoundary.checks.find((c) => c.id === "top10_concentration")?.status
    ).toBe("FAIL");

    const aboveBoundary = evaluateTokenRisk(makeSafeInput({ top10HolderPct: 74.2 }));
    expect(aboveBoundary.verdict).toBe("DANGER");

    const justBelowBoundary = evaluateTokenRisk(makeSafeInput({ top10HolderPct: 49.99 }));
    expect(justBelowBoundary.verdict).toBe("SAFE");
  });

  it("returns CAUTION when liquidity is below $10,000 (and SAFE at exact $10,000 boundary)", () => {
    const lowLiq = evaluateTokenRisk(
      makeSafeInput({ liquidityUsd: LIQUIDITY_SAFE_THRESHOLD_USD - 0.01 })
    );
    expect(lowLiq.verdict).toBe("CAUTION");
    expect(lowLiq.checks.find((c) => c.id === "liquidity")?.status).toBe("WARN");

    const zeroLiq = evaluateTokenRisk(makeSafeInput({ liquidityUsd: 0 }));
    expect(zeroLiq.verdict).toBe("CAUTION");

    const exactBoundary = evaluateTokenRisk(
      makeSafeInput({ liquidityUsd: LIQUIDITY_SAFE_THRESHOLD_USD })
    );
    expect(exactBoundary.verdict).toBe("SAFE");
  });

  it("returns CAUTION with partial report when CoinGecko market data is null", () => {
    const result = evaluateTokenRisk(
      makeSafeInput({
        hasMarketData: false,
        liquidityUsd: null,
      })
    );

    expect(result.verdict).toBe("CAUTION");
    expect(result.checks.find((c) => c.id === "mint_authority")?.status).toBe("PASS");
    expect(result.checks.find((c) => c.id === "freeze_authority")?.status).toBe("PASS");
    expect(result.checks.find((c) => c.id === "liquidity")?.status).toBe("UNAVAILABLE");
    expect(result.checks.find((c) => c.id === "market_data")?.status).toBe("UNAVAILABLE");
    expect(result.summary).toMatch(/liquidity data is unavailable/i);
  });

  it("returns CAUTION when top-10 holder share is null (e.g., zero supply)", () => {
    const result = evaluateTokenRisk(makeSafeInput({ top10HolderPct: null }));

    expect(result.verdict).toBe("CAUTION");
    expect(result.checks.find((c) => c.id === "top10_concentration")?.status).toBe(
      "UNAVAILABLE"
    );
  });

  it("prioritizes DANGER over CAUTION when both active authorities and missing market data occur", () => {
    const result = evaluateTokenRisk({
      mintAuthority: SAMPLE_AUTHORITY,
      freezeAuthority: SAMPLE_AUTHORITY,
      top10HolderPct: 80,
      liquidityUsd: null,
      hasMarketData: false,
    });

    expect(result.verdict).toBe("DANGER");
    expect(result.checks.find((c) => c.id === "mint_authority")?.status).toBe("FAIL");
    expect(result.checks.find((c) => c.id === "freeze_authority")?.status).toBe("FAIL");
    expect(result.checks.find((c) => c.id === "top10_concentration")?.status).toBe("FAIL");
    expect(result.checks.find((c) => c.id === "market_data")?.status).toBe("UNAVAILABLE");
  });

  it("treats negative top10HolderPct or negative liquidityUsd as UNAVAILABLE (CAUTION)", () => {
    const result = evaluateTokenRisk(
      makeSafeInput({ top10HolderPct: -5, liquidityUsd: -100 })
    );

    expect(result.verdict).toBe("CAUTION");
    const top10Check = result.checks.find((c) => c.id === "top10_concentration");
    const liqCheck = result.checks.find((c) => c.id === "liquidity");
    expect(top10Check?.status).toBe("UNAVAILABLE");
    expect(top10Check?.detail).not.toContain("-5");
    expect(liqCheck?.status).toBe("UNAVAILABLE");
    expect(liqCheck?.detail).not.toContain("-100");
  });

  it("is strictly deterministic for identical inputs", () => {
    const input = makeSafeInput({ liquidityUsd: 4200, top10HolderPct: 33.3 });
    expect(evaluateTokenRisk(input)).toEqual(evaluateTokenRisk(input));
  });
});

describe("validateSolanaAddress", () => {
  it("accepts valid canonical Solana Base58 mint and wallet addresses", () => {
    const wrappedSol = validateSolanaAddress(
      "  So11111111111111111111111111111111111111112  "
    );
    expect(wrappedSol.toBase58()).toBe("So11111111111111111111111111111111111111112");

    const usdc = validateSolanaAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    expect(usdc.toBase58()).toBe("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  });

  it("throws InvalidAddressError on empty, malformed, or non-Base58 addresses", () => {
    expect(() => validateSolanaAddress("")).toThrow(InvalidAddressError);
    expect(() => validateSolanaAddress("   ")).toThrow(InvalidAddressError);
    expect(() => validateSolanaAddress(null)).toThrow(InvalidAddressError);
    expect(() => validateSolanaAddress("not-a-solana-address")).toThrow(
      InvalidAddressError
    );
    // Contains forbidden Base58 chars 0 / O / I / l
    expect(() =>
      validateSolanaAddress("0OIl1111111111111111111111111111111111111111")
    ).toThrow(InvalidAddressError);
    // Too short / wrong byte length
    expect(() => validateSolanaAddress("12345")).toThrow(InvalidAddressError);
    // Case-sensitive: lowercase 'so111...' is NOT Wrapped SOL
    expect(
      validateSolanaAddress("so11111111111111111111111111111111111111112").toBase58()
    ).not.toBe("So11111111111111111111111111111111111111112");
  });
});
