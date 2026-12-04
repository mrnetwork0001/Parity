import type { Context, Plugin } from "@hashgraph/hedera-agent-kit";
import { ParityClient, type ParityPayer } from "./client.js";
import { CheckParitySwapSafetyTool } from "./tools/check-swap-safety.js";
import { ClaimParityGuaranteeTool } from "./tools/claim-guarantee.js";
import { GetParityAgentCardTool } from "./tools/get-agent-card.js";
import { GetParityToxicityQuoteTool } from "./tools/get-toxicity-quote.js";
import type { ParityToolDeps } from "./tools/base.js";
import type { HederaNetwork } from "./types.js";

export const PARITY_PLUGIN_NAME = "parity-hedera-agent-kit-plugin";
export const PARITY_PLUGIN_VERSION = "0.1.0";

export interface ParityPluginOptions {
  /** Parity gateway base URL, e.g. `https://parity.example.com`. */
  gatewayUrl: string;
  /**
   * Hedera account that pays Parity's x402 fees in USDC. Use the same account your agent swaps from:
   * the slippage guarantee only covers swaps signed by the account that paid for the clearance.
   * Without it, paid tools report their price and pay nothing.
   */
  payer?: ParityPayer;
  /** x402 settlement network. Default `hedera:mainnet`. */
  network?: HederaNetwork;
  /** Per-call spend cap in USD, enforced before any payment is signed. Default 0.25. */
  maxPaymentUsd?: number;
  /** Default `callerAgentId` sent with clearances (shows up on Parity's audit log). */
  callerAgentId?: string;
  /** Custom fetch (tests, proxies). Defaults to the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Bring your own client instead of building one from the options above. */
  client?: ParityClient;
}

/**
 * Creates the Parity plugin for Hedera Agent Kit v4.
 *
 * ```ts
 * const parity = createParityPlugin({ gatewayUrl, payer: { accountId, privateKey } });
 * const configuration = { plugins: [saucerSwapPlugin, parity], context: { accountId, mode: AgentMode.AUTONOMOUS } };
 * ```
 */
export function createParityPlugin(options: ParityPluginOptions): Plugin {
  const parity =
    options.client ??
    new ParityClient({
      gatewayUrl: options.gatewayUrl,
      payer: options.payer,
      network: options.network,
      maxPaymentUsd: options.maxPaymentUsd,
      fetch: options.fetch,
    });
  const deps: ParityToolDeps = { parity, callerAgentId: options.callerAgentId };

  return {
    name: PARITY_PLUGIN_NAME,
    version: PARITY_PLUGIN_VERSION,
    description:
      "Parity LP risk desk on Hedera: pre-trade swap clearances with a refundable slippage guarantee and live pool toxicity quotes, paid per call in USDC over x402.",
    tools: (context: Context) => [
      new GetParityAgentCardTool(deps, context),
      new CheckParitySwapSafetyTool(deps, context),
      new ClaimParityGuaranteeTool(deps, context),
      new GetParityToxicityQuoteTool(deps, context),
    ],
  };
}
