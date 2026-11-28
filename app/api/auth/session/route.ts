import { NextRequest, NextResponse } from "next/server";
import { SIWS_SESSION_COOKIE, verifySiwsSessionToken } from "@/app/lib/auth/siws-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/auth/session — report the wallet behind the SIWS session cookie. */
export async function GET(request: NextRequest) {
  const token = request.cookies.get(SIWS_SESSION_COOKIE)?.value;
  const session = token ? verifySiwsSessionToken(token) : null;
  if (!session) {
    return NextResponse.json({ signedIn: false }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  return NextResponse.json(
    {
      signedIn: true,
      address: session.address,
      expiresAt: new Date(session.expiresAt).toISOString(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

/** DELETE /api/auth/session — sign out by clearing the session cookie. */
export async function DELETE(request: NextRequest) {
  const response = NextResponse.json({ signedIn: false }, { headers: { "cache-control": "no-store" } });
  response.cookies.set(SIWS_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 0,
  });
  return response;
}
