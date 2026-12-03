# GeckoShield — Plain-English Solana Pre-Swap Safety Shield

**GeckoShield** is a zero-capital-required Solana consumer app designed for newcomers and everyday DEX traders. Paste any Solana token mint address (or inspect a wallet) to get an instant, plain-English safety verdict (**SAFE**, **CAUTION**, or **DANGER**) backed by live Solana RPC on-chain checks and CoinGecko market & DEX pool intelligence—plus a **Solana Action / Blink** endpoint.

## Quick Setup (Clean Machine)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Fill in your server-only CoinGecko API key in `.env`:
   ```env
   # Server-only CoinGecko API Key (never prefix with NEXT_PUBLIC_)
   COINGECKO_API_KEY=your_coingecko_api_key_here

   # Optional: "pro" | "demo" | "auto" (defaults to "auto", trying Pro/Analyst first)
   COINGECKO_API_TIER=auto

   # Optional: Solana RPC URL override (defaults to Solana Mainnet-Beta public RPC)
   SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
   ```
   > **Security note**: Never prefix `COINGECKO_API_KEY` with `NEXT_PUBLIC_` and never commit `.env` (`.gitignore` excludes `.env` and `.env.*` while preserving `.env.example`). All CoinGecko calls run strictly server-side inside `src/lib/coingecko.ts` and `src/app/api/**`.

3. **Run tests, typecheck, lint, and dev server**:
   ```bash
   npm test
   npx tsc --noEmit
   npm run lint
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## How Coingecko API is used

GeckoShield uses the CoinGecko API exclusively on the server (`src/lib/coingecko.ts`) to ground every market and DEX pool metric in live data:

1. **Tier-Aware Routing (Analyst/Pro & Demo)**:
   - Defaults to CoinGecko Analyst/Pro (`https://pro-api.coingecko.com/api/v3` with `x-cg-pro-api-key`).
   - If `COINGECKO_API_TIER` is set to `auto` (default) and the Pro endpoint rejects a Demo key (`400`/`401`/`403` without `error_code: 10002`), GeckoShield automatically retries once against `https://api.coingecko.com/api/v3` using `x-cg-demo-api-key` and caches the detected tier for that key in memory. Conversely, if a Pro key hits the Demo endpoint (`error_code: 10010`), it routes to Pro.
2. **Pre-Swap Token Lookup & Long-Tail Fallback**:
   - Primary price & 24h metrics: `GET /simple/token_price/solana?contract_addresses=<mint>&vs_currencies=usd&include_24hr_vol=true&include_24hr_change=true` (indexed defensively by canonical Base58 case).
   - Long-tail & DEX pool intelligence: `GET /onchain/networks/solana/tokens/{address}`, `GET /onchain/networks/solana/tokens/{address}/pools?include=base_token,quote_token,dex&sort=h24_volume_usd_liquidity_desc&page=1`, and `GET /onchain/networks/solana/tokens/{address}/top_holders` (providing verified Top-10 holder concentration when Solana public RPC rate-limits `getTokenLargestAccounts`).
   - For brand-new or unindexed SPL tokens where CoinGecko returns `404` or empty data, GeckoShield returns `market: null` and renders `"Market data unavailable on CoinGecko"` and `"Unavailable"` for missing metrics rather than fabricating values.
3. **Batched Wallet X-Ray Pricing**:
   - `fetchBatchTokenPrices` chunks wallet mints into batches of up to 50 addresses per `/simple/token_price/solana` call to minimize rate-limit exposure.
4. **Resilience & Caching**:
   - Every upstream request enforces an `8000ms` `AbortController` timeout (`HTTP 504`), parses `Retry-After` headers on `HTTP 429` (`Retry-After` propagated to the UI), validates upstream JSON shapes (`HTTP 502` on schema mismatch), and uses a bounded in-memory TTL cache (60s for token scans, 30s for wallet scans, max 500 entries) with in-flight request deduplication.

