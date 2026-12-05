import assert from "node:assert/strict";
import test from "node:test";
import { computeUnitEconomics, type MarketSnapshot } from "@parity/quant-kernel";
import { loadAgentConfig } from "../dist/config.js";
import { generateStrategistProposal } from "../dist/strategist.js";

const snapshot: MarketSnapshot = {
  poolId: "saucerswap-hbar-usdc-v2",
  pair: "HBAR-USDC",
  timestampMs: Date.now(),
  saucerSwapPrice: 0.04691,
  referencePrice: 0.0469,
  referenceSource: "kraken",
  recentLogReturns: Array.from({ length: 50 }, (_, i) => (i % 2 ? 0.0005 : -0.0005)),
  sampleIntervalMs: 60_000,
  orderFlowImbalance: 0,
  poolLiquidityUsd: 2_700_000,
  positionNotionalUsd: 50,
  positionDeltaRatio: 0,
  bonzoCollateralUsd: 0,
  bonzoDebtUsd: 0,
  bonzoBorrowAprBps: 0,
  projected24hFeeAprBps: 100, // fee yield below LVR, so the quant plan is HOLD
  estimatedGasUsd: 0.002,
  currentTick: 76649,
  currentTickLower: 76500,
  currentTickUpper: 76800,
};

test("0G Compute strategist books the measured cost with 0G's receipt, and paces HOLD calls", async () => {
  const config = loadAgentConfig({
    HEDERA_NETWORK: "mainnet",
    LLM_API_KEY: "sk-test",
    LLM_BASE_URL: "https://router-api.0g.ai/v1",
    LLM_MODEL: "gpt-5-mini",
  } as NodeJS.ProcessEnv);
  assert.equal(config.llmProvider, "0G Compute");

  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "gpt-5-mini", pricing_usd: { prompt: "0.00000025", completion: "0.000002" } }] }));
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ action: "HOLD", notionalUsd: 0, targetTickLower: 76500, targetTickUpper: 76800, hedgeDeltaUsd: 0, slippageBps: 20, confidence: 0.7, rationale: "Edge is marginal." }) } }],
        usage: { prompt_tokens: 1200, completion_tokens: 300 },
        x_0g_trace: { request_id: "req-123", provider: "0xprovider", billing: { total_cost: "11000000000000000", total_cost_usd_micro: "905" } },
      })
    );
  }) as typeof fetch;
  try {
    const first = await generateStrategistProposal(config, snapshot, computeUnitEconomics([], 0.01), null);
    assert.equal(first.proposal.source, "LLM_STRATEGIST");
    assert.ok(first.inference && !first.inference.estimated);
    assert.equal(first.inference.requestId, "req-123");
    assert.equal(first.inference.costNative, "11000000000000000");
    assert.equal(first.inferenceCostUsd, 0.000905, "0G's billed USD is booked as-is");
    assert.equal(first.inference.billedByProvider, true);
    const chat = calls.find((c) => c.url.endsWith("/chat/completions"))!;
    assert.equal(chat.body?.model, "gpt-5-mini");
    assert.equal("temperature" in (chat.body ?? {}), false, "GPT-5 models get the default temperature");

    // The quant plan is HOLD in this market, so a second call inside the window is skipped and costs nothing.
    const second = await generateStrategistProposal(config, snapshot, computeUnitEconomics([], 0.01), null);
    assert.equal(second.inferenceCostUsd, 0);
    assert.match(second.skippedReason ?? "", /next 0G Compute call/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
