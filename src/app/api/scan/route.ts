import { NextRequest, NextResponse } from "next/server";
import { mapErrorToApiResponse, runTokenScan } from "@/lib/scan";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mint = request.nextUrl.searchParams.get("mint") ?? "";
    const result = await runTokenScan(mint);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapErrorToApiResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON containing a mint address.", code: "INVALID_ADDRESS" },
        { status: 400 }
      );
    }

    const mint =
      typeof body === "object" && body !== null && "mint" in body
        ? String((body as { mint: unknown }).mint ?? "")
        : "";

    const result = await runTokenScan(mint);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapErrorToApiResponse(error);
  }
}
