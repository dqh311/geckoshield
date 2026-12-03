import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  MAX_BATCH_MINTS,
  fetchBatchTokenPrices,
  fetchOnchainTopHolders,
  fetchTokenMarketData,
} from "@/lib/coingecko";
import { mapErrorToApiResponse, runTokenScan } from "@/lib/scan";
import { validateSolanaAddress } from "@/lib/solana";
import { POST as actionsPost } from "@/app/api/actions/check/route";

const WSOL_CANONICAL = "So11111111111111111111111111111111111111112";
const WSOL_LOWERCASE = "so11111111111111111111111111111111111111112";
const TEST_WALLET = "CLtm4xXhPjkKNCxwfddntKGr8Au7NDey9qUuC3urufNM";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("CoinGecko Base58 case sensitivity", () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.COINGECKO_API_KEY;
  const originalTier = process.env.COINGECKO_API_TIER;

  beforeEach(() => {
    process.env.COINGECKO_API_KEY = "test-cg-key";
    process.env.COINGECKO_API_TIER = "pro";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.COINGECKO_API_KEY;
    } else {
      process.env.COINGECKO_API_KEY = originalApiKey;
    }
    if (originalTier === undefined) {
      delete process.env.COINGECKO_API_TIER;
    } else {
      process.env.COINGECKO_API_TIER = originalTier;
    }
  });

  it("does not misattribute Wrapped SOL price to distinct lowercase Base58 mint", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("/simple/token_price/solana")) {
        // Simulate CoinGecko folding lowercase query key to canonical Wrapped SOL key
        return jsonResponse({
          [WSOL_CANONICAL]: {
            usd: 72.26,
            usd_24h_vol: 1_000_000,
            usd_24h_change: 1.5,
          },
        });
      }

      if (url.includes("/onchain/networks/solana/tokens/") && url.includes("/pools")) {
        return jsonResponse({ data: [] }, 200);
      }

      if (url.includes("/onchain/networks/solana/tokens/")) {
        return jsonResponse({ errors: [{ status: "404" }] }, 404);
      }

      return jsonResponse({}, 404);
    }) as typeof fetch;

    const market = await fetchTokenMarketData(WSOL_LOWERCASE);
    expect(market).toBeNull();
  });

  it("returns simple market data when response key matches exact queried Base58 mint", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("/simple/token_price/solana")) {
        return jsonResponse({
          [WSOL_CANONICAL]: {
            usd: 150.25,
            usd_24h_vol: 5_000_000,
            usd_24h_change: -2.4,
          },
        });
      }

      if (url.includes("/onchain/networks/solana/tokens/") && url.includes("/pools")) {
        return jsonResponse({ data: [] }, 200);
      }

      if (url.includes("/onchain/networks/solana/tokens/")) {
        return jsonResponse({ errors: [{ status: "404" }] }, 404);
      }

      return jsonResponse({}, 404);
    }) as typeof fetch;

    const market = await fetchTokenMarketData(WSOL_CANONICAL);
    expect(market).not.toBeNull();
    expect(market?.source).toBe("simple_only");
    expect(market?.priceUsd).toBe(150.25);
    expect(market?.volume24hUsd).toBe(5_000_000);
    expect(market?.priceChange24hPct).toBe(-2.4);
  });
});

