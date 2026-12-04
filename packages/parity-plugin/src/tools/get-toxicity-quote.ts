import { TOOL_TYPE, type Context } from "@hashgraph/hedera-agent-kit";
import { z } from "zod";
import { fmtUsd, paymentLine, ParityBaseTool, type ParityToolDeps, type ParityToolResult } from "./base.js";
import { PARITY_CHECK_SWAP_SAFETY_TOOL, PARITY_GET_TOXICITY_QUOTE_TOOL } from "./names.js";

export const getToxicityQuoteParameters = () =>
  z.object({
    pair: z
      .string()
      .regex(/^[A-Z0-9]+-[A-Z0-9]+$/i, 'Use the form "BASE-QUOTE", e.g. "HBAR-USDC"')
      .optional()
      .describe('Trading pair. Optional, defaults to "HBAR-USDC" (the only pair Parity currently covers).'),
  });
export type GetToxicityQuoteParams = z.infer<ReturnType<typeof getToxicityQuoteParameters>>;
export type GetToxicityQuoteNormalised = { pair: string };

export const getToxicityQuoteDescription = (deps: ParityToolDeps) => `
PAID: costs a small USDC fee per call (dynamic, typically about $0.01), paid automatically over
x402 on Hedera. This agent refuses to pay more than ${fmtUsd(deps.parity.maxPaymentUsd)} for one call.

Returns Parity's live toxicity read on the HBAR-USDC SaucerSwap V2 pool:
- toxicity score 0-100 and volatility regime (CALM / ELEVATED / TOXIC)
- maxSafeSlippageBps: the slippage Parity considers safe to accept right now
- recommendedSplitCount: how many pieces to split a large swap into
- recommended dynamic LP fee, annualized volatility, cross-venue price skew, estimated 24h LVR

Use it for market context: deciding whether to provide liquidity, how wide a range to set, or
whether conditions are too toxic to trade at all. It carries NO guarantee. If you are about to
execute a swap, call ${PARITY_CHECK_SWAP_SAFETY_TOOL} instead: it includes this analysis and a
refundable slippage guarantee, so do not call both.

Parameters:
- pair (str, optional): defaults to "HBAR-USDC".
`;

export class GetParityToxicityQuoteTool extends ParityBaseTool<GetToxicityQuoteParams, GetToxicityQuoteNormalised> {
  method = PARITY_GET_TOXICITY_QUOTE_TOOL;
  name = "Get Parity Toxicity Quote (paid)";
  description: string;
  parameters = getToxicityQuoteParameters();
  // Spends USDC, so policies that gate state-mutating tools should treat it as a transaction.
  override toolType = TOOL_TYPE.TRANSACTION;

  constructor(deps: ParityToolDeps, _context: Context = {}) {
    super(deps);
    this.description = getToxicityQuoteDescription(deps);
  }

  async normalizeParams(params: GetToxicityQuoteParams): Promise<GetToxicityQuoteNormalised> {
    const parsed = getToxicityQuoteParameters().parse(params ?? {});
    return { pair: (parsed.pair ?? "HBAR-USDC").toUpperCase() };
  }

  async coreAction(params: GetToxicityQuoteNormalised): Promise<ParityToolResult> {
    const { data, payment } = await this.deps.parity.getToxicityQuote(params.pair);
    const q = data?.quote;
    if (!q) {
      return { raw: { response: data, payment }, humanMessage: `Parity returned no quote for ${params.pair}. ${paymentLine(payment)}` };
    }
    const humanMessage = [
      `Parity toxicity quote for ${q.pair ?? params.pair} (${q.poolId ?? "SaucerSwap V2"}):`,
      `- Toxicity ${q.toxicityScore}/100, regime ${q.regime}.`,
      `- Max safe slippage ${q.maxSafeSlippageBps} bps; split swaps into ${q.recommendedSplitCount} piece(s).`,
      `- Recommended dynamic LP fee ${q.recommendedDynamicFeeBps} bps; EWMA vol ${q.ewmaAnnualizedVolPct}% annualized; cross-venue skew ${q.crossVenueSkewBps} bps; est. 24h LVR ${fmtUsd(q.estimated24hLvrUsd)}.`,
      q.regime === "TOXIC"
        ? "Conditions are TOXIC: avoid trading or providing tight-range liquidity now."
        : `This is information only. For a guaranteed pre-trade check use ${PARITY_CHECK_SWAP_SAFETY_TOOL}.`,
      paymentLine(payment),
    ].join("\n");
    return { raw: { quote: q, trackRecord: data.trackRecord, pricing: data.pricing, payment }, humanMessage };
  }
}
