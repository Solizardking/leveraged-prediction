/**
 * Simplified launch form — pure validation + cost model (pass 2).
 *
 * Pump-parity shape: name, ticker, image and description up front (the
 * four fields pump's create asks for); the socials (website, X, Telegram,
 * Discord) and the paste-an-image-URL alternative live in a collapsed
 * fold and are optional. These helpers are framework-free so the exact
 * rules the UI enforces are unit-testable.
 */

export interface LaunchFormFields {
  name: string;
  symbol: string;
  description: string;
  website: string;
  twitter: string;
  telegram: string;
  discord: string;
  imageUrl: string;
}

export const EMPTY_LAUNCH_FORM: LaunchFormFields = {
  name: "", symbol: "", description: "", website: "",
  twitter: "", telegram: "", discord: "", imageUrl: "",
};

/** True when the required trio (name, ticker, image) is present. */
export function launchFormReady(f: LaunchFormFields, hasFile: boolean): boolean {
  return launchFormErrors(f, hasFile).length === 0;
}

export function launchFormErrors(f: LaunchFormFields, hasFile: boolean): string[] {
  const errors: string[] = [];
  const name = f.name.trim();
  if (!name) errors.push("name is required");
  else if (name.length > 32) errors.push("name is max 32 chars");
  const symbol = f.symbol.trim();
  if (!symbol) errors.push("ticker is required");
  else if (symbol.length > 10) errors.push("ticker is max 10 chars");
  else if (!/^[A-Za-z0-9]+$/.test(symbol)) errors.push("ticker is letters/numbers only");
  if (!hasFile && !f.imageUrl.trim()) errors.push("an image is required (upload or paste a URL)");
  if (f.imageUrl.trim() && !/^https?:\/\//i.test(f.imageUrl.trim())) errors.push("image URL must be http(s)");
  for (const [k, v] of Object.entries({
    website: f.website, twitter: f.twitter, telegram: f.telegram, discord: f.discord,
  })) {
    if (v.trim() && !/^https?:\/\//i.test(v.trim())) errors.push(`${k} must be an http(s) URL`);
  }
  if (f.description.length > 1000) errors.push("description is max 1000 chars");
  return errors;
}

/** Does the socials fold hold anything? (Keeps it open after an edit.) */
export function hasAdvancedContent(f: LaunchFormFields): boolean {
  return Boolean(
    f.website.trim() || f.twitter.trim() || f.telegram.trim() ||
    f.discord.trim() || f.imageUrl.trim(),
  );
}

export interface LaunchCostBreakdown {
  mintRent: number;
  tokenRent: number;
  curveRent: number;
  metadataRent: number;
  networkFeeEstimate: number;
  total: number;
}

/**
 * Total launch cost shown in the inline review. A launch creates four
 * accounts (mint, custody token account, curve, Metaplex metadata) and
 * each is funded at exactly its rent-exemption minimum — that is what the
 * create flow pays, nothing more. Rent figures come from the chain at
 * review time; the network fee is an estimate (signatures + the priority
 * fee the send pipeline typically attaches) and is labelled as such in
 * the UI — it is never presented as exact.
 */
export function launchCost(args: {
  rent: { mint: number; token: number; curve: number; metadata: number };
  networkFeeEstimateLamports?: number;
}): LaunchCostBreakdown {
  const networkFeeEstimate = args.networkFeeEstimateLamports ?? 30_000;
  const { mint, token, curve, metadata } = args.rent;
  return {
    mintRent: mint,
    tokenRent: token,
    curveRent: curve,
    metadataRent: metadata,
    networkFeeEstimate,
    total: mint + token + curve + metadata + networkFeeEstimate,
  };
}