describe("Solana Action POST ?mint= fallback", () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.COINGECKO_API_KEY;
  const originalTier = process.env.COINGECKO_API_TIER;

  beforeEach(() => {
    process.env.COINGECKO_API_KEY = "test-cg-key";
    process.env.COINGECKO_API_TIER = "pro";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.COINGECKO_API_KEY;
    } else {
      process.env.COINGECKO_API_KEY = originalApiKey;
    }
    if (originalTier === undefined) {
      delete process.env.COINGECKO_API_TIER;
    } else {
      process.env.COINGECKO_API_TIER = originalTier;
    }
  });

  it("falls back to body.data.mint when ?mint= query param is empty", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("coingecko.com")) {
        if (url.includes("/simple/token_price/solana")) {
          return jsonResponse({
            [WSOL_CANONICAL]: {
              usd: 150,
              usd_24h_vol: 1_000_000,
              usd_24h_change: 1.2,
            },
          });
        }
        if (url.includes("/pools")) {
          return jsonResponse({
            data: [
              {
                id: "pool1",
                attributes: {
                  address: "pool1",
                  name: "SOL / USDC",
                  reserve_in_usd: "500000",
                  volume_usd: { h24: "100000" },
                  price_change_percentage: { h24: "1.2" },
                  pool_created_at: "2024-01-01T00:00:00Z",
                },
              },
            ],
          });
        }
        return jsonResponse({
          data: {
            attributes: {
              name: "Wrapped SOL",
              symbol: "SOL",
              price_usd: "150",
              volume_usd: { h24: "1000000" },
            },
          },
        });
      }

      const rawBody = typeof init?.body === "string" ? init.body : "{}";
      const rpcReq = JSON.parse(rawBody) as { id?: number; method?: string };
      const id = rpcReq.id ?? 1;

      if (rpcReq.method === "getAccountInfo") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: {
              owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              lamports: 1000000,
              executable: false,
              rentEpoch: 0,
              data: {
                program: "spl-token",
                space: 82,
                parsed: {
                  type: "mint",
                  info: {
                    mintAuthority: null,
                    freezeAuthority: null,
                    supply: "1000000000",
                    decimals: 9,
                  },
                },
              },
            },
          },
        });
      }

      if (rpcReq.method === "getTokenLargestAccounts") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: [
              {
                address: "11111111111111111111111111111111",
                amount: "100000000",
                decimals: 9,
                uiAmount: 0.1,
                uiAmountString: "0.1",
              },
            ],
          },
        });
      }

      if (rpcReq.method === "getLatestBlockhash") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: {
              blockhash: "11111111111111111111111111111111",
              lastValidBlockHeight: 123456,
            },
          },
        });
      }

      return jsonResponse({ jsonrpc: "2.0", id, result: null });
    }) as typeof fetch;

    const req = new NextRequest("http://localhost:3000/api/actions/check?mint=%20%20", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        account: TEST_WALLET,
        data: { mint: WSOL_CANONICAL },
      }),
    });

    const res = await actionsPost(req);
    const bodyText = await res.text();
    expect(res.status, bodyText).toBe(200);
    const json = JSON.parse(bodyText) as {
      type: string;
      transaction: string;
      message: string;
    };
    expect(json.type).toBe("transaction");
    expect(json.message).toContain("[SAFE]");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("falls back to body.mint when ?mint= is empty and body.data.mint is absent", async () => {
    const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("coingecko.com")) {
        if (url.includes("/simple/token_price/solana")) {
          return jsonResponse({
            [USDC_MINT]: {
              usd: 1.0,
              usd_24h_vol: 5_000_000,
              usd_24h_change: 0.01,
            },
          });
        }
        if (url.includes("/pools")) {
          return jsonResponse({
            data: [
              {
                id: "pool2",
                attributes: {
                  address: "pool2",
                  name: "USDC / SOL",
                  reserve_in_usd: "800000",
                  volume_usd: { h24: "200000" },
                  price_change_percentage: { h24: "0.01" },
                  pool_created_at: "2024-01-01T00:00:00Z",
                },
              },
            ],
          });
        }
        return jsonResponse({
          data: {
            attributes: {
              name: "USD Coin",
              symbol: "USDC",
              price_usd: "1.0",
              volume_usd: { h24: "5000000" },
            },
          },
        });
      }

      const rawBody = typeof init?.body === "string" ? init.body : "{}";
      const rpcReq = JSON.parse(rawBody) as { id?: number; method?: string };
      const id = rpcReq.id ?? 1;

      if (rpcReq.method === "getAccountInfo") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: {
              owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              lamports: 1000000,
              executable: false,
              rentEpoch: 0,
              data: {
                program: "spl-token",
                space: 82,
                parsed: {
                  type: "mint",
                  info: {
                    mintAuthority: null,
                    freezeAuthority: null,
                    supply: "1000000000",
                    decimals: 6,
                  },
                },
              },
            },
          },
        });
      }

      if (rpcReq.method === "getTokenLargestAccounts") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: [
              {
                address: TEST_WALLET,
                amount: "100000000",
                decimals: 6,
                uiAmount: 100,
                uiAmountString: "100",
              },
            ],
          },
        });
      }

      if (rpcReq.method === "getLatestBlockhash") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: {
              blockhash: "11111111111111111111111111111111",
              lastValidBlockHeight: 123456,
            },
          },
        });
      }

      return jsonResponse({ jsonrpc: "2.0", id, result: null });
    }) as typeof fetch;

    const req = new NextRequest("http://localhost:3000/api/actions/check?mint=", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        account: TEST_WALLET,
        mint: USDC_MINT,
      }),
    });

    const res = await actionsPost(req);
    const bodyText = await res.text();
    expect(res.status, bodyText).toBe(200);
    const json = JSON.parse(bodyText) as {
      type: string;
      transaction: string;
      message: string;
    };
    expect(json.type).toBe("transaction");
    expect(json.message).toContain("[SAFE]");
  });
});

