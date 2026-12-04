import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard/Dashboard";

export const metadata: Metadata = {
  title: "Desk",
  description:
    "Live Parity risk desk: SaucerSwap V2 microstructure, kernel verdicts, HCS-anchored track record, x402 economics and slippage guarantees on Hedera.",
};

export default function AppPage() {
  return <Dashboard />;
}
