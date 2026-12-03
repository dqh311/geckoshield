import { NextResponse } from "next/server";
import { createActionHeaders, type ActionsJson } from "@solana/actions";

const ACTION_HEADERS = createActionHeaders({
  chainId: "mainnet",
  actionVersion: "2.4.1",
});

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 204,
    headers: ACTION_HEADERS,
  });
}

export async function GET(): Promise<NextResponse> {
  const payload: ActionsJson = {
    rules: [
      {
        pathPattern: "/api/actions/**",
        apiPath: "/api/actions/**",
      },
    ],
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: ACTION_HEADERS,
  });
}
