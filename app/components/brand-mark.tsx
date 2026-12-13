import Link from "next/link";
import { SolMark } from "@/app/components/double-cup";

/** lean.trading brand: the Solana three-bar mark, the wordmark, and a Lever tag. */
export function BrandMark() {
  return (
    <Link className="brand-mark" href="/" aria-label="Lever on lean.trading, home">
      <SolMark size={22} />
      <span className="brand-wordmark">lean<span className="brand-dot">.</span>trading</span>
      <span className="brand-tag">Lever</span>
    </Link>
  );
}
