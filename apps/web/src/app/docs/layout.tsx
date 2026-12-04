import type { Metadata } from "next";
import "@/styles/docs.css";
import { DocsShell } from "@/components/docs/DocsShell";

export const metadata: Metadata = {
  title: {
    template: "%s · Parity Docs",
    default: "Parity Docs",
  },
  description:
    "How Parity works, written from its code: the agent loop, the risk kernel, x402 pricing, the slippage guarantee, ENS mandate, the Uniswap v4 hook, the HTTP API and self-hosting.",
};

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell>{children}</DocsShell>;
}