describe("CoinGecko Onchain top_holders fallback", () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.COINGECKO_API_KEY;
  const originalTier = process.env.COINGECKO_API_TIER;

  beforeEach(() => {
    process.env.COINGECKO_API_KEY = "test-cg-key";
    process.env.COINGECKO_API_TIER = "pro";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.COINGECKO_API_KEY;
    } else {
      process.env.COINGECKO_API_KEY = originalApiKey;
    }
    if (originalTier === undefined) {
      delete process.env.COINGECKO_API_TIER;
    } else {
      process.env.COINGECKO_API_TIER = originalTier;
    }
  });

  it("parses /onchain/networks/solana/tokens/{mint}/top_holders and sums top-10 share", async () => {
    const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      expect(url).toContain(`/onchain/networks/solana/tokens/${BONK_MINT}/top_holders`);
      return jsonResponse({
        data: {
          id: `solana_${BONK_MINT}`,
          type: "top_holder",
          attributes: {
            holders: [
              { rank: 1, address: "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j", label: null, amount: "9147095173273.732", percentage: "10.3951" },
              { rank: 2, address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", label: "Wallet 3", amount: "8346946754592.07", percentage: "9.4858" },
            ],
          },
        },
      });
    }) as typeof fetch;

    const result = await fetchOnchainTopHolders(BONK_MINT);
    expect(result).not.toBeNull();
    expect(result?.topHolders).toHaveLength(2);
    expect(result?.top10HolderPct).toBe(19.88);
    expect(result?.topHolders[0]?.address).toBe("51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j");
    expect(result?.topHolders[0]?.sharePct).toBe(10.4);
  });

  it("populates top10HolderPct from CoinGecko /top_holders when Solana RPC getTokenLargestAccounts returns 429", async () => {
    const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("coingecko.com")) {
        if (url.includes("/simple/token_price/solana")) {
          return jsonResponse({
            [BONK_MINT]: { usd: 0.00000214, usd_24h_vol: 19_000_000, usd_24h_change: -0.12 },
          });
        }
        if (url.includes("/top_holders")) {
          return jsonResponse({
            data: {
              attributes: {
                holders: [
                  { rank: 1, address: "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j", label: null, amount: "9147095173273.732", percentage: "10.3951" },
                  { rank: 2, address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", label: "Wallet 3", amount: "8346946754592.07", percentage: "9.4858" },
                ],
              },
            },
          });
        }
        if (url.includes("/pools")) {
          return jsonResponse({
            data: [
              {
                id: "bonk_pool",
                attributes: {
                  address: "5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9",
                  name: "Bonk / SOL",
                  reserve_in_usd: "1200000",
                  volume_usd: { h24: "500000" },
                  price_change_percentage: { h24: "-0.12" },
                  pool_created_at: "2023-01-01T00:00:00Z",
                },
              },
            ],
          });
        }
        return jsonResponse({
          data: {
            attributes: {
              name: "Bonk",
              symbol: "Bonk",
              price_usd: "0.00000214",
              volume_usd: { h24: "19000000" },
            },
          },
        });
      }

      const rawBody = typeof init?.body === "string" ? init.body : "{}";
      const rpcReq = JSON.parse(rawBody) as { id?: number; method?: string };
      const id = rpcReq.id ?? 1;

      if (rpcReq.method === "getAccountInfo") {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          result: {
            context: { slot: 1 },
            value: {
              owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              lamports: 1000000,
              executable: false,
              rentEpoch: 0,
              data: {
                program: "spl-token",
                space: 82,
                parsed: {
                  type: "mint",
                  info: {
                    mintAuthority: null,
                    freezeAuthority: null,
                    supply: "8799426389387749403",
                    decimals: 5,
                  },
                },
              },
            },
          },
        });
      }

      if (rpcReq.method === "getTokenLargestAccounts") {
        return jsonResponse({ jsonrpc: "2.0", error: { code: 429, message: "Too many requests for a specific RPC call" }, id }, 429);
      }

      return jsonResponse({ jsonrpc: "2.0", id, result: null });
    }) as typeof fetch;

    const scan = await runTokenScan(BONK_MINT);
    expect(scan.onChain.mintAuthority).toBeNull();
    expect(scan.onChain.freezeAuthority).toBeNull();
    expect(scan.onChain.top10HolderPct).toBe(19.88);
    expect(scan.onChain.topHolders).toHaveLength(2);
    expect(scan.assessment.verdict).toBe("SAFE");
  });
});

