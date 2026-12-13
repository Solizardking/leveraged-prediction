import { LaunchForm } from "@/app/components/launchpad/launch-form";

/**
 * Create a launch — one screen, pump-parity: name, ticker, image,
 * description; socials folded away; the mint grind runs automatically in
 * the background; review is inline; one launch button. The user's browser
 * wallet signs — the app never holds a key.
 */
export default function LaunchPage() {
  return (
    <div className="lp-launch">
      <section className="lp-hero">
        <span className="eyebrow">Creator studio</span>
        <h1>Launch a token</h1>
        <p className="lp-muted">
          Set up your token, review the costs, and approve one Solana mainnet transaction in your
          wallet. The token lists on the launchpad feed the moment the launch confirms, and its
          coin page is tradeable from first load.
        </p>
      </section>
      <LaunchForm />
    </div>
  );
}
