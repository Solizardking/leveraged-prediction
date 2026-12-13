import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { SolanaProvider } from "@/app/providers/solana-provider";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-figtree" });
const grotesk = Space_Grotesk({ subsets: ["latin"], display: "swap", weight: ["500", "700"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "Lever · lean.trading",
  description: "Ten-second directional price plays powered by MagicBlock",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" className={`${inter.variable} ${grotesk.variable}`}>
      <body><SolanaProvider>{children}</SolanaProvider></body>
    </html>
  );
}
