import { TOOL_TYPE, type Context } from "@hashgraph/hedera-agent-kit";
import { z } from "zod";
import type { ParityAgentCard } from "../types.js";
import { fmtUsd, ParityBaseTool, type ParityToolDeps, type ParityToolResult } from "./base.js";
import {
  PARITY_CHECK_SWAP_SAFETY_TOOL,
  PARITY_CLAIM_GUARANTEE_TOOL,
  PARITY_GET_AGENT_CARD_TOOL,
  PARITY_GET_TOXICITY_QUOTE_TOOL,
} from "./names.js";

export const getAgentCardParameters = () => z.object({});
export type GetAgentCardParams = z.infer<ReturnType<typeof getAgentCardParameters>>;

export const getAgentCardDescription = (deps: ParityToolDeps) => `
FREE (no payment). Fetches Parity's public agent card from ${deps.parity.gatewayUrl}.

Parity is an autonomous LP risk desk on Hedera that sells pre-trade risk checks for HBAR<->USDC
swaps on SaucerSwap V2, paid per call in USDC over x402.

Use this to discover Parity before spending: its Hedera account and ENS identity, the live price
of each paid endpoint, the slippage-guarantee policy, and its verifiable prediction track record
(a credibility score 0-100 backed by Hedera Consensus Service topics).

Parameters: none.

Related tools: ${PARITY_CHECK_SWAP_SAFETY_TOOL} (paid, clearance + slippage guarantee, call before
a swap), ${PARITY_GET_TOXICITY_QUOTE_TOOL} (paid, market toxicity only), ${PARITY_CLAIM_GUARANTEE_TOOL}
(free, claim after a cleared swap).
`;

export class GetParityAgentCardTool extends ParityBaseTool<GetAgentCardParams, GetAgentCardParams> {
  method = PARITY_GET_AGENT_CARD_TOOL;
  name = "Get Parity Agent Card";
  description: string;
  parameters = getAgentCardParameters();
  override toolType = TOOL_TYPE.QUERY;

  constructor(deps: ParityToolDeps, _context: Context = {}) {
    super(deps);
    this.description = getAgentCardDescription(deps);
  }

  async normalizeParams(params: GetAgentCardParams): Promise<GetAgentCardParams> {
    return getAgentCardParameters().parse(params ?? {});
  }

  async coreAction(): Promise<ParityToolResult> {
    const card = await this.deps.parity.getAgentCard();
    return { raw: { card, payerConfigured: this.deps.parity.canPay, maxPaymentUsd: this.deps.parity.maxPaymentUsd }, humanMessage: describeCard(card, this.deps) };
  }
}

export function describeCard(card: ParityAgentCard, deps: ParityToolDeps): string {
  const lines: string[] = [];
  const id = card.identity ?? {};
  lines.push(
    `${card.name ?? "Parity"}${id.ensName ? ` (${id.ensName})` : ""}: ${card.description ?? "autonomous LP risk desk on Hedera"}`
  );
  if (id.hederaAccountId || id.network) {
    lines.push(`Hedera account ${id.hederaAccountId ?? "unknown"} on ${id.network ?? card.x402?.network ?? "unknown network"}.`);
  }
  const endpoints = card.x402?.endpoints ?? [];
  if (endpoints.length) {
    lines.push("Paid endpoints (live x402 prices, USDC):");
    for (const e of endpoints) {
      lines.push(`- ${e.method} ${e.path}: ${fmtUsd(e.priceUsd)}${e.description ? ` - ${e.description}` : ""}`);
    }
  }
  if (card.guarantee?.policy) lines.push(`Guarantee: ${card.guarantee.policy}`);
  const tr = card.trackRecord;
  if (tr) {
    lines.push(
      `Track record: credibility ${tr.credibility}/100, ${tr.scored} scored predictions, hit rate ${
        tr.hitRatePct === null || tr.hitRatePct === undefined ? "n/a" : `${tr.hitRatePct}%`
      } vs ${tr.targetCoveragePct}% target.`
    );
  }
  lines.push(
    deps.parity.canPay
      ? `This agent pays from ${deps.parity.payerAccountId} and will refuse any single call above ${fmtUsd(deps.parity.maxPaymentUsd)}.`
      : "No payer is configured in this agent, so paid Parity tools will only report their price."
  );
  return lines.join("\n");
}
