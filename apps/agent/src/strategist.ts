import { z } from "zod";
import {
  buildRebalancePlan,
  scorePoolToxicity,
  type MarketSnapshot,
  type StrategistProposal,
  type TreasuryState,
  type UnitEconomicsSnapshot,
} from "@parity/quant-kernel";
import type { AgentConfig } from "./config.js";

const ProposalSchema = z.object({
  action: z.enum(["REBALANCE_RANGE", "DELTA_HEDGE", "HOLD"]),
  notionalUsd: z.number().min(0),
  targetTickLower: z.number().int(),
  targetTickUpper: z.number().int(),
  hedgeDeltaUsd: z.number(),
  slippageBps: z.number().min(1).max(200),
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(600),
});

const SYSTEM_PROMPT = `You are the strategist of Parity, an autonomous liquidity risk desk trading HBAR/USDC on SaucerSwap V2 (Hedera).
You receive a market snapshot with data provenance, the quant kernel's toxicity quote, and its EV-ranked range plan.
Propose ONE action as JSON: {action, notionalUsd, targetTickLower, targetTickUpper, hedgeDeltaUsd, slippageBps, confidence, rationale}.
Rules you are judged against (a deterministic risk kernel will veto violations, and vetoes are published on-chain):
- LP only when fee yield beats LVR (plan.lpEdgeDailyPct > 0); otherwise HOLD or DELTA_HEDGE.
- A trade must match the quant plan's recommendedAction and clear its expected-EV floor; prefer HOLD when the edge is marginal.
- Consider what the numbers miss: stale or diverging data sources, thin evidence (few returns), regime shifts, warnings.
- notionalUsd is the size of the single swap to execute now and must be <= limits.maxNotionalUsd and limits.maxTradeUsd. Keep slippageBps <= min(quote.maxSafeSlippageBps, limits.maxSlippageBps). Rationale: 1-3 concise sentences citing the numbers.`;

export async function generateStrategistProposal(
  config: AgentConfig,
  snapshot: MarketSnapshot,
  economics: UnitEconomicsSnapshot,
  treasury: TreasuryState | null,
  warnings: string[] = [],
  limits: { maxNotionalUsd: number; maxSlippageBps: number } = { maxNotionalUsd: Infinity, maxSlippageBps: 200 }
): Promise<{ proposal: StrategistProposal; inferenceCostUsd: number; skippedReason?: string }> {
  const quote = scorePoolToxicity(snapshot);
  const quantPlan = buildRebalancePlan(snapshot, quote);

  const fallbackProposal: StrategistProposal = {
    source: "QUANT_ONLY_CONSERVATION",
    action: quantPlan.recommendedAction,
    // Trade size = the inventory swap needed to reach 50/50, clipped to the mandate and local caps.
    notionalUsd:
      quantPlan.recommendedAction === "HOLD"
        ? 0
        : Number(
            Math.min(
              Math.abs(snapshot.positionNotionalUsd * snapshot.positionDeltaRatio) / 2,
              limits.maxNotionalUsd,
              config.maxTradeUsd
            ).toFixed(2)
          ),
    targetTickLower: quantPlan.tickLower,
    targetTickUpper: quantPlan.tickUpper,
    hedgeDeltaUsd: quantPlan.hedgeDeltaUsd,
    slippageBps: Math.min(quote.maxSafeSlippageBps, limits.maxSlippageBps),
    confidence: 0.8,
    rationale: `Quant kernel: ${quantPlan.rationale}`,
  };

  const skip = (reason: string) => ({ proposal: fallbackProposal, inferenceCostUsd: 0, skippedReason: reason });
  if (!config.openAiApiKey) return skip("no LLM key configured");
  if (treasury && !treasury.llmAllowed) return skip(`treasury ${treasury.mode}: LLM spend suspended`);
  if (economics.entryCount > 0 && economics.reasoningMode === "QUANT_ONLY_CONSERVATION" && !treasury) {
    return skip("margin constrained: quant-only");
  }

  const { recentLogReturns, ...compact } = snapshot;
  try {
    const res = await fetch(`${config.openAiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.openAiApiKey}` },
      body: JSON.stringify({
        model: config.openAiModel,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              snapshot: { ...compact, returnsCount: recentLogReturns.length, lastReturns: recentLogReturns.slice(-6) },
              quote,
              quantPlan,
              limits: { ...limits, maxTradeUsd: config.maxTradeUsd },
              warnings,
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return skip(`LLM HTTP ${res.status}`);

    const completion = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const rawContent = completion.choices?.[0]?.message?.content;
    if (!rawContent) return { proposal: fallbackProposal, inferenceCostUsd: config.llmCallCostUsd, skippedReason: "empty LLM reply" };

    const parsed = ProposalSchema.safeParse(JSON.parse(rawContent));
    if (!parsed.success) {
      return { proposal: fallbackProposal, inferenceCostUsd: config.llmCallCostUsd, skippedReason: "LLM output failed schema" };
    }
    return { proposal: { source: "LLM_STRATEGIST", ...parsed.data }, inferenceCostUsd: config.llmCallCostUsd };
  } catch (err) {
    return skip(`LLM error: ${(err as Error).message}`);
  }
}
