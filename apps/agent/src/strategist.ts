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
  slippageBps: z.number().min(0).max(200), // 0 is valid: a HOLD trades nothing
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

/** What one strategist call cost, as the provider reported it. */
export interface InferenceReceipt {
  provider: string;
  model: string;
  /** Provider request id (0G: x_0g_trace.request_id). */
  requestId: string | null;
  /** 0G: the serving provider's address. */
  providerAddress: string | null;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  /** Cost in the provider's native unit when reported (0G: neuron, 1e18 = 1 0G). */
  costNative: string | null;
  /** True when the provider reported no usage and the configured fallback was booked. */
  estimated: boolean;
  /** True when the USD figure is the provider's own billed amount (0G: total_cost_usd_micro). */
  billedByProvider: boolean;
}

interface ModelPrice { prompt: number; completion: number }
const priceCache = new Map<string, { at: number; price: ModelPrice | null }>();

/** USD per token from the provider's public model list (0G publishes pricing_usd; OpenAI does not). Cached for an hour. */
async function modelPriceUsd(baseUrl: string, model: string): Promise<ModelPrice | null> {
  const k = `${baseUrl}|${model}`;
  const hit = priceCache.get(k);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.price;
  let price: ModelPrice | null = null;
  try {
    const res = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(8_000) });
    if (res.ok) {
      const list = (await res.json()) as { data?: Array<{ id: string; pricing_usd?: { prompt?: string; completion?: string } }> };
      const m = list.data?.find((x) => x.id === model);
      const p = Number(m?.pricing_usd?.prompt), c = Number(m?.pricing_usd?.completion);
      if (Number.isFinite(p) && Number.isFinite(c)) price = { prompt: p, completion: c };
    }
  } catch {
    price = null;
  }
  priceCache.set(k, { at: Date.now(), price });
  return price;
}

/** GPT-5 and o-series reasoning models reject a non-default temperature. */
const fixedTemperature = (model: string) => /^(gpt-5|o\d)/i.test(model);

let lastCallMs = 0;

export async function generateStrategistProposal(
  config: AgentConfig,
  snapshot: MarketSnapshot,
  economics: UnitEconomicsSnapshot,
  treasury: TreasuryState | null,
  warnings: string[] = [],
  limits: { maxNotionalUsd: number; maxSlippageBps: number } = { maxNotionalUsd: Infinity, maxSlippageBps: 200 }
): Promise<{ proposal: StrategistProposal; inferenceCostUsd: number; inference?: InferenceReceipt; skippedReason?: string }> {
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
  // A proposed trade always gets a second opinion; a quiet HOLD market is re-read at a slower cadence.
  const sinceLast = Date.now() - lastCallMs;
  if (quantPlan.recommendedAction === "HOLD" && sinceLast < config.llmMinIntervalMs) {
    return skip(`quant HOLD; next ${config.llmProvider} call in ${Math.ceil((config.llmMinIntervalMs - sinceLast) / 1000)}s`);
  }
  lastCallMs = Date.now();

  const { recentLogReturns, ...compact } = snapshot;
  try {
    const res = await fetch(`${config.openAiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.openAiApiKey}` },
      body: JSON.stringify({
        model: config.openAiModel,
        ...(fixedTemperature(config.openAiModel) ? {} : { temperature: 0.1 }),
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
      signal: AbortSignal.timeout(config.llmTimeoutMs),
    });
    if (!res.ok) return skip(`${config.llmProvider} HTTP ${res.status}`);

    const completion = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      x_0g_trace?: { request_id?: string; provider?: string; billing?: { total_cost?: string; total_cost_usd_micro?: string } };
    };
    // Book what the call actually cost: 0G's billed USD when it reports one, else tokens x the published USD price.
    const billedMicro = Number(completion.x_0g_trace?.billing?.total_cost_usd_micro);
    const billedUsd = Number.isFinite(billedMicro) && billedMicro > 0 ? billedMicro / 1e6 : null;
    const promptTokens = completion.usage?.prompt_tokens ?? 0;
    const completionTokens = completion.usage?.completion_tokens ?? 0;
    const price = billedUsd === null && (promptTokens || completionTokens) ? await modelPriceUsd(config.openAiBaseUrl, config.openAiModel) : null;
    const measured = billedUsd ?? (price ? promptTokens * price.prompt + completionTokens * price.completion : null);
    const inference: InferenceReceipt = {
      provider: config.llmProvider,
      model: config.openAiModel,
      requestId: completion.x_0g_trace?.request_id ?? res.headers.get("x-request-id"),
      providerAddress: completion.x_0g_trace?.provider ?? null,
      promptTokens,
      completionTokens,
      costUsd: Number((measured ?? config.llmCallCostUsd).toFixed(8)),
      costNative: completion.x_0g_trace?.billing?.total_cost ?? null,
      estimated: measured === null,
      billedByProvider: billedUsd !== null,
    };
    const paid = { inferenceCostUsd: inference.costUsd, inference };

    const rawContent = completion.choices?.[0]?.message?.content;
    if (!rawContent) return { proposal: fallbackProposal, ...paid, skippedReason: "empty LLM reply" };

    let json: unknown;
    try {
      // Some models wrap JSON in a code fence even in JSON mode.
      json = JSON.parse(rawContent.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch {
      return { proposal: fallbackProposal, ...paid, skippedReason: "LLM output was not JSON" };
    }
    const parsed = ProposalSchema.safeParse(json);
    if (!parsed.success) {
      return { proposal: fallbackProposal, ...paid, skippedReason: "LLM output failed schema" };
    }
    return { proposal: { source: "LLM_STRATEGIST", ...parsed.data }, ...paid };
  } catch (err) {
    return skip(`LLM error: ${(err as Error).message}`);
  }
}
