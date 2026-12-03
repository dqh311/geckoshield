import { NextRequest, NextResponse } from "next/server";
import {
  MEMO_PROGRAM_ID,
  createActionHeaders,
  createPostResponse,
  type ActionError,
  type ActionGetResponse,
  type ActionPostRequest,
} from "@solana/actions";
import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  InvalidAddressError,
  MissingConfigError,
  UpstreamRateLimitError,
  UpstreamSchemaError,
  UpstreamTimeoutError,
} from "@/lib/cache";
import { runTokenScan } from "@/lib/scan";
import { createSolanaConnection, validateSolanaAddress } from "@/lib/solana";

export const dynamic = "force-dynamic";

const ACTION_HEADERS = createActionHeaders({
  chainId: "mainnet",
  actionVersion: "2.4.1",
});

function actionErrorResponse(error: unknown): NextResponse {
  if (error instanceof InvalidAddressError) {
    const body: ActionError = { message: error.message };
    return NextResponse.json(body, { status: 400, headers: ACTION_HEADERS });
  }
  if (error instanceof MissingConfigError) {
    const body: ActionError = { message: error.message };
    return NextResponse.json(body, { status: 500, headers: ACTION_HEADERS });
  }
  if (error instanceof UpstreamRateLimitError) {
    const body: ActionError = { message: error.message };
    return NextResponse.json(body, {
      status: 429,
      headers: {
        ...ACTION_HEADERS,
        "Retry-After": String(error.retryAfterSeconds),
      },
    });
  }
  if (error instanceof UpstreamTimeoutError) {
    const body: ActionError = { message: error.message };
    return NextResponse.json(body, { status: 504, headers: ACTION_HEADERS });
  }
  if (error instanceof UpstreamSchemaError) {
    const body: ActionError = { message: error.message };
    return NextResponse.json(body, { status: 502, headers: ACTION_HEADERS });
  }

  const message =
    error instanceof Error && error.message
      ? error.message
      : "Unable to complete GeckoShield safety check.";
  const body: ActionError = { message };
  return NextResponse.json(body, { status: 500, headers: ACTION_HEADERS });
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 204,
    headers: ACTION_HEADERS,
  });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const origin = request.nextUrl.origin;
    const rawMint = request.nextUrl.searchParams.get("mint");

    let validatedMint: string | null = null;
    if (rawMint !== null && rawMint.trim().length > 0) {
      validatedMint = validateSolanaAddress(
        rawMint,
        "Solana token mint address"
      ).toBase58();
    }

    const payload: ActionGetResponse = {
      type: "action",
      icon: `${origin}/icon.svg`,
      title: validatedMint
        ? `GeckoShield Check: ${validatedMint.slice(0, 6)}...${validatedMint.slice(-4)}`
        : "GeckoShield — Pre-Swap Token Safety Shield",
      description:
        "Inspect any Solana token for active Mint Authority, Freeze Authority, Top-10 Holder share, and CoinGecko DEX pool liquidity before swapping. Market & pool data by CoinGecko.",
      label: validatedMint ? "Verify Token Safety" : "Run Safety Check",
      links: {
        actions: validatedMint
          ? [
              {
                type: "transaction",
                label: "Verify Token Safety & Record Memo",
                href: `${origin}/api/actions/check?mint=${encodeURIComponent(
                  validatedMint
                )}`,
              },
            ]
          : [
              {
                type: "transaction",
                label: "Check Token",
                href: `${origin}/api/actions/check?mint={mint}`,
                parameters: [
                  {
                    name: "mint",
                    label: "Paste Solana Token Mint Address",
                    required: true,
                    type: "text",
                  },
                ],
              },
            ],
      },
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: ACTION_HEADERS,
    });
  } catch (error) {
    return actionErrorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    let body: ActionPostRequest & {
      mint?: string;
      data?: { mint?: string };
    };
    try {
      body = (await request.json()) as ActionPostRequest & {
        mint?: string;
        data?: { mint?: string };
      };
    } catch {
      const errBody: ActionError = {
        message: "Request body must be valid JSON with a Solana account.",
      };
      return NextResponse.json(errBody, { status: 400, headers: ACTION_HEADERS });
    }

    const accountPubkey = validateSolanaAddress(body?.account, "Solana account");

    const rawMint =
      request.nextUrl.searchParams.get("mint")?.trim() ||
      (typeof body?.data?.mint === "string" ? body.data.mint.trim() : "") ||
      (typeof body?.mint === "string" ? body.mint.trim() : "") ||
      null;

    const scan = await runTokenScan(rawMint ?? "");

    const connection = createSolanaConnection();
    const { blockhash, lastValidBlockHeight } =
      await connection.getLatestBlockhash("confirmed");

    const liquidityTag =
      scan.market?.liquidityUsd !== null && scan.market?.liquidityUsd !== undefined
        ? `$${Math.round(scan.market.liquidityUsd).toLocaleString("en-US")}`
        : "Unavailable";

    const memoText = `GeckoShield|mint=${scan.mint}|verdict=${scan.assessment.verdict}|liq=${liquidityTag}`;

    // Include a 0-lamport self-transfer alongside Memo so createPostResponse never rejects
    // memo-only transactions when ACTION_IDENTITY_SECRET is configured.
    const transaction = new Transaction({
      feePayer: accountPubkey,
      blockhash,
      lastValidBlockHeight,
    });

    transaction.add(
      SystemProgram.transfer({
        fromPubkey: accountPubkey,
        toPubkey: accountPubkey,
        lamports: 0,
      }),
      new TransactionInstruction({
        programId: new PublicKey(MEMO_PROGRAM_ID),
        keys: [
          {
            pubkey: accountPubkey,
            isSigner: true,
            isWritable: false,
          },
        ],
        data: Buffer.from(memoText, "utf8"),
      })
    );

    const top10Label =
      scan.onChain.top10HolderPct !== null
        ? `${scan.onChain.top10HolderPct.toFixed(1)}%`
        : "Unavailable";

    const message = `[${scan.assessment.verdict}] ${scan.assessment.headline} — Mint Auth: ${
      scan.onChain.mintAuthority ? "ACTIVE" : "Revoked"
    }, Freeze Auth: ${
      scan.onChain.freezeAuthority ? "ACTIVE" : "Revoked"
    }, Top-10 Holders: ${top10Label}, Liquidity: ${liquidityTag}. ${
      scan.assessment.summary
    }`;

    const postResponse = await createPostResponse({
      fields: {
        type: "transaction",
        transaction,
        message,
      },
    });

    return NextResponse.json(postResponse, {
      status: 200,
      headers: ACTION_HEADERS,
    });
  } catch (error) {
    return actionErrorResponse(error);
  }
}
