import type { Metadata, Viewport } from "next";
import "@/styles/foundation.css";

const DESCRIPTION =
  "Parity is an autonomous LP risk desk on Hedera mainnet. It prices LVR toxicity on SaucerSwap V2, vetoes bad trades with a deterministic risk kernel, proves every verdict on HCS, and sells risk-priced x402 advice with an on-chain slippage guarantee.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "Parity: the LP risk desk that pays its own way",
    template: "%s · Parity",
  },
  description: DESCRIPTION,
  applicationName: "Parity",
  keywords: ["Hedera", "HCS", "SaucerSwap", "LVR", "x402", "AI agent", "Uniswap v4", "ENS", "DeFi risk"],
  openGraph: {
    type: "website",
    siteName: "Parity",
    title: "Parity: the LP risk desk that pays its own way",
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary",
    title: "Parity: the LP risk desk that pays its own way",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#0c0b09",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/geist-sans-latin-300-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/geist-sans-latin-400-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/ibm-plex-mono-latin-400-normal.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>{children}</body>
    </html>
  );
}