describe("Security boundary regression tests", () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.COINGECKO_API_KEY;
  const originalTier = process.env.COINGECKO_API_TIER;

  beforeEach(() => {
    process.env.COINGECKO_API_KEY = "test-cg-key";
    process.env.COINGECKO_API_TIER = "pro";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.COINGECKO_API_KEY;
    } else {
      process.env.COINGECKO_API_KEY = originalApiKey;
    }
    if (originalTier === undefined) {
      delete process.env.COINGECKO_API_TIER;
    } else {
      process.env.COINGECKO_API_TIER = originalTier;
    }
  });

  it("drops unsafe non-HTTPS image_url values from CoinGecko responses", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/simple/token_price/solana")) {
        return jsonResponse({
          [WSOL_CANONICAL]: { usd: 71.0, usd_24h_vol: 1000, usd_24h_change: 0 },
        });
      }
      if (url.includes("/pools")) {
        return jsonResponse({ data: [] }, 200);
      }
      return jsonResponse({
        data: {
          attributes: {
            name: "Wrapped SOL",
            symbol: "SOL",
            image_url: "javascript:alert(1)",
            price_usd: "71.0",
            volume_usd: { h24: "1000" },
          },
        },
      });
    }) as typeof fetch;

    const market = await fetchTokenMarketData(WSOL_CANONICAL);
    expect(market).not.toBeNull();
    expect(market?.imageUrl).toBeNull();
  });

  it("caps fetchBatchTokenPrices to MAX_BATCH_MINTS (2 upstream batches max)", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({})) as unknown as typeof fetch;
    globalThis.fetch = fetchMock;

    const manyMints = Array.from({ length: 140 }, (_, i) => `MintAddress${i}1111111111111111111111111111111`);
    const result = await fetchBatchTokenPrices(manyMints);

    expect(Object.keys(result)).toHaveLength(MAX_BATCH_MINTS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sanitizes unexpected internal errors instead of reflecting raw RPC/secret strings", async () => {
    const res = mapErrorToApiResponse(
      new Error("fetch failed for https://mainnet.helius-rpc.com/?api-key=secret123")
    );
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe("INTERNAL_ERROR");
    expect(body.error).not.toContain("secret123");
    expect(body.error).not.toContain("helius");
  });

  it("rejects oversized address inputs before Base58 decoding", () => {
    expect(() => validateSolanaAddress("1".repeat(128), "Solana token mint address")).toThrow(
      /exceeds maximum/i
    );
  });
});
