import { NextRequest, NextResponse } from "next/server";
import { siwsInputForNonce } from "@/app/lib/auth/siws-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/auth/nonce { address }
 * Issues a single-use, address-bound SIWS nonce plus the full message input
 * (domain, uri, chain id, timestamps) the client should have the wallet sign.
 */
export async function POST(request: NextRequest) {
  let address: string | undefined;
  try {
    const body = (await request.json()) as { address?: string };
    address = body.address;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!address || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    return NextResponse.json({ error: "A valid Solana address is required" }, { status: 400 });
  }

  const { input, expiresAt } = siwsInputForNonce({
    domain: request.nextUrl.host,
    uri: request.nextUrl.origin,
    address,
  });
  return NextResponse.json(
    { input, nonceExpiresAt: new Date(expiresAt).toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}
