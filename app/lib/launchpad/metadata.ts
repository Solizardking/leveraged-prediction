/**
 * Token metadata assembly — our version of the metadata-JSON shape the
 * launchpads converge on (name / symbol / description / image + socials
 * under extensions). Built server-side from validated form fields; the app
 * never hosts a raw user-supplied JSON blob.
 */

export interface MetadataInput {
  name: string;
  symbol: string;
  description?: string;
  image: string; // URL of the hosted token image
  website?: string;
  twitter?: string;
  telegram?: string;
  discord?: string;
}

export interface TokenMetadataJson {
  name: string;
  symbol: string;
  description: string;
  image: string;
  external_url?: string;
  extensions: { website?: string; twitter?: string; telegram?: string; discord?: string };
  properties: { files: Array<{ uri: string; type: string }>; category: string };
}

const clean = (s: string | undefined, max: number): string | undefined => {
  const v = (s ?? "").trim();
  return v ? v.slice(0, max) : undefined;
};

export function validateMetadataInput(input: MetadataInput): string[] {
  const errors: string[] = [];
  if (!clean(input.name, 32)) errors.push("name is required (max 32 chars)");
  if (!clean(input.symbol, 10)) errors.push("symbol is required (max 10 chars)");
  if (!clean(input.image, 512)) errors.push("image URL is required");
  for (const [k, v] of Object.entries({ website: input.website, twitter: input.twitter, telegram: input.telegram, discord: input.discord })) {
    if (v && v.trim() && !/^https?:\/\//i.test(v.trim())) errors.push(`${k} must be an http(s) URL`);
  }
  return errors;
}

export function buildMetadataJson(input: MetadataInput): TokenMetadataJson {
  const website = clean(input.website, 256);
  const ext: TokenMetadataJson["extensions"] = {};
  if (website) ext.website = website;
  const twitter = clean(input.twitter, 256);
  if (twitter) ext.twitter = twitter;
  const telegram = clean(input.telegram, 256);
  if (telegram) ext.telegram = telegram;
  const discord = clean(input.discord, 256);
  if (discord) ext.discord = discord;
  const image = clean(input.image, 512) ?? "";
  return {
    name: clean(input.name, 32) ?? "",
    symbol: (clean(input.symbol, 10) ?? "").toUpperCase(),
    description: clean(input.description, 1000) ?? "",
    image,
    ...(website ? { external_url: website } : {}),
    extensions: ext,
    properties: { files: [{ uri: image, type: "image/png" }], category: "image" },
  };
}

/** Image sniffing for uploads: magic bytes only, never the claimed MIME. */
export function sniffImageType(bytes: Uint8Array): "png" | "jpg" | "gif" | "webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "gif";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "webp";
  return null;
}
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
