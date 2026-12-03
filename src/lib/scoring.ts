export type RiskVerdict = "SAFE" | "CAUTION" | "DANGER";

export type RiskCheckId =
  | "mint_authority"
  | "freeze_authority"
  | "top10_concentration"
  | "liquidity"
  | "market_data";

export type RiskCheckStatus = "PASS" | "WARN" | "FAIL" | "UNAVAILABLE";

export interface RiskCheckItem {
  id: RiskCheckId;
  label: string;
  status: RiskCheckStatus;
  detail: string;
}

export interface TokenRiskInput {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPct: number | null;
  liquidityUsd: number | null;
  hasMarketData: boolean;
}

export interface TokenRiskAssessment {
  verdict: RiskVerdict;
  headline: string;
  summary: string;
  checks: RiskCheckItem[];
}

export const TOP10_DANGER_THRESHOLD_PCT = 50;
export const LIQUIDITY_SAFE_THRESHOLD_USD = 10_000;

function formatUsdWhole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function evaluateTokenRisk(input: TokenRiskInput): TokenRiskAssessment {
  const hasMintAuthority = input.mintAuthority !== null;
  const hasFreezeAuthority = input.freezeAuthority !== null;

  const top10Pct =
    input.top10HolderPct !== null &&
    Number.isFinite(input.top10HolderPct) &&
    input.top10HolderPct >= 0
      ? input.top10HolderPct
      : null;

  const liquidityUsd =
    input.liquidityUsd !== null &&
    Number.isFinite(input.liquidityUsd) &&
    input.liquidityUsd >= 0
      ? input.liquidityUsd
      : null;

  const hasHighConcentration =
    top10Pct !== null && top10Pct >= TOP10_DANGER_THRESHOLD_PCT;

  const missingConcentration = top10Pct === null;

  const hasValidLiquidity = input.hasMarketData && liquidityUsd !== null;

  const isLowLiquidity =
    hasValidLiquidity && liquidityUsd < LIQUIDITY_SAFE_THRESHOLD_USD;

  const checks: RiskCheckItem[] = [
    hasMintAuthority
      ? {
          id: "mint_authority",
          label: "Mint Authority Active",
          status: "FAIL",
          detail:
            "The token creator can still print unlimited new tokens at any time, which could dilute your value to zero.",
        }
      : {
          id: "mint_authority",
          label: "Mint Authority Revoked",
          status: "PASS",
          detail:
            "Nobody can create extra tokens anymore — the maximum supply is locked on-chain.",
        },
    hasFreezeAuthority
      ? {
          id: "freeze_authority",
          label: "Freeze Authority Active",
          status: "FAIL",
          detail:
            "The token creator can freeze holder wallets, which could stop you from selling or moving your tokens.",
        }
      : {
          id: "freeze_authority",
          label: "Freeze Authority Revoked",
          status: "PASS",
          detail:
            "Nobody can freeze your wallet or block you from transferring or selling this token.",
        },
    missingConcentration
      ? {
          id: "top10_concentration",
          label: "Top-10 Holder Share",
          status: "UNAVAILABLE",
          detail:
            "Holder concentration could not be calculated because the current on-chain supply is zero or unavailable.",
        }
      : hasHighConcentration
        ? {
            id: "top10_concentration",
            label: "Top-10 Holder Share",
            status: "FAIL",
            detail: `The top 10 wallets own ${(input.top10HolderPct as number).toFixed(1)}% of all tokens (50%+ warning limit). If a few large holders sell, the price can drop sharply.`,
          }
        : {
            id: "top10_concentration",
            label: "Top-10 Holder Share",
            status: "PASS",
            detail: `The top 10 wallets hold ${(input.top10HolderPct as number).toFixed(1)}% of the supply, below our 50% concentration risk threshold.`,
          },
    !hasValidLiquidity
      ? {
          id: "liquidity",
          label: "Trading Pool Liquidity",
          status: "UNAVAILABLE",
          detail:
            "Pool liquidity is unavailable on CoinGecko, so we cannot verify whether there is enough cash in the pool for a clean swap.",
        }
      : isLowLiquidity
        ? {
            id: "liquidity",
            label: "Trading Pool Liquidity",
            status: "WARN",
            detail: `Pool liquidity is $${formatUsdWhole(input.liquidityUsd as number)}, which is under $10,000. Thin pools often suffer large price swings when you buy or sell.`,
          }
        : {
            id: "liquidity",
            label: "Trading Pool Liquidity",
            status: "PASS",
            detail: `Pool liquidity is $${formatUsdWhole(input.liquidityUsd as number)}, above our $10,000 minimum depth check.`,
          },
    input.hasMarketData
      ? {
          id: "market_data",
          label: "CoinGecko Market Data",
          status: "PASS",
          detail: "Market pricing and DEX pool metrics were retrieved from CoinGecko.",
        }
      : {
          id: "market_data",
          label: "CoinGecko Market Data",
          status: "UNAVAILABLE",
          detail:
            "Market data unavailable on CoinGecko. This may be a brand-new or unindexed long-tail token.",
        },
  ];

  // Deterministic verdict hierarchy: DANGER > CAUTION > SAFE
  if (hasMintAuthority || hasFreezeAuthority || hasHighConcentration) {
    const dangerReasons: string[] = [];
    if (hasMintAuthority) dangerReasons.push("the creator can mint more tokens");
    if (hasFreezeAuthority) dangerReasons.push("the creator can freeze wallets");
    if (hasHighConcentration) dangerReasons.push("top 10 wallets hold 50%+ of the supply");

    return {
      verdict: "DANGER",
      headline: "High Risk Detected Before Swapping",
      summary: `Stop and review carefully: ${dangerReasons.join(", ")}. Swapping into this token carries serious risk of losing funds.`,
      checks,
    };
  }

  if (!input.hasMarketData || !hasValidLiquidity || isLowLiquidity || missingConcentration) {
    const cautionReasons: string[] = [];
    if (!input.hasMarketData || !hasValidLiquidity) {
      cautionReasons.push("CoinGecko market liquidity data is unavailable");
    } else if (isLowLiquidity) {
      cautionReasons.push("pool liquidity is below $10,000");
    }
    if (missingConcentration) {
      cautionReasons.push("holder distribution could not be verified");
    }

    return {
      verdict: "CAUTION",
      headline: "Proceed With Caution",
      summary: `No critical mint or freeze traps were found on-chain, but ${cautionReasons.join(" and ")}. Double-check before swapping large amounts.`,
      checks,
    };
  }

  return {
    verdict: "SAFE",
    headline: "Basic Safety Checks Passed",
    summary:
      "Mint and freeze controls are permanently turned off, ownership is not heavily concentrated in top 10 wallets, and trading pools hold at least $10,000 in liquidity.",
    checks,
  };
}
