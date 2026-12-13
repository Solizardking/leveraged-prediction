export const fmtSol = (lamports: bigint | number, digits = 3): string => {
  const sol = Number(lamports) / 1e9;
  return `${sol.toLocaleString("en-US", { maximumFractionDigits: digits })} SOL`;
};
export const fmtTokens = (baseUnits: bigint, digits = 2): string => {
  const t = Number(baseUnits) / 1e6;
  return t.toLocaleString("en-US", { maximumFractionDigits: digits });
};
export const fmtUsd = (n: number): string =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 1 ? 6 : 2 });
export const fmtPriceSol = (solPerToken: number): string => {
  if (solPerToken === 0) return "0 SOL";
  if (solPerToken < 0.000001) return `${solPerToken.toExponential(3)} SOL`;
  return `${solPerToken.toFixed(9).replace(/0+$/, "").replace(/\.$/, "")} SOL`;
};
export const shortKey = (k: string): string => (k.length > 12 ? `${k.slice(0, 4)}…${k.slice(-4)}` : k);
export const fmtTime = (unixSeconds: number): string =>
  new Date(unixSeconds * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
