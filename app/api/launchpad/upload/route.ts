import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { storage } from "@/app/lib/launchpad/server/storage";
import { buildMetadataJson, MAX_IMAGE_BYTES, sniffImageType, validateMetadataInput, type MetadataInput } from "@/app/lib/launchpad/metadata";

export const dynamic = "force-dynamic";

const origin = (req: Request) =>
  process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;

/**
 * Launch metadata endpoint (dev requirement: file upload in the form).
 * Accepts multipart form data: an image FILE plus name/symbol/description/
 * social fields — or an imageUrl field instead of a file (paste-a-URL stays
 * available). The JSON is assembled server-side from validated fields and
 * hosted by the app; returns the URLs the launch flow puts on-chain.
 * Ported from lean-launches-app src/app/api/upload/route.ts.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "multipart form data required" }, { status: 400 });

  let imageUrl = String(form.get("imageUrl") ?? "").trim();
  const file = form.get("image");
  if (file && typeof file !== "string" && file.size > 0) {
    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: `image too large (max ${MAX_IMAGE_BYTES / 1024 / 1024} MB)` }, { status: 413 });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImageType(bytes);
    if (!type) return NextResponse.json({ error: "image must be png, jpg, gif or webp" }, { status: 415 });
    const id = `${randomBytes(12).toString("hex")}.${type}`;
    await storage.put(id, bytes, file.type || "application/octet-stream");
    imageUrl = `${origin(req)}/api/launchpad/files/${id}`;
  }
  if (!imageUrl) return NextResponse.json({ error: "an image file or imageUrl is required" }, { status: 400 });

  const input: MetadataInput = {
    name: String(form.get("name") ?? ""),
    symbol: String(form.get("symbol") ?? ""),
    description: String(form.get("description") ?? ""),
    image: imageUrl,
    website: String(form.get("website") ?? ""),
    twitter: String(form.get("twitter") ?? ""),
    telegram: String(form.get("telegram") ?? ""),
    discord: String(form.get("discord") ?? ""),
  };
  const errors = validateMetadataInput(input);
  if (errors.length) return NextResponse.json({ error: errors.join("; ") }, { status: 400 });

  const json = buildMetadataJson(input);
  const metaId = `${randomBytes(12).toString("hex")}.json`;
  await storage.put(metaId, new TextEncoder().encode(JSON.stringify(json, null, 2)), "application/json");
  return NextResponse.json({ image: imageUrl, uri: `${origin(req)}/api/launchpad/files/${metaId}`, metadata: json });
}
