import { NextRequest, NextResponse } from "next/server";
import {
  SIWS_SESSION_COOKIE,
  SIWS_SESSION_TTL_MS,
  verifySiwsSignIn,
} from "@/app/lib/auth/siws-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/auth/verify { message, signature }
 * Verifies a signed SIWS message end-to-end (fields → single-use nonce →
 * ed25519 signature) and, on success, establishes the SIWS session cookie.
 * This is the only route that creates sessions — and therefore the only
 * caller of the user-registry choke point (see app/lib/auth/user-registry.ts).
 */
export async function POST(request: NextRequest) {
  let message: string | undefined;
  let signature: string | undefined;
  try {
    const body = (await request.json()) as { message?: string; signature?: string };
    message = body.message;
    signature = body.signature;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!message || !signature) {
    return NextResponse.json({ error: "message and signature are required" }, { status: 400 });
  }

  const result = verifySiwsSignIn({
    message,
    signatureBase64: signature,
    expectedDomain: request.nextUrl.host,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  const response = NextResponse.json(
    {
      address: result.session.address,
      expiresAt: new Date(result.session.expiresAt).toISOString(),
      isNewUser: result.isNewUser,
    },
    { headers: { "cache-control": "no-store" } },
  );
  response.cookies.set(SIWS_SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: Math.floor(SIWS_SESSION_TTL_MS / 1_000),
  });
  return response;
}
