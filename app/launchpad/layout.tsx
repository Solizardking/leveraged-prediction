import type { ReactNode } from "react";
import { LaunchpadShell } from "./launchpad-shell";

export const metadata = {
  title: "Lever · Launchpad",
  description: "Launch on the Lean bonding curve — pump-style launches on our own Solana curve program",
};

export default function LaunchpadLayout({ children }: { children: ReactNode }) {
  return <LaunchpadShell>{children}</LaunchpadShell>;
}