### CoinGecko Attribution
- API & Docs: [https://www.coingecko.com/en/api](https://www.coingecko.com/en/api)
- Brand Attribution Guide: [https://brand.coingecko.com/resources/attribution-guide](https://brand.coingecko.com/resources/attribution-guide)

Every view in GeckoShield that renders CoinGecko market or pool data displays `"Market & pool data by CoinGecko"` linking to `https://www.coingecko.com/en/api`.

## How Solana is used

1. **Live On-Chain Mint & Holder Checks (`src/lib/solana.ts`)**:
   - Connects to Solana Mainnet-Beta (`SOLANA_RPC_URL` or `https://api.mainnet-beta.solana.com`) with an `8000ms` `AbortController` timeout wrapper and `429 Retry-After` detection.
   - Validates every mint and wallet input as canonical Base58 via `PublicKey` (returning `HTTP 400` on malformed addresses).
   - Calls `getParsedAccountInfo` to confirm the account is an `SPL Token` (`Tokenkeg...`) or `Token-2022` (`TokenzQd...`) mint, extracting **Mint Authority**, **Freeze Authority**, `decimals`, and raw `supply`.
   - Calls `getTokenLargestAccounts` and computes exact `BigInt` **Top-10 Holder Share (%)**.
2. **Deterministic Plain-English Risk Scoring (`src/lib/scoring.ts`)**:
   - **DANGER**: Active Mint Authority (`!== null`), active Freeze Authority (`!== null`), or Top-10 Holder Share `>= 50%`.
   - **CAUTION**: No active Mint/Freeze traps and Top-10 `< 50%`, but CoinGecko market data is unavailable, pool liquidity `< $10,000`, or Top-10 share cannot be computed (e.g., zero supply).
   - **SAFE**: Mint & Freeze authorities revoked (`null`), Top-10 Holder Share `< 50%`, and verified CoinGecko pool liquidity `>= $10,000`.
3. **Wallet X-Ray (`src/components/WalletShield.tsx` & `src/app/api/wallet/route.ts`)**:
   - Connects via Wallet Standard (`@solana/wallet-adapter-react` with `wallets = []`) or accepts any pasted public wallet address for read-only inspection.
   - Queries both `SPL Token` and `Token-2022` token accounts (`getParsedTokenAccountsByOwner`), filters positive balances, and handles empty wallets cleanly (`"No SPL tokens were found in this wallet."`).
4. **Solana Action / Blink (`src/app/actions.json/route.ts` & `src/app/api/actions/check/route.ts`)**:
   - `GET /actions.json` serves the Solana Blinks root discovery manifest mapping `/api/actions/**` with `createActionHeaders({ chainId: "mainnet", actionVersion: "2.4.1" })`.
   - Responds to `OPTIONS`, `GET`, and `POST` with `createActionHeaders({ chainId: "mainnet", actionVersion: "2.4.1" })` (`Access-Control-Allow-Origin: *`, `X-Action-Version`, `X-Blockchain-Ids`).
   - `GET /api/actions/check?mint=<address>` returns a compliant `ActionGetResponse` Blink card.
   - `POST /api/actions/check?mint=<address>` runs the live GeckoShield pre-swap check and returns a compliant `@solana/actions` `TransactionResponse` via `createPostResponse` containing a `0`-lamport self-transfer + Memo attestation recording the verdict alongside a plain-English `message` summary.

## Project Structure

```
src/
├── app/
│   ├── actions.json/route.ts        # Solana Blinks root discovery manifest
│   ├── api/
│   │   ├── actions/check/route.ts   # Solana Action / Blink (OPTIONS, GET, POST)
│   │   ├── scan/route.ts            # Token Pre-Swap Shield API
│   │   └── wallet/route.ts          # Wallet X-Ray API
│   ├── globals.css
│   ├── icon.svg
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── AttributionFooter.tsx        # CoinGecko attribution footer
│   ├── GeckoShieldApp.tsx           # Client coordinator (Wallet -> Scanner)
│   ├── TokenScanner.tsx             # Pre-Swap Safety Shield UI
│   ├── WalletContextProvider.tsx    # SSR-safe Wallet Standard provider
│   └── WalletShield.tsx             # Wallet X-Ray UI
└── lib/
    ├── cache.ts                     # TTL cache, inflight dedup, 8s timeout, typed errors
    ├── cache.test.ts                # Vitest unit tests for TTL cache, Retry-After & timeout
    ├── coingecko.ts                 # Server-only CoinGecko Pro/Demo + Onchain client
    ├── coingecko.test.ts            # Vitest regression tests for CoinGecko & Blink fallback
    ├── scan.ts                      # Shared scan orchestration & HTTP error mapping
    ├── scoring.ts                   # Pure deterministic risk evaluator
    ├── scoring.test.ts              # Vitest unit test suite
    └── solana.ts                    # Solana RPC mint/holder/wallet reader & Base58 validation
```

## Screenshots

1. **Pre-Swap Safety Shield Hero & 4-Gate Telemetry:**
   ![GeckoShield Hero](public/screenshots/04-hero-overview.png)

2. **Pre-Swap Safety Shield (`SAFE` — BONK live mainnet check & CoinGecko pool depth):**
   ![GeckoShield BONK Safe Scan](public/screenshots/01-bonk-scan.png)

3. **Plain-English Authority Risk Warning (`DANGER` — USDC Mint & Freeze Authority check):**
   ![GeckoShield USDC Authority Warning](public/screenshots/02-usdc-warning.png)

4. **Wallet X-Ray (Live SPL Token Holdings priced via CoinGecko + one-click Shield Check):**
   ![GeckoShield Wallet X-Ray](public/screenshots/03-wallet-xray.png)
