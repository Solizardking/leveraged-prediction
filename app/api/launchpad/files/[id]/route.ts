import { NextResponse } from "next/server";
import { storage } from "@/app/lib/launchpad/server/storage";

export const dynamic = "force-dynamic";

/**
 * Serves uploaded launch assets (token images + metadata JSON) written by
 * /api/launchpad/upload. Ported from lean-launches-app
 * src/app/api/files/[id]/route.ts.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]+\.(png|jpg|gif|webp|json)$/.test(id)) {
    return NextResponse.json({ error: "bad id" }, { status: 400 });
  }
  const asset = await storage.get(id);
  if (!asset) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new NextResponse(asset.bytes as BodyInit, {
    headers: { "content-type": asset.contentType, "cache-control": "public, max-age=31536000, immutable" },
  });
}
